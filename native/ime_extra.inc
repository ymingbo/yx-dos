
.segment "EXTRA"
; Inclusive GB2312 ranges. Reserved cells cannot be selected or committed.
ranges:
    .byte $a1,$a1,$fe, $a2,$b1,$e2, $a2,$e5,$ee, $a2,$f1,$fc
    .byte $a3,$a1,$fe, $a4,$a1,$f3, $a5,$a1,$f6, $a6,$a1,$b8
    .byte $a6,$c1,$d8, $a7,$a1,$c1, $a7,$d1,$f1, $a8,$a1,$ba
    .byte $a8,$c5,$e9, $a9,$a4,$ef
range_end:
symbol_next:
    inc zone
    lda zone
    cmp #10
    bcc :+
    lda #1
    sta zone
:   clc
    adc #'0'
    sta query
    lda #1
    sta qlen
    lda #0
    sta cached                 ; the symbol list temporarily owns sbuf
    sta pgbase
    sta count
    lda #<sbuf
    sta pos
    lda #>sbuf
    sta pos+1
    lda zone
    clc
    adc #$a0
    sta nbval
    ldx #0
    ldy #0
@range:
    lda nbval
    cmp ranges,x
    bne @next
    lda ranges+1,x
    sta pick_byte
@pair:
    lda nbval
    sta sbuf,y
    iny
    lda pick_byte
    sta sbuf,y
    iny
    inc count
    inc pick_byte
    cmp ranges+2,x
    bcc @pair
@next:
    inx
    inx
    inx
    cpx #range_end-ranges
    bcc @range
    jmp show_page
symbol_key:
    cmp #0
    bne :+
    jmp show_page
:   cmp #$c0
    bcs @normal
    cmp #$a0
    bcc :+
    ldx #0
    stx zone
    stx qlen
    stx count
@normal:
    jmp dispatch
:   cmp #','
    beq @up
    cmp #'<'
    beq @up
    cmp #'.'
    beq @down
    cmp #'>'
    beq @down
    cmp #' '
    bne :+
    lda #'1'
:   cmp #'1'
    bcc @leave
    cmp #'6'
    bcs @leave
    jmp do_choose
@up: jmp do_page_up
@down: jmp do_page_down
@leave:
    jsr reset_zone
    lda kb
    cmp #27
    beq @swallow
    cmp #13
    beq @swallow
    cmp #8
    beq @swallow
    jmp pass
@swallow: jmp key

qw_key:
    cmp #'0'
    bcc @control
    cmp #'9'+1
    bcc @add
    ora #$20
    cmp #'a'
    bcc @control
    cmp #'g'
    bcs @control
@add:
    ldx qlen
    sta query,x
    inc qlen
    cpx #3
    beq @decode
    jsr STATUS_PUTC
    jmp key
@control:
    ldx qlen
    bne :+
    jmp pass
:   lda kb
    cmp #8
    beq @erase
    cmp #127
    beq @erase
    jmp do_enter
@erase: jmp do_back
@decode:
    ldy #0
    jsr pair
    bcs @invalid
    sta nbval
    jsr pair
    bcs @invalid
    sta pick_byte
    lda nbval
    cmp #$b0
    bcc @symbol
    cmp #$f8
    bcs @invalid
    cmp #$d7
    bne @ok
    lda pick_byte
    cmp #$fa
    bcs @invalid
@ok: jmp emit_pair
@symbol:
    ldx #0
@check:
    lda nbval
    cmp ranges,x
    bne @skip
    lda pick_byte
    cmp ranges+1,x
    bcc @skip
    cmp ranges+2,x
    bcc @ok
    beq @ok
@skip:
    inx
    inx
    inx
    cpx #range_end-ranges
    bcc @check
@invalid:
    jsr do_enter
    lda #'?'
    jsr STATUS_PUTC
    jmp key
pair:
    lda query
    cmp #'a'
    bcs @hex
    jsr nibble
    cmp #10
    bcs @bad
    asl a
    sta pair_tmp
    asl a
    asl a
    adc pair_tmp
    sta pair_tmp
    jsr nibble
    cmp #10
    bcs @bad
    adc pair_tmp
    beq @bad
    cmp #95
    bcs @bad
    adc #$a0
    rts
@hex:
    jsr nibble
    asl a
    asl a
    asl a
    asl a
    sta pair_tmp
    jsr nibble
    ora pair_tmp
    cmp #$a1
    bcc @bad
    cmp #$ff
    rts
@bad: sec
    rts
nibble:
    lda query,y
    iny
    cmp #'a'
    bcc :+
    sbc #'a'-10
    rts
:   sec
    sbc #'0'
    rts
