; Step 2 probe: from an external COM at $E000, call the kernel's fs_find to
; locate CCLIB16 and report the result. This checks the cc65 fastcall
; convention across the program/kernel boundary: the second argument has to be
; pushed on the software stack before the first goes into A/X.
.setcpu "6502"

DOS_PUTC = $6404
FS_FIND  = $8987
PUSHAX   = $D1C4
INCSP2   = $CD52
PTR1     = $96

.segment "CODE"
    .byte "YX65"
    jmp start

.segment "CODE"
start:
    cld
    jsr announce

    lda #<font_entry
    ldx #>font_entry
    jsr PUSHAX              ; second argument: struct file_entry *
    lda #<font_name
    ldx #>font_name
    jsr FS_FIND             ; first argument: const unsigned char *
    sta status
    jsr INCSP2

    lda #<msg_status
    ldx #>msg_status
    jsr print
    lda status
    jsr hex_byte

    lda #<msg_first
    ldx #>msg_first
    jsr print
    lda font_entry+12
    jsr hex_byte
    lda font_entry+13
    jsr hex_byte

    lda #<msg_size
    ldx #>msg_size
    jsr print
    lda font_entry+17
    jsr hex_byte
    lda font_entry+16
    jsr hex_byte

    lda #13
    jsr DOS_PUTC
    lda #10
    jsr DOS_PUTC
    rts

announce:
    lda #<msg_hello
    ldx #>msg_hello
    jmp print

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

msg_hello:  .byte "S2 start", 13, 10, 0
msg_status: .byte "fs_find status=", 0
msg_first:  .byte "  first=", 0
msg_size:   .byte "  size=", 0
font_name:  .byte "CCLIB16    "
            .byte 0
font_entry: .res 32
status:     .res 1
index:      .res 1
hexvalue:   .res 1
