.segment "EXTRA"
.import change_bank
.export _help
_help:
    jsr choose_guide
    jsr _topic
    ldy #25
    jmp change_bank
guide_put:
    ldy #0
    jsr change_bank
    jsr _put
choose_guide:
    ldy #26
    jmp change_bank
