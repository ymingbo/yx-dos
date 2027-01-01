.setcpu "6502"
.segment "RESET"
reset:
    sei
    cld
    ldx #$ff
    txs
    inx
    stx $2000
    stx $2001
    stx $4010
    stx $4015
    stx $5501
    stx $5500
    stx $4800
    lda #$40
    sta $4017
    bit $2002
:   bit $2002
    bpl :-
:   bit $2002
    bpl :-
:   .repeat 8,I
    lda $c100+256*I,x
    sta $6000+256*I,x
    .endrepeat
    inx
    bne :-
    ldx #12
:   lda $c991,x
    sta $7b82,x
    dex
    bpl :-
    ldx #$6f
:   lda $c900,x
    sta $7b90,x
    dex
    bpl :-
    inx
    ldy #nmi_end-nmi
:   lda $c970-1,y
    sta $6dda-1,y
    dey
    bne :-
    stx $6dfb
    lda #1
    sta $6dfc
    sta $6dfd
    jmp $6003
.segment "RAM"
; Resident in the gap between BSS and the IME name buffer.
bootread:
    ldy #0
    beq fetch
read:
    ldy #$80
fetch:
    sty restore+1
    ; 63 sectors per bank. Keep the last sector free for vectors.
    ldy #0
@divide:
    cpx #0
    bne @sub
    cmp #63
    bcc @ready
@sub:
    sec
    sbc #63
    bcs :+
    dex
:   iny
    cpy #13
    bne @divide
    beq zero
@ready:
    asl a
    ora #$80
    sta page0+2
    ora #1
    sta page1+2
    lda $7b82,y
    ora restore+1
    sta select+1
select:
    lda #0
    sta $4800
    lda #0
    sta $5500
    tay
page0:
    lda $8000,y
    sta $6800,y
page1:
    lda $8100,y
    sta $6900,y
    iny
    bne page0
    lda #4
    sta $5500
restore:
    lda #0
    sta $4800
    lda #0
    tax
    clc
    rts
zero:
    lda #0
    tay
:   sta $6800,y
    sta $6900,y
    iny
    bne :-
    tax
    clc
    rts

; An NMI during a sector transfer must still update the clock and keyboard.
; Temporarily restore RAM and invoke the installed handler with an RTI frame.
.segment "IRQ"
nmi:
    pha
    lda #4
    sta $5500
    lda #>resume
    pha
    lda #<resume
    pha
    php
    jmp ($fffa)
resume:
    lda select+1
    sta $4800
    lda #0
    sta $5500
    pla
    rti
nmi_end:
