; YuXing drive A, 1.44 MiB, programmed I/O through the uPD765.
; A = LBA low, X = LBA high. See README.md for the calling convention.

.setcpu "6502"
.export yx_read_sector, yx_write_sector
.export _yx_io_count
.export yx_motor_off, motor_on, track_known

.ifndef YX_FLOPPY_BUFFER
YX_FLOPPY_BUFFER = $6000
.endif
.ifndef YX_FLOPPY_LEGACY
YX_FLOPPY_LEGACY = 0
.endif
.ifndef YX_FLOPPY_MOTOR_DELAY
YX_FLOPPY_MOTOR_DELAY = 8             ; approximately 0.70 s at 1.79 MHz
.endif
.ifndef YX_FLOPPY_SEEK_DELAY
YX_FLOPPY_SEEK_DELAY = 4              ; approximately 0.40 s at 1.79 MHz
.endif

FDC_RATE  = $4200
FDC_DOR   = $4201
FDC_OUT   = $4205
FDC_MSR   = $4304
FDC_IN    = $4305

LBA_LIMIT = 80 * 2 * 18
ERR_RANGE = 1
ERR_TIMEOUT = 2
ERR_SEEK = 3
ERR_DATA = 4

.segment "BSS"
yx_fdc_command: .res 9
cmd_operation = yx_fdc_command + 0
cmd_unit      = yx_fdc_command + 1
cmd_cylinder  = yx_fdc_command + 2
cmd_head      = yx_fdc_command + 3
cmd_sector    = yx_fdc_command + 4
cmd_size      = yx_fdc_command + 5
cmd_end       = yx_fdc_command + 6
cmd_gap       = yx_fdc_command + 7
cmd_length    = yx_fdc_command + 8
motor_on: .res 1
track_known: .res 1
current_cyl: .res 1
wait_hi: .res 1
transfer_complete: .res 1
result: .res 7
_yx_io_count: .res 2

.segment "CODE"
.proc yx_read_sector
    ldy #$46
    bne transfer
.endproc

.proc yx_write_sector
    ldy #$45
.endproc

transfer:
    inc _yx_io_count
    bne :+
    inc _yx_io_count+1
:
    cpx #>LBA_LIMIT
    bcc :+
    bne invalid_lba
    cmp #<LBA_LIMIT
    bcs invalid_lba
:
    php
    sei
    cld
    sty cmd_operation
    ldy #0
    sec
geo_divide:
    cpx #0
    bne geo_subtract
divcmp = *+1
    cmp #36
    bcc geo_remainder
geo_subtract:
divsub = *+1
    sbc #36
    bcs :+
    dex
    sec
:
    iny
    bne geo_divide
geo_remainder:
    sty cmd_cylinder
    ldx #0
headcmp = *+1
    cmp #18
    bcc :+
headsub = *+1
    sbc #18
    inx
:
    stx cmd_head
    clc
    adc #1                         ; FDC sector IDs start at one
    sta cmd_sector
    sta cmd_end                     ; one sector per command
    txa
    asl a
    asl a
    sta cmd_unit
    lda #2
    sta cmd_size
    lda #$1b
    sta cmd_gap
    lda #$ff
    sta cmd_length
    lda #0
    sta transfer_complete
    jsr prepare_drive
    bcs finish

    ldx #0
@command:
    lda yx_fdc_command,x
    jsr put_command
    bcs finish
    inx
    cpx #9
    bne @command
    jmp stream_sector

invalid_lba:
    lda #ERR_RANGE
    sec
    rts

finish:
    tax
    cmp #ERR_TIMEOUT
    bne :+
    lda #$80                       ; reset a command whose phase is unknown
    sta FDC_DOR
:
    lda #$04                       ; drive A selected, motor off, reset released
    sta FDC_DOR
    lda #0
    sta motor_on                   ; the reset above stopped the drive
    sta track_known
    txa
    plp
    cmp #1                         ; carry set exactly when return code is nonzero
    rts

; Fast PIO loops use status bits RQM, DIO and NDMA. Only the wait path
; touches the timeout counters, leaving the ready path short enough for PIO.
.macro stream_page base, writing
.local poll, stalled, unexpected, done
    ldx #0
    ldy #0
    sty wait_hi
poll:
    lda FDC_MSR
    bpl stalled
.if !::YX_FLOPPY_LEGACY
    and #$60
    .if writing
        cmp #$20
    .else
        cmp #$60
    .endif
    bne unexpected
.endif
.if writing
    lda base,x
    sta FDC_OUT
.else
    lda FDC_IN
    sta base,x
.endif
    inx
    bne poll
    beq done
stalled:
    dey
    bne poll
    dec wait_hi
    bne poll
    jmp timed_out
.if !::YX_FLOPPY_LEGACY
unexpected:
    cmp #$40                       ; controller has entered result phase early
    bne :+
    jmp got_result
:
    jmp timed_out
.endif
done:
.endmacro

stream_sector:
    lda cmd_operation
    cmp #$45
    beq write_data
    ; Fast bounded RQM polling as in V9.2-F. Stay within the byte time
    ; also on the $68FF to $6900 transition. Check all seven result bytes.
    ldx #0
    ldy #0
    sty wait_hi
@low:
    bit FDC_MSR
    bpl @waitlow
    lda FDC_IN
    sta YX_FLOPPY_BUFFER,x
    inx
    bne @low
@high:
    bit FDC_MSR
    bpl @waithigh
    lda FDC_IN
    sta YX_FLOPPY_BUFFER+256,x
    inx
    bne @high
    beq full_transfer
@waitlow:
    dey
    bne @low
    dec wait_hi
    bne @low
    jmp timed_out
