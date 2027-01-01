; 96 bytes per screen. 8-byte lines fit both text modes.
.include "yx16.inc"
.segment "CODE"
.byte "YX16"
    lda ARGS
    beq usage
    ldx #0
:   lda ARGS,x
    sta NAME,x
    beq openfile
    inx
    cpx #13
    bcc :-
usage:
    ldx #0
:   lda help,x
    beq quit
    jsr emit
    inx
    bne :-
quit: lda #0
    rts
openfile:
    call OPEN
    beq page
    rts
page:
    ldx #3
:   lda POS,x
    sta address,x
    dex
    bpl :-
    lda #0
    sta COUNT+1
    lda #96
    sta COUNT
    call READ
    bne failed
    lda COUNT
    beq close
    sta length
    ldx #0
:   lda IO,x
    sta data,x
    inx
    cpx length
    bne :-
    ldx #0
line:
    lda address+2
    jsr hex
    lda address+1
    jsr hex
    lda address
    jsr hex
    lda #':'
    jsr emit
next:
    lda #' '
    jsr emit
    lda data,x
    jsr hex
    inc address
    bne :+
    inc address+1
    bne :+
    inc address+2
:   inx
    cpx length
    beq endpage
    txa
    and #7
    bne next
    jsr newline
    jmp line
endpage:
    jsr newline
    ldx #3
:   lda POS,x
    cmp SIZE,x
    bne waitkey
    dex
    bpl :-
close:
    call CLOSE
failed: rts
waitkey:
    call KEY
    lda IO
    cmp #27
    beq close
    cmp #'q'
    beq close
    cmp #'Q'
    beq close
    jmp page
newline:
    lda #10
    jmp emit
hex:
    pha
    .repeat 4
    lsr a
    .endrepeat
    jsr digit
    pla
    and #15
digit:
    tay
    lda digits,y
emit:
    sta IO
    txa
    pha
    call PUT
    pla
    tax
    rts
help: .byte "HEX file  Key=next  Esc/Q=exit",10,0
digits: .byte "0123456789ABCDEF"
length: .byte 0
address: .res 4
data: .res 96