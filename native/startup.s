.setcpu "6502"
.export _sector, _disk_read, _disk_write, _disk_idle, _run_program, _launch_exe
.import yx_read_sector, yx_write_sector, yx_motor_off, motor_on, track_known
.import _shell, _enable_chinese, zerobss
.import _console_putc, _console_getc, _console_clear, _status_clear, _status_putc, status_selftest, _api_file_find, _api_file_next_sector, _api_read_cluster
.import __KERNEL_LAST__
.importzp sp, ptr1, ptr2, tmp1, tmp2


; Font uses 16 KiB banks 1..16, dictionary data starts at bank 17.
           ; group 0 holds the kernel; the font starts at group 1

_sector = $6800
fat_buffer = $7400
kernel_size = $ec00
kernel_sectors = kernel_size / 512
.segment "ZEROPAGE"
boot_dst: .res 2
boot_entry: .res 2
root_lba: .res 1
boot_count: .res 1
boot_cluster: .res 2
fat_index: .res 1
fat_lba: .res 1
fat_byte: .res 1
fat_cached: .res 1
boot_error: .res 1
retry_count: .res 1
retry_high: .res 1

.segment "BOOT"
    jmp init_drive

boot:
    sei
    cld
    ldx #$ff
    txs
    lda #0
    sta $2000
    sta $2001
    sta $5501
    ; Select program RAM bank zero before loading the upper address window.
    ; $04 gives 16 KB paged windows ($8000-$BFFF from the page register,
    ; $C000-$FFFF from the mask), the same geometry the BIOS uses, so switching
    ; to the cartridge and back restores the kernel exactly.
    lda #$04
    sta $5500
    lda #$20
    sta $4800
    lda #0
    sta $8000
    sta $4800
    ldx #$80
    stx boot_dst+1
    sta boot_dst
    sta fat_cached
    sta motor_on
    sta track_known
    jsr find_kernel
    bcc :+
@failure:
    bit $2002
    lda #0
    sta $2001
    lda #$3f
    sta $2006
    lda #0
    sta $2006
    ldx boot_error
    lda colors,x
    sta $2007
    lda #$3f
    sta $2006
    lda #0
    sta $2006
@halt:
    jmp @halt

:
    lda #<kernel_sectors
    sta boot_count
@load:
    lda boot_cluster
    ldx boot_cluster+1
    bne :+
    cmp #2
    bcc @failure
:
    cpx #>2849
    bcc :+
    bne @failure
    cmp #<2849
    bcs @failure
:
    clc
    adc #31
    bcc :+
    inx
:
    jsr boot_read
    bcs @failure
    ldy #0
@copy_low:
    lda _sector,y
    sta (boot_dst),y
    iny
    bne @copy_low
    inc boot_dst+1
@copy_high:
    lda _sector+$100,y
    sta (boot_dst),y
    iny
    bne @copy_high
    inc boot_dst+1
    ; Redirect by remaining sector count. Both extra windows overlap
    ; shell addresses, so the destination alone cannot identify a segment.
    dec boot_count
    beq @start
    lda boot_count
    ldx #7
:   cmp remaining,x
    beq @change
    dex
    bpl :-
    bmi @next
@change:
    lda destinations,x
    sta boot_dst+1
    cpx #3
    bcs @next
    lda #$20
    sta $4800
    lda banks,x
    sta $8000
    lda #0
    sta $4800
@next:
    lda boot_count
    cmp #116
    bcs @skip_ui
    cmp #115
    bne :+
    jsr boot_art
:   jsr $7800
@skip_ui:
    jsr next_cluster
    bcc @go
    jmp @failure
@go: jmp @load
@start:
    lda #0
    sta $2001
    lda #$20
    sta $4800
    lda #0
    sta $8000
    sta $4800
    sta sp
    lda #$80
    sta sp+1
    jsr zerobss
    jmp _shell
colors: .byte $16,$24,$28,$2a,$21
remaining: .byte 12,32,57,58,61,62,67,70
destinations: .byte $80,$88,$80,$fe,$02,$6e,$f4,$e4
.segment "LOADER"
banks: .byte 26,25,28
.segment "CODE"
_disk_read:
    ldy $6dfd
    beq @floppy
    sta $5a00
    stx $5a01
    ldy #0
:   lda $5800,y
    sta $6800,y
    lda $5900,y
    sta $6900,y
    iny
    bne :-
    lda #0
    tax
    clc
    rts
@floppy: jmp yx_read_sector
_disk_write:
    ldy $6dfd
    beq @real
    lda #6
    sec
    rts
@real: jmp yx_write_sector
_disk_idle = yx_motor_off

.segment "API"
    jmp _console_putc
    jmp _console_getc
    jmp _console_clear
    jmp _enable_chinese
    jmp api_file_find_stub
    jmp api_file_sector_stub
    jmp api_read_cluster_stub
    jmp _status_clear
    jmp _status_putc
    jmp status_selftest
    .import _ime_sector
    jmp _ime_sector          ; $6422, A=0 opens index, 1..N reads a data sector
    .import _console_set_ime_hook
    jmp _console_set_ime_hook ; $6425, X/A = hook address (0 = unhook)
    .import _shell_prompt_loop
    jmp _shell_prompt_loop    ; $6428 legacy
    .import _start_chinese, _get_width
    jmp _start_chinese         ; $642b
    jmp _get_width            ; $642e
    .import _ime_select
    jmp _ime_select           ; $6431

    .import app_dispatch
    jmp app_dispatch           ; $6434
