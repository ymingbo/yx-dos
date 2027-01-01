; Native adaptation of Smcdos.asm KeyBoardProc, QW_GBProcIN, FuHaoProc,
; FuHaoList and Full_Half. No BBG bank registers or fixed zero-page cells.
.export _bbg_init, _bbg_key, _bbg_candidate
.export _bbg_gb_mode, _bbg_ascii_mode
.export _bbg_mode, _bbg_full, _bbg_count, _bbg_buffer, _bbg_error, _bbg_is_gb
.segment "BSS"
_bbg_mode:    .res 1
_bbg_full:    .res 1
_bbg_count:   .res 1
_bbg_error:   .res 1
_bbg_is_gb:   .res 1
_bbg_buffer:  .res 4
saved_mode:   .res 1
symbol_row:   .res 1
symbol_first: .res 1
key_ascii:    .res 1
key_scan:     .res 1
pair_first:   .res 1
pair_temp:    .res 1
.segment "CODE"
_bbg_gb_mode:
    lda #0
    sta _bbg_mode
    sta _bbg_count
    rts

_bbg_ascii_mode:
    lda #9
    sta _bbg_mode
    sta _bbg_count
    rts

_bbg_init:
    lda #0
    sta _bbg_full
    sta _bbg_count
    sta _bbg_error
    sta _bbg_is_gb
    lda #9                  ; native shell starts in western mode
    sta _bbg_mode
    rts

consumed:
    lda #0
    tax
    rts

_bbg_candidate:
    ldx _bbg_mode
    cpx #8
    bne consumed
    cmp #1
    bcc consumed
    cmp #6
    bcs consumed
    sec
    sbc #1
    clc
    adc symbol_first
    bcs consumed
    cmp #$ff
    beq consumed
    ldx symbol_row
    rts

_bbg_key:
    sta key_ascii
    stx key_scan
    ldy #0
    sty _bbg_error
    sty _bbg_is_gb
    cmp #0
    bne dispatch
    cpx #$66                 ; Ctrl-F9
    bne :+
    lda _bbg_full
    eor #1
    sta _bbg_full
    jmp reset_composition
:   cpx #$68                 ; Alt-F1
    bne :+
    lda #0
    beq set_mode
:   cpx #$71                 ; Alt-F10
    bne :+
    lda #9
    bne set_mode
:   cpx #$70                 ; Alt-F9
    bne dispatch
    lda _bbg_mode
    cmp #8
    beq next_row
    sta saved_mode
    lda #$a1
    bne start_row
next_row:
    ldx symbol_row
    inx
    cpx #$aa
    bcc :+
    ldx #$a1
:   txa
start_row:
    sta symbol_row
    lda #$a1
    sta symbol_first
    lda #8
set_mode:
    sta _bbg_mode
reset_composition:
    lda #0
    sta _bbg_count
    jmp consumed

dispatch:
    lda _bbg_mode
    beq qw_gb
    cmp #8
    bne passthrough
    lda key_ascii
    cmp #'1'
    bcc symbol_page
    cmp #'6'
    bcs symbol_page
    sbc #'0'-1               ; carry clear after CMP #6
    jsr _bbg_candidate
    cpx #0
    bne gb_output
    beq leave_symbols
symbol_page:
    ldx key_scan
    cpx #$33
    beq previous_page
    cpx #$34
    bne leave_symbols
    lda symbol_first
    cmp #$fb                 ; last page begins at $fb (position 91)
    bcc :+
    jmp consumed
:   adc #5
    bcc store_page
previous_page:
    lda symbol_first
    cmp #$a1
    bne :+
    jmp consumed
:   sbc #5
store_page:
    sta symbol_first
    jmp consumed
leave_symbols:
    lda saved_mode
    sta _bbg_mode
passthrough:
    lda key_ascii
    ldx _bbg_full
    beq raw
    cmp #' '
    bcc raw
    beq full_space
    cmp #$7f
    bcs raw
    ora #$80
    ldx #$a3
    bne gb_output
full_space:
    lda #$a1
    tax
gb_output:
    inc _bbg_is_gb
    rts
raw:
    ldx key_scan
    rts

qw_gb:
    ldx _bbg_count
    lda key_ascii
    cpx #0
    beq check_digit
    cmp #13
    bne :+
    jmp reset_composition
:   cmp #8
    bne check_digit
    dec _bbg_count
    jmp consumed
check_digit:
    cmp #'0'
    bcc other_key
    cmp #'9'+1
    bcc append
    cmp #'a'
    bcc other_key
    cmp #'f'+1
    bcc append
other_key:
    cpx #0
    beq passthrough
    jmp invalid_key
append:
    sta _bbg_buffer,x
    inx
    stx _bbg_count
    cpx #4
    bne no_result
    lda #0
    sta _bbg_count
    ldy #0
    lda _bbg_buffer
    cmp #'a'
    bcs hex_pair
    jsr decimal_byte
    bcs invalid_key
    sta pair_first
    jsr decimal_byte
    bcs invalid_key
    bcc emit_pair
hex_pair:
    jsr hex_byte
    sta pair_first
    jsr hex_byte
emit_pair:
    ldx pair_first
    cpx #$a1
    bcc invalid_key
    cpx #$ff
    beq invalid_key
    cmp #$a1
    bcc invalid_key
    cmp #$ff
    beq invalid_key
    bne gb_output
invalid_key:
    inc _bbg_error
no_result:
    jmp consumed

; Two decimal digits in range 01..94 mapped into $a1..$fe.
decimal_byte:
    lda _bbg_buffer,y
    iny
    cmp #'9'+1
    bcs bad_decimal
    sec
    sbc #'0'
    asl a
    sta pair_temp
    asl a
    asl a
    adc pair_temp
    sta pair_temp
    lda _bbg_buffer,y
    iny
    cmp #'9'+1
    bcs bad_decimal
    sec
    sbc #'0'
    clc
    adc pair_temp
    beq bad_decimal
    cmp #95
    bcs bad_decimal
    adc #$a0
    rts
bad_decimal:
    sec
    rts
hex_byte:
    jsr nibble
    asl a
    asl a
    asl a
    asl a
    sta pair_temp
    jsr nibble
    ora pair_temp
    rts
nibble:
    lda _bbg_buffer,y
    iny
    cmp #'a'
    bcc :+
    sbc #'a'-10
    rts
:   sec
    sbc #'0'
    rts