@waithigh:
    dey
    bne @high
    dec wait_hi
    bne @high
    jmp timed_out
write_data:
    stream_page YX_FLOPPY_BUFFER, 1
    stream_page YX_FLOPPY_BUFFER + $100, 1
full_transfer:
    inc transfer_complete

got_result:
    ldx #0
@result:
    jsr get_result
    bcs finish_result
    sta result,x
    inx
    cpx #7
    bne @result
    lda transfer_complete
    beq data_error
    lda result
    and #$f8                       ; discard head and unit bits in ST0
    beq @normal
    cmp #$40                       ; expected PIO completion at EOT
    bne data_error
    lda result + 1
    cmp #$80                       ; EOC must be the only ST1 flag
    bne data_error
    lda result + 2
    beq success
    bne data_error
@normal:
    lda result + 1
.if !::YX_FLOPPY_LEGACY
    ora result + 2                 ; legacy M169 places C here instead of ST2
.endif
    bne data_error
success:
    ldx #0
    lda #0
    plp
    clc
    rts
finish_result:
    jmp finish

data_error:
    lda #ERR_DATA
    bne finish_result

timed_out:
    lda #ERR_TIMEOUT
    bne finish_result

.proc yx_motor_off
    lda #$04                       ; drive A selected, motor off, reset released
    sta FDC_DOR
    lda #0
    sta motor_on
    rts
.endproc

.proc prepare_drive
    lda motor_on
    bne geo_position
    ; Firmware sequence resets FDC and starts drive A without DMA/IRQ gating.
    lda #$80
    jsr reset_step
    lda #$10
    jsr reset_step
    lda #$14
    sta FDC_DOR
rate_byte = *+1
    lda #0                         ; 0=500, 2=250 kbit/s
    sta FDC_RATE
    ldx #YX_FLOPPY_MOTOR_DELAY
    jsr delay
.if !::YX_FLOPPY_LEGACY
    ; Consume reset/ready-change interrupt status before checking seeks.
    ldx #4
local_reset_status:
    jsr sense_interrupt
    bcs local_init_done
    dex
    bne local_reset_status
.endif
    lda #$03                       ; SPECIFY, ND=1 (PIO)
    jsr put_command
    bcs local_init_done
    lda #$df
    jsr put_command
    bcs local_init_done
    lda #$03
    jsr put_command
    bcs local_init_done
    inc motor_on                   ; specified and spinning: later sectors skip all of this
    lda #0
    sta track_known
    jmp geo_position
local_init_done:
    jmp local_done                      ; init failed: carry set, A = ERR_TIMEOUT

geo_position:
    lda track_known
    beq local_recal
    jmp local_seek
local_recal:
    lda #$07                       ; RECALIBRATE drive A
    jsr put_command
    bcs local_done
    lda #0
    jsr put_command
    bcs local_done
    ldx #YX_FLOPPY_SEEK_DELAY
    jsr delay
    jsr sense_interrupt
    bcs local_done
    lda result
    and #$f8
    cmp #$20                       ; seek end with no error
    bne local_seek_error
    lda result + 1
    bne local_seek_error
    lda #0
    sta current_cyl
    inc track_known

local_seek:
    lda cmd_cylinder               ; SEEK only when the head is not there yet
    cmp current_cyl
    beq local_already
    lda #$0f
    jsr put_command
    bcs local_done
    lda cmd_unit
    jsr put_command
    bcs local_done
    lda cmd_cylinder
    jsr put_command
    bcs local_done
    ldx #YX_FLOPPY_SEEK_DELAY
    jsr delay
    jsr sense_interrupt
    bcs local_done
    lda result
    and #$f8
    cmp #$20
    bne local_seek_error
.if !::YX_FLOPPY_LEGACY
    lda result + 1
    cmp cmd_cylinder
    bne local_seek_error
.endif
    lda cmd_cylinder
    sta current_cyl
local_already:
local_ready:
    clc
local_done:
    rts
local_seek_error:
    lda #ERR_SEEK
    ldx #0
    stx track_known                ; next access recalibrates
    sec
    rts
.endproc

.proc sense_interrupt
    lda #$08
    jsr put_command
    bcs @done
    jsr get_result
    bcs @done
    sta result
    cmp #$80                       ; idle controller can return ST0 alone
    beq @empty
    jsr get_result
    bcs @done
    sta result + 1
@done:
    rts
@empty:
    clc
    rts
.endproc

.proc put_command
    pha
    lda #$80
    jsr wait_direction
    pla
    bcs @timeout
    sta FDC_OUT
    rts
@timeout:
    lda #ERR_TIMEOUT
    rts
.endproc

.proc get_result
    lda #$c0
    jsr wait_direction
    bcs @done
    lda FDC_IN
@done:
    rts
.endproc

.proc wait_direction
    ; Preserve X (command/result index). Match RQM and DIO with a bound.
    sta wait_hi
    ldy #0
    tya
    pha
@poll:
    lda FDC_MSR
.if ::YX_FLOPPY_LEGACY
    and #$c0
.else
    and #$e0                       ; NDMA is clear in command/result phase
.endif
    cmp wait_hi
    beq @ready
    iny
    bne @poll
    pla
    clc
    adc #1
    pha
    bne @poll
    pla
    lda #ERR_TIMEOUT
    sec
    rts
@ready:
    pla
    clc
    rts
.endproc

.proc reset_step
    sta FDC_DOR
    bit FDC_MSR
:   bit $2002
    bpl :-
    rts
.endproc
.proc delay
    cpx #0
    beq @done
    ldy #0
@block:
    lda #100
@inner:
    sec
    sbc #1
    bne @inner
    dey
    bne @block
    dex
    bne @block
@done:
    rts
.endproc