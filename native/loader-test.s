 .include "yx16.inc"
.segment "CODE"
start: .byte "YX16"
    jmp far_code
.macro check op
    call op
    beq :+
    jmp fail
:
.endmacro
.res 4096-(*-start),$ea
far_code:
    lda $bfff
    cmp #$ab
    bne fail
    lda ARGS
    cmp #'t'
    bne fail
    lda ARGS+4
    bne fail
    jmp main
fail: lda #5
    rts
main:
    ldx #0
:   lda path,x
    sta NAME,x
    inx
    cpx #10
    bne :-
    check CREATE
    ldx #0
:   txa
    sta IO,x
    sta IO+256,x
    inx
    bne :-
    stx COUNT
    lda #2
    sta COUNT+1
    check WRITE
    lda #1
    sta COUNT
    sta COUNT+1
    check WRITE
    check CLOSE
    check OPEN
    lda #$fe
    sta POS
    lda #1
    sta POS+1
    check SEEK
    lda #4
    sta COUNT
    lda #0
    sta COUNT+1
    check READ
    ldx #3
:   lda IO,x
    cmp pattern,x
    beq good
    jmp fail
good: dex
    bpl :-
    check CLOSE
    check CREATE
    lda #1
    sta COUNT
    check WRITE
    check ABORT
    check OPEN
    lda SIZE+1
    cmp #3
    beq :+
    jmp fail
:   check CLOSE
    check CURSOR
    lda HEIGHT
    sta ROW
    call LOCATE
    bne :+
    jmp fail
:   lda #1
    sta COL
    lda #2
    sta ROW
    check LOCATE
    ldx #0
:   lda ok,x
    sta IO,x
    inx
    cpx #11
    bne :-
    stx COUNT
    check REDRAW
    check KEY
    lda IO
    cmp #'z'
    beq :+
    jmp fail
:   check CREATE
    lda #1
    sta COUNT
    check WRITE
    lda #10
    sta IO
    check PUT
    lda #0
    rts
path: .byte "PROBE.TXT",0
ok: .byte "BANK OK KEY"
pattern: .byte $fe,$ff,0,1
.res 16383-(*-start),$ea
.byte $ab