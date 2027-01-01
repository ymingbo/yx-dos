.setcpu "6502"
.segment "CODE"
    .byte "YX65"
    lda #$a2
    jmp $6431              ; select resident IME
