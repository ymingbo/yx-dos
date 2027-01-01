; Keep the linear name table in both modes. The status line is the
; physical row immediately before origin, including across the wrap.
.segment "ZEROPAGE"
scroll_job: .res 1
.segment "CODE"
.import __KERNEL_LAST__
BAR = $de00
.assert __KERNEL_LAST__ <= BAR, lderror, "status shadow overlaps kernel"
.proc reset_body
    jsr yx_console_init::reset_names
.endproc
.proc reset_bar
    lda #$ff
    ldx #0
:   sta BAR,x
    sta BAR+256,x
    inx
    bne :-
    rts
.endproc
.proc mirror_bar
    ldx status_active
    bne :+
    rts
:   pha
    lda column
    asl a
    asl a
    asl a
    tax
    ldy half_base
    .repeat 8,I
    lda bitmap+I,y
    eor #$ff
    sta BAR+I,x
    lda bitmap+8+I,y
    eor #$ff
    sta BAR+256+I,x
    .endrepeat
    pla
@exit: rts
.endproc
.proc rotate_body
    lda #1
    sta scroll_job
:   lda scroll_job
    bne :-
    rts
.endproc
; Yuxing PAL: NMI at scanline 291 of 312, 341 dots/line and 3 dots/cycle.
; Wait past the last visible scanline of the next frame. The CPU can
; then use post-render plus vblank. Keep rendering on. A nested NMI
; only accounts for time, leaving the PPU address latch alone.
.proc scroll_vblank
    lda #$80
    sta scroll_job
    ldx #16
    ldy #0
@spin:
    dey
    beq @outer
    jmp @spin
@outer:
    dex
    bne @spin
    ldy #164
@tail:
    dey
    beq @ready
    jmp @tail
@ready:
    bit PPUSTATUS
    lda origin
    lsr a
    lsr a
    lsr a
    sta PPUADDR
    ldx #0
    stx PPUADDR
    .repeat 2,P
:   .repeat 32,I
    lda BAR+256*P+I,x
    sta PPUDATA
    .endrepeat
    txa
    clc
    adc #32
    tax
    beq :+
    jmp :-
:
    .endrepeat
    ; Former bar becomes the empty last body row.
    lda origin
    bne :+
    lda #240
:   sec
    sbc #16
    lsr a
    lsr a
    lsr a
    sta PPUADDR
    stx PPUADDR
    ldx #16
    lda #$ff
:   .repeat 32
    sta PPUDATA
    .endrepeat
    dex
    beq :+
    jmp :-
:   lda origin
    clc
    adc #16
    cmp #240
    bcc :+
    lda #0
:   sta origin
    lda title_left
    beq :+
    dec title_left
:   jsr update_attributes
    lda #0
    sta scroll_job
    jmp apply_scroll
.endproc
