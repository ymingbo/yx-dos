; Step 4 probe: the shell calls disk_idle() before handing over, so the drive
; motor is off when the program runs. Read the boot sector a few times and see
; whether the first read comes back empty and a later one succeeds. That tells
; us whether YXCDOS must spin the drive up before touching the file system.
.setcpu "6502"

DOS_PUTC = $6404
FS_FIND  = $8987
PUSHAX   = $D1C4
INCSP2   = $CD52
PTR1     = $96
SP       = $8E
SECTOR   = $6800

.segment "CODE"
    .byte "YX65"
    jmp start

.segment "CODE"
start:
    cld
    lda #0
    sta SP
    lda #$80
    sta SP+1

    ; Try fs_find three times; if a later attempt succeeds the motor state is it.
    ldx #0
@round:
    stx round
    lda #<font_entry
    ldx #>font_entry
    jsr PUSHAX
    lda #<readme_name
    ldx #>readme_name
    jsr FS_FIND
    sta status
    jsr INCSP2

    lda #<'R'
    jsr DOS_PUTC
    lda round
    clc
    adc #'0'
    jsr DOS_PUTC
    lda #'='
    jsr DOS_PUTC
    lda status
    jsr hex_byte
    lda #' '
    jsr DOS_PUTC

    ldx round
    inx
    cpx #4
    bne @round

    jsr crlf

    ; Show the first eight bytes of the sector buffer: the boot sector should
    ; start with $EB or $E9, a jump instruction.
    lda #<msg_entry
    ldx #>msg_entry
    jsr print
    ldx #0
@showentry:
    lda font_entry,x
    jsr hex_byte
    lda #' '
    jsr DOS_PUTC
    inx
    cpx #16
    bne @showentry
    jsr crlf

    lda #<msg_name
    ldx #>msg_name
    jsr print
    ldx #0
@showname:
    lda readme_name,x
    jsr hex_byte
    lda #' '
    jsr DOS_PUTC
    inx
    cpx #11
    bne @showname
    jsr crlf

    lda #<msg_sector
    ldx #>msg_sector
    jsr print
    ldx #0
@show:
    lda SECTOR,x
    jsr hex_byte
    lda #' '
    jsr DOS_PUTC
    inx
    cpx #8
    bne @show
    jsr crlf
    rts

crlf:
    lda #13
    jsr DOS_PUTC
    lda #10
    jmp DOS_PUTC

print:
    sta PTR1
    stx PTR1+1
    ldy #0
@loop:
    lda (PTR1),y
    beq @done
    sty index
    jsr DOS_PUTC
    ldy index
    iny
    bne @loop
@done:
    rts

hex_byte:
    sta hexvalue
    lsr a
    lsr a
    lsr a
    lsr a
    jsr hex_digit
    lda hexvalue
    and #$0f
    jsr hex_digit
    rts
hex_digit:
    cmp #10
    bcc @num
    clc
    adc #$41-10
    jmp DOS_PUTC
@num:
    clc
    adc #$30
    jmp DOS_PUTC

msg_sector: .byte "sector0: ", 0
msg_entry:  .byte "entry:   ", 0
msg_name:   .byte "name:    ", 0
readme_name: .byte "README  TXT"
             .byte 0
font_entry: .res 32
status:     .res 1
round:      .res 1
index:      .res 1
hexvalue:   .res 1
