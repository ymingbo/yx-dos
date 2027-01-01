.setcpu "6502"
.export _ime_select, _ime_init, ime_key
STATUS_CLEAR = $6419
STATUS_PUTC = $641c
SET_HOOK = $6425
LOAD_FONT = $642b
PAGE_SIZE = 5
BUF = $6800
NAMEBUF = $7C00
.segment "IMEVARS"
.import status_column, _get_width
.export english_label
zone:     .res 1
qw:       .res 1
pair_tmp: .res 1
width:    .res 1
method:   .res 1
query:    .res 9
qlen:     .res 1
count:    .res 1
visible:  .res 1
cand:     .res PAGE_SIZE*2
pos:      .res 2
ch:       .res 1
idx:      .res 1
nbval:    .res 1
pgbase:   .res 1                 ; 当前页第一个候选的序号（步步高 PageBase）
dirty:    .res 1                 ; query 改过、候选还没重查
pick_byte: .res 1
english:  .res 1
kb:       .res 1                 ; 钩子收到的按键值
sbuf:     .res 512

.segment "EDITOR"
_ime_select:
    pha
    jsr LOAD_FONT
    tax
    pla
    cpx #0
    bne @failed
    jmp ime_key
@failed:
    rts
_ime_init:
    lda #0
    sta method
    sta pgbase
    sta zone
    sta qw
    sta qlen
    sta count
    sta opened
    sta cached
    lda #6
    sta width
    lda #1
    sta english
    sta dirty
    lda #>ime_key
    ldx #<ime_key
    jmp SET_HOOK
ime_key:
    sta kb
    cmp #$b8
    beq @redraw
    cmp #0
    bne :+
@redraw:
    lda count
    beq @label
    jmp show_page
@label: jmp prompt
:   cmp #$a8
    bne :+
    jmp symbol_next
:   cmp #$a0
    bne :+
    lda #1
    sta qw
    jmp reset_zone
:   ldx zone
    beq dispatch
    jmp symbol_key
dispatch:
    cmp #$c0
    bcc :+
    ldx count
    bne @alt_pick
    lda #0
    rts
@alt_pick:
    sec
    sbc #$c0-'1'
    jmp do_choose
:   cmp #$a1
    beq @select
    cmp #$a2
    bne @normal
@select:
    sec
    sbc #$a1
    sta method
    tax
    lda widths,x
    sta width
    lda #0
    sta opened
    sta cached
    jmp chinese
@normal:
    cmp #$a3
    beq chinese
    cmp #$a9
    beq western
    ldx qw
    beq :+
    jmp qw_key
:   ldx english
    bne pass
    ldx qlen
    beq letter
    cmp #13
    beq @go_enter
    cmp #27
    beq @go_enter
    cmp #3
    beq @go_enter
    cmp #8
    beq @go_back
    cmp #127
    beq @go_back
    cmp #' '
    beq @go_space
    cmp #','
    beq @go_up
    cmp #'<'
    beq @go_up
    cmp #'.'
    beq @go_down
    cmp #'>'
    beq @go_down
    cmp #'1'
    bcc letter
    cmp #'9'+1
    bcs letter
    jmp do_choose

; 短跳中转：分支目标离 key 太远（超出 ±127 会 Range error），
; 这里就近 jmp 出去。
@go_enter: jmp do_enter
@go_back:  jmp do_back
@go_space: jmp do_space
@go_up:    jmp do_page_up
@go_down:  jmp do_page_down

western:
    lda #1
    bne mode
chinese:
    lda #0
mode:
    sta english
    lda #0
    sta qw
reset_zone:
    lda #0
    sta zone
    jmp do_enter
prompt:
    jsr status_label
    jsr finish_bar
key:
    lda #0                   ; consumed
    rts
other:
    ldx qlen
    bne key
pass:
    lda kb
    ldx #0
    rts
letter:
    cmp #'A'
    bcc lower
    cmp #'Z'+1
    bcs lower
    clc
    adc #32
    jmp store
lower:
    cmp #'a'
    bcc other
    cmp #'z'+1
    bcs other
store:
    ldx method
    beq :+
    and #$df
:   ldx qlen
    cpx width
    bcs key
    sta query,x
    inc qlen
    jmp refresh
do_back:
    dec qlen
refresh:
    lda #1
    sta dirty
    lda #0
    sta count
    sta pgbase
    lda qw
    bne @label
    jsr ensure_lookup
    lda count
    bne show_page
@label:
    jmp prompt
do_enter:
    lda #0
    sta qlen
    sta count
    sta pgbase
    lda #1
    sta dirty
    jmp prompt
do_space:
    lda count
    beq :+
    lda #'1'
    jmp do_choose
:   jsr ensure_lookup
    lda count
    beq say_bad
    lda #0
    sta pgbase                 ; 新的一次查询从第 1 页开始
show_page:
    jsr load_choices
    jsr status_label
    ; Fixed five-slot field, including partial pages. Reserve both arrows.
    jsr fill_gap
    lda #(31 - 3 * PAGE_SIZE)
    ldx pgbase
    beq :+
    sec
    sbc #1
    sta status_column
    lda #'<'
    jsr STATUS_PUTC
    jmp @start
:   sta status_column
@start:
    lda #0
    sta ch                     ; 候选序号
