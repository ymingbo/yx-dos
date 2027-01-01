; Step 1 probe for YXCDOS: does an external COM at $6000 come back cleanly, and
; can it reach the kernel console entry point?
.setcpu "6502"

DOS_PUTC = $6404

.segment "CODE"
    .byte "YX65"
    jmp start

.segment "CODE"
start:
    cld
    ldx #$ff
    txs
    lda #'A'
    jsr DOS_PUTC
    lda #'B'
    jsr DOS_PUTC
    lda #13
    jsr DOS_PUTC
    lda #10
    jsr DOS_PUTC
    rts
