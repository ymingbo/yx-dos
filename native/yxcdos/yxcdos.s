.setcpu "6502"

DOS_ENABLE_CHINESE = $640d

.segment "CODE"
    .byte "YX65"
    jmp DOS_ENABLE_CHINESE