loop_page:
    lda ch
    cmp visible
    bcs page_done
    asl a                      ; 候选序号 * 2 得字节偏移
    tax
    ; 序号按本页从 1 起（步步高也是每页重新编号 1-5）
    lda ch
    clc
    adc #'1'
    jsr STATUS_PUTC
    lda cand,x
    jsr STATUS_PUTC
    lda cand+1,x
    jsr STATUS_PUTC
    inc ch
    jmp loop_page
page_done:
    ; 翻页提示：还有下一页打 '>'，否则不画
    lda pgbase
    clc
    adc #PAGE_SIZE
    cmp count
    bcs say_end
    lda #'>'
    jsr STATUS_PUTC
say_end:
    jsr finish_bar
    jmp key
say_bad:
    jsr status_label
    lda #'?'
    jsr STATUS_PUTC
    jmp say_end
do_choose:
    sec
    sbc #'1'
    sta idx                    ; 按下数字 → 当前页内的 0-4 序号
    lda count
    bne choose_ok
    jsr ensure_lookup
choose_ok:
    jsr load_choices
    lda idx
    cmp visible
    bcs do_unknown
    asl a
    tax
    lda cand,x
    sta nbval                  ; 先存起来：PUTCHAR 会破坏 X
    lda cand+1,x
    sta pick_byte
    lda #0
    sta zone
emit_pair:
    jsr do_enter
    ldx pick_byte
    lda nbval                ; return GB high byte in A, low byte in X
    rts
do_unknown:
    jmp key

; ---------------------------------------------------------------- page
; 翻页（步步高 [,<]/[.>] = Page Up / Page Down）。
do_page_down:
    lda count
    beq @ret
    lda pgbase
    clc
    adc #PAGE_SIZE
    cmp count
    bcc @set                   ; pgbase+PAGE < count 才有下一页
    bcs @ret
@set:
    sta pgbase
    jmp show_page
@ret:
    jmp key
do_page_up:
    lda count
    beq @ret
    lda pgbase
    beq @ret                   ; 已是第一页
    sec
    sbc #PAGE_SIZE
    bcs @set                   ; 没借位，直接用
    lda #0
@set:
    sta pgbase
    jmp show_page
@ret:
    jmp key

; ---------------------------------------------------------------- status
english_label:
    jsr STATUS_CLEAR
    jmp english_text
 .segment "HIGH"
; Replace text directly, padding the gap and erasing only the old suffix.
fill_gap:
    ldx #15
    lda pgbase
    bne fill_to
    inx
    bne fill_to
finish_bar:
    lda status_column
    pha
    ldx #32
    jsr fill_to
    pla
    sta status_column
    rts
fill_to:
    cpx status_column
    beq @done
    bcc @done
    lda #' '
    jsr STATUS_PUTC
    jmp fill_to
@done: rts
.segment "EDITOR"
status_label:
    lda #0
    sta status_column
    lda zone
    ora qw
    bne @chinese
    lda english
    beq @chinese
    jmp english_text
@chinese:
    lda kb
    cmp #$b8
    bne :+
    jsr print_width
:   ldx #24
    lda zone
    bne sl
    ldx #15
    lda qw
    bne sl
    ldx #0
    lda method
    beq sl
    ldx #5
sl:
    lda status_text,x
    beq sl_space
    jsr STATUS_PUTC
    inx
    bne sl
sl_space:
    lda #' '
    jsr STATUS_PUTC
sl_q:
    ldx #0
sl_q_loop:
    cpx qlen
    beq sl_done
    lda query,x
    beq sl_done
    jsr STATUS_PUTC
    inx
    bne sl_q_loop
sl_done:
    rts

.segment "LOADER"
print_width:
    jsr _get_width
    asl a
    tax
    lda marks,x
    jsr STATUS_PUTC
    lda marks+1,x
    jsr STATUS_PUTC
    lda #$bd
    jsr STATUS_PUTC
    lda #$c7
    jmp STATUS_PUTC
marks: .byte $b0,$eb,$c8,$ab
english_text:
    jsr print_width
    ldx #0
:   lda en_text,x
    jsr STATUS_PUTC
    inx
    cpx #10
    bne :-
    rts
en_text: .byte ' ',$d3,$a2,$ce,$c4,'/',$ca,$fd,$d7,$d6
.segment "CODE"
widths: .byte 6,4
fname: .byte "PINYIN  DAT"
wname: .byte "WUBI86  DAT"
status_text: .byte $c6,$b4,$d2,$f4,0, $ce,$e5,$b1,$ca,0, $d3,$a2,$ce,$c4,0
    .byte $c7,$f8,$ce,$bb,$b9,$fa,$b1,$ea,0, $b7,$fb,$ba,$c5,0
.include "ime_lookup.inc"

; Copy only the current page. Candidate reads are independent of sector I/O.
load_choices:
    lda count
    sec
    sbc pgbase
    cmp #PAGE_SIZE
    bcc :+
    lda #PAGE_SIZE
:   sta visible
    beq @done
    asl a
    sta ch
    lda pos
    sta ptr
    lda pos+1
    sta ptr+1
    lda pgbase
    asl a
    tay
    ldx #0
@copy:
    lda (ptr),y
    sta cand,x
    iny
    inx
    cpx ch
    bne @copy
@done:
    rts
.include "ime_extra.inc"