; Verify kernel font handling without reading pixels: ask fs_glyph for a known
; code and print the 32 bytes it returns. If they match the file, the index and
; the sector walk are right and anything wrong on screen is console-side.
.setcpu "6502"

DOS_PUTC = $6404
FS_GLYPH = $8465
PUSHAX   = $D1C4
INCSP2   = $CD52
PTR2     = $98
SP       = $8E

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

    ; Try the four plausible argument orders and report each status.
    jsr reset_sp
    lda #$d0                 ; A: code pushed, bitmap in A/X
    ldx #$d6
    jsr PUSHAX
    lda #<bitmap
    ldx #>bitmap
    jsr FS_GLYPH
    sta rA
    jsr reset_sp
    lda #<bitmap              ; B: bitmap pushed, code in A/X
    ldx #>bitmap
    jsr PUSHAX
    lda #$d0
    ldx #$d6
    jsr FS_GLYPH
    sta rB
    jsr reset_sp
    lda #$d0                 ; C: code in A/X only
    ldx #$d6
    jsr FS_GLYPH
    sta rC
    jsr reset_sp
    lda #0
    sta rD
    lda #<msgABCD
    ldx #>msgABCD
    jsr print
    lda rA
    jsr hex_byte
    lda #' '
    jsr DOS_PUTC
    lda rB
    jsr hex_byte
    lda #' '
    jsr DOS_PUTC
    lda rC
    jsr hex_byte
    lda #' '
    jsr DOS_PUTC
    lda rD
    jsr hex_byte
    jsr crlf
    lda #0
    sta status

    lda #<msg_status
    ldx #>msg_status
    jsr print
    lda status
    jsr hex_byte
    jsr crlf

    ldx #0
@show:
    lda bitmap,x
    jsr hex_byte
    lda #' '
    jsr DOS_PUTC
    inx
    cpx #32
    bne @show
    jsr crlf
    rts

reset_sp:
    lda #0
    sta SP
    lda #$80
    sta SP+1
    rts

crlf:
    lda #13
    jsr DOS_PUTC
    lda #10
    jmp DOS_PUTC
print:
    sta PTR2
    stx PTR2+1
    ldy #0
@loop:
    lda (PTR2),y
    beq @done
    sty index
    jsr DOS_PUTC
    ldy index
    iny
    bne @loop
@done:
    rts
hex_byte:
    sta hexv
    lsr a
    lsr a
    lsr a
    lsr a
    jsr hexdig
    lda hexv
    and #$0f
    jmp hexdig
hexdig:
    cmp #10
    bcc @n
    clc
    adc #$41-10
    jmp DOS_PUTC
@n: clc
    adc #$30
    jmp DOS_PUTC

msg_status: .byte "fs_glyph(D6D0)=", 0
msgABCD:    .byte "A B C D = ", 0
rA: .res 1
rB: .res 1
rC: .res 1
rD: .res 1
status:     .res 1
index:      .res 1
hexv:       .res 1
bitmap:     .res 32
