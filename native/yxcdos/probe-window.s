; Minimal probe: switch the PPU pattern window and hold, without touching the
; PPU data port at all. Anything still on screen therefore comes from the
; selected window. If two different windows look identical, the window select
; never reaches the PPU's pattern fetches.
.setcpu "6502"

PPUCTRL   = $2000
PPUMASK   = $2001
REG5501   = $5501

.segment "CODE"
    .byte "YX65"

    ; Announce through the DOS API first, so the capture proves the program ran.
    ldy #0
@announce:
    lda banner,y
    beq @switched
    jsr $6404
    iny
    bne @announce

@switched:
    sei                      ; no NMI, so nothing can undo the switch
    lda #WINDOW
    sta REG5501              ; PPU pattern fetches now come from this window
    jmp *                    ; hold so the shell cannot repaint

banner: .byte "PROBE 5501=", $30 + (WINDOW / 10), $30 + (WINDOW - (WINDOW / 10) * 10), 13, 10, 0
