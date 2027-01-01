.setcpu "6502"

.segment "CODE"
    .byte "YX65"
    ldy #0
next:
    lda banner,y
    beq done
    jsr $6404
    iny
    bne next
done:
    rts

banner: .byte "Hello from DEMO.COM", 10, 0
