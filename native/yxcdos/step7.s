; Step 7 probe: find the working argument order for fs_read by brute force.
; Four variants, each starting from a clean sp:
;   A: cluster in A/X, next pushed        (the compiler's own order)
;   B: next in A/X, cluster pushed
;   C: cluster in A/X, nothing pushed
;   D: both pushed, cluster on top
; The variant that returns 0 is the one to use.
.setcpu "6502"

DOS_PUTC = $6404
FS_READ  = $8B4F
PUSHAX   = $D1C4
PTR1     = $96
SP       = $8E

.segment "CODE"
    .byte "YX65"
    jmp start

.segment "CODE"
start:
    cld
    jsr reset_sp
    lda #<nextbuf
    ldx #>nextbuf
    jsr PUSHAX
    lda #2
    ldx #0
    jsr FS_READ
    sta rA
    jsr reset_sp

    lda #2
    ldx #0
    jsr PUSHAX
    lda #<nextbuf
    ldx #>nextbuf
    jsr FS_READ
    sta rB
    jsr reset_sp

    lda #2
    ldx #0
    jsr FS_READ
    sta rC
    jsr reset_sp

    lda #2
    ldx #0
    jsr PUSHAX
    lda #<nextbuf
    ldx #>nextbuf
    jsr PUSHAX
    lda #2
    ldx #0
    jsr FS_READ
    sta rD
    jsr reset_sp

    lda #<msgA
    ldx #>msgA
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

    lda #<msg_sec
    ldx #>msg_sec
    jsr print
    ldx #0
@show:
    lda $6800,x
    jsr hex_byte
    lda #' '
    jsr DOS_PUTC
    inx
    cpx #8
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

msgA:    .byte "A B C D = ", 0
msg_sec: .byte "sector: ", 0
nextbuf: .res 2
rA: .res 1
rB: .res 1
rC: .res 1
rD: .res 1
index: .res 1
hexvalue: .res 1
