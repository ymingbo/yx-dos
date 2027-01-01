.include "../yx16.inc"
.import _editor
.importzp sp
.export _sys
.segment "STARTUP"
.byte "YX16"
; Program bank is zero-padded by stage_program. Private software stack
; and zero page leave the resident runtime intact during SYS calls.
lda #0
sta sp
lda #$c0
sta sp+1
jmp _editor
_sys:
jsr SYS
ldx #0
rts
