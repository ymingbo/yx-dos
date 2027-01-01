; Only fixed RAM executes during program bank transitions. Never expose
; the shell's scrolling shadow at $b000 to the app's own bank.
.segment "CODE"
.export _run_banked, app_dispatch
.import _app_file_call
.include "../yx16.inc"
.proc _run_banked
    jsr drain
    lda #29
    jsr map_bank
    jsr $8004
    php
    ldx #0
    stx capture
    pha
    cld
    jsr unmap
    lda #11
    jsr _app_file_call
    jsr _console_flush
    jsr drain
    pla
    plp
    cld
    ldx #0
    rts
.endproc
.proc app_dispatch
    pha
    jsr unmap
    pla
    jsr service
    pha
    lda #29
    jsr map_bank
    pla
    rts
.endproc
.proc service
    cmp #13
    bne :+
    jsr drain
    jsr yx_clear
    lda #0
    rts
:   cmp #12
    beq @editor
    cmp #14
    bne @normal
@editor:
    lsr a
    sec
    sbc #5
    sta editor_key
    lda #0
    sta capture
    inc _editing_mid
    jsr @key
    inc capture
    lda modifiers
    sta $e21e
    dec _editing_mid
    lda #0
    sta editor_key
    rts
@normal:
    cmp #5
    bcs @file
    cmp #PUT
    beq @put
    cmp #KEY
    beq @key
    cmp #LOCATE
    beq @locate
    cmp #CURSOR
    bne :+
    jmp @cursor
:
    ; Redraw an ASCII span from IO. Never allow line wrap or scrolling.
    lda COUNT+1
    bne @bad
    lda COUNT
    clc
    adc column
    bcs @bad
    cmp #33
    bcs @bad
    ldy #0
@validate:
    cpy COUNT
    beq @draw
    lda IO,y
    cmp #32
    bcc @bad
    cmp #127
    bcs @bad
    iny
    bne @validate
@draw:
    ldy #0
:   cpy COUNT
    beq @ok
    lda IO,y
    jsr yx_putc
    iny
    bne :-
@bad: lda #5
    rts
@file:
    jmp _app_file_call
@put:
    lda IO
    jsr yx_putc
    jmp @ok
@key:
    jsr yx_getc
    sta IO
    lda _gb_tail
    sta TAIL
    jmp @ok
@locate:
    lda COL
    cmp #32
    bcs @bad
    ldx #30
    ldy chinese_active
    beq :+
    ldx #14
:   cpx ROW
    bcc @bad
    beq @bad
    sta column
    lda ROW
    sta row
    lda #0
    sta wraps
    sta lead
    sta last_cr
@cursor:
    lda column
    sta COL
    lda row
    sta ROW
    lda #30
    ldx chinese_active
    beq :+
    lda #14
:   sta HEIGHT
@ok: lda #0
    rts

.endproc