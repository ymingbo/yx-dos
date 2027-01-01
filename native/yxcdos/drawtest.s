; Controlled experiment: draw one hanzi at a fixed spot and nothing else.
; Run from the DOS prompt; the screen should then show 中 at row 0, column 0,
; filling exactly a 16x16 pixel box. Compare that box against the font data:
; if it matches, write_hanzi is right and any corruption elsewhere is layout.
.setcpu "6502"

DOS_PUTC = $6404
FS_GLYPH = $8465
PUSHAX   = $D1C4
SP       = $8E
PPUADDR  = $2006
PPUDATA  = $2007
PPUMASK  = $2001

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
    lda #0
    sta $2000
    sta PPUADDR
    sta PPUADDR

    ; put cursor at 0,0 through the console so row/column stay consistent
    lda #12                  ; two carriage returns put the cursor at row 2
    jsr DOS_PUTC
    lda #12
    jsr DOS_PUTC

    ; 中 is D6 D0: lead first, then trail, through the console
    lda #$d6
    jsr DOS_PUTC
    lda #$d0
    jsr DOS_PUTC
    rts
