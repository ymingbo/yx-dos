; Second probe: write a distinctive tile into window 15, point four nametable
; cells at it, then switch $5501 to window 15 and hold.
; Success is a solid striped block in the top-left corner of the screen.
;
; Window 0 stays untouched, so the shell's own glyphs survive a switch back.
.setcpu "6502"

PPUCTRL   = $2000
PPUMASK   = $2001
PPUADDR   = $2006
PPUDATA   = $2007
REG5501   = $5501

.segment "CODE"
    .byte "YX65"

    ldy #0
@announce:
    lda banner,y
    beq @fill
    jsr $6404
    iny
    bne @announce

@fill:
    sei
    ; Rendering off: the PPU address port is rewritten below.
    lda #0
    sta PPUCTRL
    sta PPUMASK

    ; Work in window 15 from the start, so the pattern writes land there.
    lda #15
    sta REG5501

    ; Tile 0 of the window: rows $AA and $55 alternating.
    lda #$00
    sta PPUADDR
    sta PPUADDR
    ldx #8
    lda #$aa
@stripes:
    sta PPUDATA
    eor #$ff
    dex
    bne @stripes

    ; Nametable: point the first four cells at tiles 1-4, which the circuit
    ; reads out of the same window.
    lda #$20
    sta PPUADDR
    lda #$00
    sta PPUADDR
    lda #1
    sta PPUDATA
    lda #2
    sta PPUDATA
    lda #3
    sta PPUDATA
    lda #4
    sta PPUDATA

    lda #$0f
    sta PPUMASK
    lda #$80
    sta PPUCTRL
    jmp *

banner: .byte "PROBE 2 RAN", 13, 10, 0