.segment "CODE"
api_read_cluster_stub:
    jsr _api_read_cluster
    cmp #0
    beq @ok
    sec
    rts
@ok:
    clc
    rts

api_file_find_stub:
    jsr _api_file_find
    cmp #0
    beq @ok
    sec
    rts
@ok:
    clc
    rts

api_file_sector_stub:
    jsr _api_file_next_sector
    cmp #0
    beq @ok
    sec
    rts
@ok:
    clc
    rts

.segment "LOADER"
boot_read:
    stx retry_high
    ldy #3
    sty retry_count
@try:
    pha
    jsr yx_read_sector
    sta boot_error
    pla
    bcc @ok
    dec retry_count
    beq @ok
    ldx retry_high
    jmp @try
@ok:rts
init_drive:
    lda #0
    sta $6dfc
    sta $6dfd
    jmp boot
find_kernel:
    lda #19
    sta root_lba
@sector:
    lda root_lba
    ldx #0
    jsr boot_read
    bcs @bad
    lda #<_sector
    sta boot_entry
    lda #>_sector
    sta boot_entry+1
@entry:
    ldy #0
    lda (boot_entry),y
    beq @bad
    ldy #11
    lda (boot_entry),y
    and #$18
    bne @skip
    ldy #0
@compare:
    lda (boot_entry),y
    cmp kernel_name,y
    bne @skip
    iny
    cpy #11
    bne @compare
    ldy #28
    lda (boot_entry),y
    cmp #<kernel_size
    bne @bad
    iny
    lda (boot_entry),y
    cmp #>kernel_size
    bne @bad
    iny
    lda (boot_entry),y
    iny
    ora (boot_entry),y
    bne @bad
    ldy #26
    lda (boot_entry),y
    sta boot_cluster
    iny
    lda (boot_entry),y
    sta boot_cluster+1
    clc
    rts
@skip:
    clc
    lda boot_entry
    adc #32
    sta boot_entry
    bcc @entry
    inc boot_entry+1
    lda boot_entry+1
    cmp #>(_sector+512)
    bcc @entry
    inc root_lba
    lda root_lba
    cmp #33
    bcc @sector
@bad:
    sec
    rts

.segment "BOOT"
kernel_name: .byte "YXDOS   SYS"
.segment "LOADER"

next_cluster:
    lda boot_cluster+1
    lsr a
    tax
    lda boot_cluster
    ror a
    clc
    adc boot_cluster
    sta fat_index
    txa
    adc boot_cluster+1
    lsr a
    php
    clc
    adc #1
    sta fat_lba
    jsr read_fat
    bcs @pop_bad
    plp
    ldx fat_index
    bcs @upper
    lda fat_buffer,x
    sta fat_byte
    lda fat_buffer+1,x
    bcc @decode
@upper:
    lda fat_buffer+256,x
    sta fat_byte
    inx
    beq @cross
    lda fat_buffer+256,x
    jmp @decode
@cross:
    inc fat_lba
    lda fat_lba
    jsr read_fat
    bcs @failed
    lda fat_buffer
@decode:
    ldx boot_cluster
    stx fat_index
    lsr fat_index
    bcc @even
    ldx #4
@shift:
    lsr a
    ror fat_byte
    dex
    bne @shift
@even:
    and #$0f
    sta boot_cluster+1
    lda fat_byte
    sta boot_cluster
    clc
@failed:
    rts
@pop_bad:
    plp
    sec
    rts

read_fat:
    cmp fat_cached
    beq @ready
    pha
    ldx #0
    jsr boot_read
    bcs @error
    pla
    sta fat_cached
    ldx #0
@copy:
    lda _sector,x
    sta fat_buffer,x
    lda _sector+$100,x
    sta fat_buffer+$100,x
    inx
    bne @copy
@ready:
    clc
    rts
@error:
    pla
    rts


.segment "CODE"
_run_program:
    jmp $e004

; The firmware executable owns $6000-$7FFF and may boot another program.
; Copy from the staging page while executing from internal RAM.
_launch_exe:
    ; Final handoff only. Patch the original firmware bank mask in bank 29.
    lda #$a0
    sta $4800
    lda #29
    sta $8000
    lda #$80
    sta $4800
    lda #0
    sta ptr1
    lda #$80
    sta ptr1+1
@scan:
    ldy #0
    lda (ptr1),y
    cmp #$d0
    bne @advance
    ldy #2
    lda (ptr1),y
    cmp #$a9
    bne @advance
    iny
    lda (ptr1),y
    cmp #7
    bne @advance
    iny
    lda (ptr1),y
    cmp #$20
    bne @advance
    dey
    lda #$3f
    sta (ptr1),y
    bne @copy
@advance:
    inc ptr1
    bne @scan
    inc ptr1+1
    lda ptr1+1
    cmp #$a0
    bcc @scan
@copy:
    ldx #native_end-native_stub-1
@stage:
    lda native_stub,x
    sta $0300,x
    dex
    bpl @stage
    jmp $0300

native_stub:
    sei
    cld
    lda #0
    sta $2000
    sta $2001
    sta $5501
    sta $80
    sta $82
    lda #$80
    sta $81
    lda #$60
    sta $83
    ldx #$20
    ldy #0
@page:
    lda ($80),y
    sta ($82),y
    iny
    bne @page
    inc $81
    inc $83
    dex
    bne @page
    stx $5500
    stx $4800
    dex
    txs
    jmp $6000
native_end:
.include "console/boot-art.inc"