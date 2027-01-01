; The kernel's first three sectors are resident before this runs.
; Copy the update routine to unused BSS so bank changes cannot hide it.
.segment "SPLASH"
.export welcome_mark
boot_art:
    ; Normal two-plane background while the loader owns the PPU.
    lda #0
    sta $4800
    bit $2002
    lda #$20
    sta $2006
    lda #0
    sta $2006
    tax
    ldy #4
:   sta $2007
    inx
    bne :-
    dey
    bne :-
    ; Clear only the staging rows used by the shared monochrome renderer.
    lda #6
    sta $2006
    stx $2006
    lda #$ff
    ldy #8
:   sta $2007
    inx
    bne :-
    dey
    bne :-
    lda #6
    jsr big_mark
    ; Save the eight rows in not-yet-loaded kernel RAM. Invert to ink=1.
    lda #6
    sta $2006
    lda #0
    sta $2006
    sta ptr2
    lda #$90
    sta ptr2+1
    lda $2007
    ldy #0
:   lda $2007
    eor #$ff
    sta (ptr2),y
    iny
    bne :-
    inc ptr2+1
    lda ptr2+1
    cmp #$98
    bne :-
    lda #$3f
    sta $2006
    sty $2006
    lda #$01
    sta $2007
    lda #$16
    sta $2007
    lda #$20
    sta $2007
    lda #$16
    sta $2007
    sty $2006
    sty $2006
    jsr blank_plane
    jsr blank_plane
    lda #$90
    sta ptr2+1
@row:
    ldy #40
@tile:
    ldx #8
:   lda (ptr2),y
    sta $2007
    iny
    dex
    bne :-
    ; The original cartridge casts the highlight to the left. Shift
    ; by two pixels, carrying the next tile's left edge across the seam.
    cpy #96
    bcc @edge
    cpy #168
    bcc @flat
@edge:
    ldx #8
:   lda (ptr2),y
    asl a
    rol tmp1
    asl a
    rol tmp1
    tya
    sec
    sbc #8
    tay
    lda (ptr2),y
    asl a
    asl a
    sta tmp2
    lda tmp1
    and #3
    ora tmp2
    sta $2007
    tya
    clc
    adc #9
    tay
    dex
    bne :-
    tya
    sec
    sbc #8
    tay
    jmp @next
@flat:
    jsr blank_plane
@next:
    cpy #216
    bne @tile
    inc ptr2+1
    lda ptr2+1
    cmp #$98
    bne @row
    ; Caption tiles 177..192, progress tiles 193..206.
    ldy #0
@caption:
    ldx #8
:   lda mark+128,y
    eor #$ff
    sta $2007
    iny
    dex
    bne :-
    jsr blank_plane
    cpy #128
    bne @caption
    ldy #14
@progress:
    ldx #0
:   lda bar,x
    sta $2007
    inx
    cpx #8
    bne :-
    jsr blank_plane
    dey
    bne @progress
    ; Ten runs in the name table. Keep the existing positions.
    ldx #0
    ldy #1
@place:
    lda hi,x
    sta $2006
    lda lo,x
    sta $2006
    lda count,x
    sta tmp1
:   sty $2007
    iny
    dec tmp1
    bne :-
    inx
    cpx #10
    bne @place
    ldx #tick_end-tick
:   lda tick-1,x
    sta $77ff,x
    dex
    bne :-
    rts
blank_plane:
    lda #0
    ldx #8
:   sta $2007
    dex
    bne :-
    rts
bar: .byte 0,0,0,$55,0,0,0,0
hi: .byte $20,$20,$21,$21,$21,$21,$21,$21,$22,$22
lo: .byte $c5,$e5,$05,$25,$45,$65,$85,$a5,$08,$49
count: .byte 22,22,22,22,22,22,22,22,16,14
; Enter with rendering and NMI off. A = top tile row.
; Expand each nibble horizontally, repeat each row twice.
wide_bits: .byte $00,$03,$0c,$0f,$30,$33,$3c,$3f,$c0,$c3,$cc,$cf,$f0,$f3,$fc,$ff
welcome_mark:
big_mark:
    sta tmp1
    clc
    adc #8
    pha
    ldy #0
@line:
    lda tmp1
    sta $2006
    lda #96
    sta $2006
    lda #4
    sta tmp2
@tile:
    ldx #4
@left:
    txa
    pha
    lda mark,y
    lsr a
    lsr a
    lsr a
    lsr a
    tax
    lda wide_bits,x
    sta $2007
    sta $2007
    iny
    pla
    tax
    dex
    bne @left
    tya
    sec
    sbc #4
    tay
    ldx #4
@right:
    txa
    pha
    lda mark,y
    and #15
    tax
    lda wide_bits,x
    sta $2007
    sta $2007
    iny
    pla
    tax
    dex
    bne @right
    tya
    clc
    adc #4
    tay
    dec tmp2
    bne @tile
    inc tmp1
    lda tmp1
    pla
    cmp tmp1
    beq @done
    pha
    lda tmp1
    lsr a
    tya
    bcc @lower
    sec
    sbc #28
    jmp @next
@lower:
    sec
    sbc #4
@next:
    tay
    jmp @line
@done:
    sec
    sbc #7
draw_words:
    sta tmp1
    lda #<(mark+256)
    sta ptr1
    lda #>(mark+256)
    sta ptr1+1
    lda #6
    sta tmp2
@line:
    lda tmp1
    sta $2006
    lda #48
    sta $2006
    ldy #0
    ldx #40
    jsr @strip
    lda tmp1
    sta $2006
    lda #168
    sta $2006
    ldx #32
    jsr @strip
    tya
    clc
    adc ptr1
    sta ptr1
    bcc :+
    inc ptr1+1
:   inc tmp1
    dec tmp2
    bne @line
    rts
@strip:
    lda (ptr1),y
    iny
    cmp #$a0
    bcc @single
    cmp #$c0
    bcs @single
    and #31
    sta ptr2
    lda #$ff
:   sta $2007
    dex
    dec ptr2
    bne :-
    txa
    bne @strip
    rts
@single:
    sta $2007
    dex
    bne @strip
    rts
tick:
    lda boot_count
    cmp #104
    bcs @return
    cmp #1
    beq @last
    and #7
    cmp #7
    bne @return
    lda #175
    sec
    sbc boot_count
    bne @wait
@last:
    lda #176
@wait:
    ; Original byte offsets 72..176 map to 16-byte patterns at $0C10.
    sec
    sbc #72
    asl a
    clc
    adc #16
    tax
:   bit $2002
    bpl :-
    lda #12
    sta $2006
    stx $2006
    lda #0
    sta $2007
    sta $2007
    lda #$fe
    ldy #4
:   sta $2007
    dey
    bne :-
    lda #0
    sta $2005
    sta $2005
    sta $2000
    lda #$0a
    sta $2001
@return:
    rts
tick_end:
mark:
.incbin "build/mark.bin"
.assert *-boot_art <= 1536, error, "boot splash exceeds first three sectors"
.segment "CODE"
.export _welcome_keys
_welcome_keys:
    .byte "     YXCDOS    Chinese mode",10
    .byte "     HELP      Command guide",10,10,0
