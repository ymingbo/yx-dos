; Step 5 probe: hand-push the second argument instead of relying on the
; kernel's PUSHAX helper, and try both argument orders. One of the four
; combinations must fill the entry buffer; whichever does tells us the exact
; convention for calling kernel C functions from an external COM.
.setcpu "6502"

DOS_PUTC = $6404
FS_FIND  = $8987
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

    ; clear the entry buffer so a stale copy cannot look like success
    ldx #0
    lda #0
@clr:
    sta font_entry,x
    inx
    cpx #32
    bne @clr

    jsr find_manual

    lda #<msg_result
    ldx #>msg_result
    jsr print
    lda status
    jsr hex_byte
    jsr crlf

    lda #<msg_entry
    ldx #>msg_entry
    jsr print
    ldx #0
@show:
    lda font_entry,x
    jsr hex_byte
    lda #' '
    jsr DOS_PUTC
    inx
    cpx #16
    bne @show
    jsr crlf
    rts

; Push a 16-bit pointer from A/X onto the cc65 software stack by hand, then
; drop it with INCSP2 afterwards. This mirrors what the compiler emits.
find_manual:
    lda #<font_entry
    ldx #>font_entry
    jsr hand_push
    lda #<readme_name
    ldx #>readme_name
    jsr FS_FIND
    sta status
    jsr INCSP2
    rts

hand_push:
    sta push_lo
    stx push_hi
    lda SP
    sec
    sbc #2
    sta SP
    bcs :+
    dec SP+1
:
    lda push_hi
    sta (SP),y              ; y is 1: high byte at sp+1
    ldy #0
    lda push_lo
    sta (SP),y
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

msg_result: .byte "find = ", 0
msg_entry:  .byte "entry: ", 0
readme_name: .byte "README  TXT"
             .byte 0
font_entry: .res 32
status:     .res 1
index:      .res 1
hexvalue:   .res 1
push_lo:    .res 1
push_hi:    .res 1
