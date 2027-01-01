; A = sectors per track. The FDC driver is in RAM.
.export _geometry
_geometry:
    sta headcmp
    sta headsub
    asl a
    sta divcmp
    sta divsub
    cmp #18
    beq :+
    lda #0
    beq :++
:   lda #2
:   sta prepare_drive::rate_byte
    rts
