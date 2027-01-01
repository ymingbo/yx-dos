.export _console_break
.setcpu "6502"

.export yx_console_init, yx_putc, yx_getc, yx_clear
.export _console_init := yx_console_init, _console_putc := yx_putc
.export _console_getc := yx_getc, _console_clear := yx_clear

.import _fs_glyph, _sector, _fs_load_font
.export _font_blank := blank_screen
.export _dbg_frame_count := frame_count
.export _dbg_vblank_flag := vblank_flag
.export _dbg_nmi_ready := nmi_ready
.export _dbg_nmi_inst_cnt := nmi_inst_cnt
.export _dbg_nmi_readback := nmi_readback
.export _dbg_rs_cnt := rs_cnt
.export _dbg_nmi_handler := nmi_handler

.export _console_flush
.export _status_clear, _status_putc, status_selftest

PPUCTRL   = $2000
PPUMASK   = $2001
PPUSTATUS = $2002
PPUSCROLL = $2005
PPUADDR   = $2006
PPUDATA   = $2007
KEY_LO    = $4202
KEY_HI    = $4203
KEY_DATA  = $4207

COLS = 32
ROWS = 15
KEY_ROWS = 14
CELLS_PER_NMI = 8
ASCII_PER_NMI = 14
SPACE = $20
CAPS_ROW = 9
CAPS_BIT = $20
F1_KEY = $90
F2_KEY = $91
F3_KEY = $92
F4_KEY = $93
F5_KEY = $94
F6_KEY = $95
F7_KEY = $96
F8_KEY = $97
F9_KEY = $98
F10_KEY = $99
F11_KEY = $9a
F12_KEY = $9b

.segment "BSS"
column:     .res 1
row:        .res 1
wraps:      .res 1
last_cr:    .res 1
character:  .res 1
page_index: .res 1
vblank_flag: .res 1
frame_count: .res 1
fb_mark:     .res 1
nmi_ready:   .res 1
nmi_inst_cnt: .res 1
nmi_readback: .res 1
rs_cnt:     .res 1
ime_hook:   .res 2        ; 常驻输入法钩子地址，0 = 无
line:       .res 256    ; 一整页（32 列 × 8 行字节）
lead:       .res 1
half_base:  .res 1
saved_byte: .res 1
page_base:  .res 1
tall:       .res 1
page_half:  .res 1
bitmap:     .res 32
.segment "ZEROPAGE"
ascii_ptr:  .res 2
.segment "BSS"
keys:       .res KEY_ROWS
held:       .res KEY_ROWS
caps:       .res 1
modifiers:  .res 1
key_bits:   .res 1
key_mask:   .res 1
cursor_on:  .res 1
cursor_tick: .res 1
status_column: .res 1
status_lead: .res 1
status_active: .res 1
.export _gb_tail, _get_width, _ime_detach, _column := column, _editing_mid
_gb_tail: .res 1
_editing_mid: .res 1
title_left: .res 1
attr_rows: .res 8
.export _chinese_active := chinese_active
chinese_active: .res 1
bar_dirty: .res 1
attr_dirty: .res 1
fullwidth:  .res 1            ; Ctrl-F9 切换：非 0 时 ASCII 走 $A3 区全角字模
status_row: .res 1
status_saved_column: .res 1
status_saved_row: .res 1
status_saved_lead: .res 1
status_saved_char: .res 1
status_pending: .res 1
head: .res 1
tail: .res 1
origin: .res 1             ; physical top row in pixels, multiple of 16
clear_page: .res 1         ; physical CHR page + 1, zero when idle
.segment "DISPBUF"
disp_buffer: .res 256
.segment "CODE"
; Take over the PPU and keyboard. The caller establishes the mapper state.
.proc yx_console_init
    lda #0
    sta PPUCTRL
    sta PPUMASK
    sta scroll_job
    sta $6dce
    sta $6dcf
    sta $6dd0
    sta $6dd1
    sta $6dd2
    sta $6dd3
    sta fs_bank
    sta nmi_ready
    jsr wait_fresh_vblank
    jsr wait_vblank
    lda #0
    sta PPUCTRL
    sta PPUMASK
    sta KEY_LO
    sta KEY_HI
    sta caps
    sta capture
    sta editor_key
    sta qread
    sta qwrite
    sta cursor_on
    sta status_column
    sta status_lead
    sta status_active
    lda #ROWS-1
    sta status_row
    lda #32
    sta cursor_tick
    lda #0
    ldx #KEY_ROWS - 1
@clear_keys:
    sta held,x
    dex
    bpl @clear_keys

    ; Yuxing monochrome mode. Each adjacent pair of columns shares a
    ; tile number. The circuit supplies the column and screen-half bits.
    lda #$80
    sta $4800
    jsr reset_names
    jmp palette_init
reset_names:
    ldx #$20
    ldy #0
    jsr ppu_address
    ldx #0
@tile:
    txa
    sta PPUDATA
    sta PPUDATA
    inx
    bne @tile
    ldx #0
@lower:
    txa
    sta PPUDATA
    sta PPUDATA
    inx
    cpx #224
    bne @lower
    rts
palette_init:
    ldx #$3f
    ldy #0
    jsr ppu_address
    ; 四个背景调色板：0 号黑底白字（正文），1 号蓝底白字（参考行）。
    ; 步步高初始调色板 PaletteTable = $0e(白) $00 $12(蓝) $20。
    ldx #0
:   lda bg_palette,x
    sta PPUDATA
    inx
    cpx #16
    bne :-
    jsr nmi_install
    jsr db_reset
    jmp clear_blank_screen
.endproc


.proc yx_clear
    jsr blank_screen
    lda #0
    sta title_left
.endproc

.proc clear_blank_screen
    lda #0
    sta origin
    jsr reset_body
    ldx #0
    ldy #0
    jsr ppu_address
    lda #$ff
    ldx #ROWS * 2            ; a character cell is two 8-pixel pages tall
@page:
    sta PPUDATA
    iny
    bne @page
    dex
    bne @page
    lda #0
    sta lead
    sta tall
    sta column
    sta row
    sta wraps
    sta last_cr
    inc bar_dirty
    jsr update_attributes
    jmp show_screen
.endproc

; Print ASCII in A. Preserve A, X and Y. CR, LF and CRLF advance one line.
.proc yx_putc
    pha
    sta character
    txa
    pha
    tya
    pha

    lda lead
    beq @classify
    lda character
    cmp #$a1
    bcc @incomplete
    cmp #$ff
    beq @incomplete
    ldx lead
    jsr _fs_glyph
    pha
    lda #0
    sta lead
    sta last_cr
    pla
    bne @missing
    jsr write_hanzi
    jmp @done
@incomplete:                 ; The lead is not a GB first byte: show it, then retry this byte.
    lda #0
    sta lead
    lda character
    sta saved_byte
    lda #'?'
    jsr yx_putc
    lda saved_byte
    sta character
@classify:
    lda character
    cmp #$80
    bcc @ascii
    cmp #$a1
    bcc @missing
    cmp #$f8
    bcs @missing
    sta lead
    jmp @done
@missing:
    lda #'?'
    jsr yx_putc
    jmp @done
@ascii:
    cmp #$0d
    bne :+
    jmp @cr
:
    cmp #$0a
    bne :+
    jmp @lf
:
    ldx #0
    stx last_cr
    cmp #1
    bne @skip
    jmp @left
@skip:
    cmp #2
    bne @skip2
    jmp @right
@skip2:
    cmp #$08
    bne @skipb
    jmp @backspace
@skipb:
    cmp #SPACE
    bcs :+
    jmp @done
:
    cmp #$7f
    bcc :+
    jmp @done
:
    lda column
    cmp #COLS
    bcc :+
    jsr newline
    inc wraps
:
@print:
@half:
    jsr write_character
    inc column
    jmp @done
@right:
    lda column
    cmp #COLS
    bcc :+
    jsr newline
    inc wraps
:
    inc column
    jmp @done
@left:
    jsr @move_left
    jmp @done
@backspace:
    jsr @move_left
    bcs @done
    lda #SPACE
    sta character
    jsr write_character
    jmp @done
@move_left:
    lda column
    bne @erase
    lda wraps
    beq @left_edge
    lda row
    beq @left_edge
    dec wraps
    dec row
    lda #COLS
    sta column
@erase:
    dec column
    clc
    rts
@left_edge:
    sec
    rts
@cr:
    lda #0
    sta wraps
    lda #1
    sta last_cr
    jsr newline
    jmp @done
@lf:
    lda last_cr
    beq @advance
    lda #0
    sta last_cr
    beq @done
@advance:
    sta wraps                ; last_cr was zero.
    jsr newline
@done:
    pla
    tay
    pla
    tax
    pla
    rts
.endproc

; Flush a GB lead at an explicit stream boundary (EOF or cancellation).
.proc _console_flush
    lda lead
    beq @done
    lda #0
    sta lead
    lda #'?'
    jmp yx_putc
@done:
    rts
.endproc

.segment "LOADER"
.include "status.inc"
.segment "CODE"
.proc db_reset
    lda #0
    sta head
    sta tail
    sta origin
    sta clear_page
    rts
.endproc

; Single producer. Publish one complete 8x16 cell with a single STX.
; Free distance is modulo 256. Leave at least one byte unused.
.proc enqueue
@space:
    lda head
    sec
    sbc tail
    beq @room
    cmp #19
    bcc @space
@room:
    jsr physical_page
    jsr mirror_bar
    ldx tail
    sta disp_buffer,x
    inx
    lda column
    asl a
    asl a
    asl a
    sta disp_buffer,x
    inx
    ldy half_base
.repeat 16
    lda bitmap,y
    eor #$ff
    sta disp_buffer,x
    inx
    iny
.endrepeat
    stx tail
    rts
.endproc

.proc physical_page
    lda origin
    lsr a
    lsr a
    lsr a
    clc
    adc row
    ldx chinese_active
    beq :+
    adc row
:   nop
    cmp #ROWS*2
    bcc :+
    sbc #ROWS*2
:   rts
.endproc

.proc drain
    lda head
    cmp tail
    bne drain
    rts
.endproc

; NMI owns head. Each half has an independent address, 256 bytes apart.
.proc db_flush
    ldx head
    cpx tail
    bne :+
    rts
:   bit PPUSTATUS
    ldy #CELLS_PER_NMI
    lda chinese_active
    bne @cell
    ; English uses only the first half of each queue entry.
    ldy #ASCII_PER_NMI
@ascii:
    lda disp_buffer,x
    sta PPUADDR
    inx
    lda disp_buffer,x
    sta PPUADDR
    inx
    .repeat 8
    lda disp_buffer,x
    sta PPUDATA
    inx
    .endrepeat
    txa
    clc
    adc #8
    tax
    cpx tail
    beq @ascii_done
    dey
    bne @ascii
@ascii_done:
    stx head
    jmp apply_scroll
@cell:
    lda disp_buffer,x
    sta PPUADDR
    clc
    adc #1
    pha
    inx
    lda disp_buffer,x
    sta PPUADDR
    sta fb_mark
    inx
.repeat 8
    lda disp_buffer,x
    sta PPUDATA
    inx
.endrepeat
    pla
    sta PPUADDR
    lda fb_mark
    sta PPUADDR
.repeat 8
    lda disp_buffer,x
    sta PPUDATA
    inx
.endrepeat
@nextcell:
    cpx tail
    beq @finish
    dey
    beq @finish
    jmp @cell
@finish:
    stx head
    jmp apply_scroll
.endproc

.proc newline
    lda #0
    sta column
    sta tall
    jmp advance_row
.endproc

.segment "HIGH"
.proc advance_row
    ldx row
    cpx #ROWS - 2
    bcc :+
    lda chinese_active
    bne @scroll
    cpx #ROWS * 2 - 1
    bcc :+
@scroll:
    jmp scroll_screen
:
    inc row
    rts
.endproc

.segment "CODE"
.proc write_character
    ; ASCII comes from the resident table so echoing never touches the disk.
    ; Copy the glyph into bitmap first, then blit both page halves from there.
    lda character
    sec
    sbc #SPACE
    bcc @control
    cmp #96
    bcs @control
    ldx chinese_active
    beq @bios
    jsr chinese_ascii
    jmp @ready
@bios:
    jsr ascii_glyph
    lda #0
@ready:
    sta half_base
    jmp enqueue
@control:
    lda #0
    ldx #15
:   sta bitmap,x
    dex
    bpl :-
    sta half_base
    jmp enqueue
.endproc

.segment "LOADER"
; SMCDOS GetASCIIFont reads even/odd halves of one 32-byte pair.
.proc chinese_ascii
    lda character
    lsr a
    ldx #0
    jsr _read_bitmap
    lda character
    and #1
    asl a
    asl a
    asl a
    asl a
    tax
    lda status_active
    beq @plain
    lda column
    cmp #16
    bcc @plain
    lda character
    cmp #'1'
    bcc @plain
    cmp #'6'
    bcs @plain
    ; ASCIIFontLow=3 applies to candidate numbers only.
    ldy #12
    txa
    clc
    adc #12
    tax
:   lda bitmap,x
    sta bitmap+3,y
    dex
    dey
    bpl :-
    lda #0
    sta bitmap
    sta bitmap+1
    sta bitmap+2
    rts
@plain:
    txa
    rts
.endproc
.segment "HIGH"
.proc ascii_glyph
    ldx #0
    stx ascii_ptr+1
.repeat 3
    asl a
    rol ascii_ptr+1
.endrepeat
    clc
    adc #<ascii_font
    sta ascii_ptr
    lda ascii_ptr+1
    adc #>ascii_font
    sta ascii_ptr+1
    ; English uses only the first 8 rows.
    lda #0
    ldx #3
@pad:
    sta bitmap,x
    sta bitmap+12,x
    dex
    bpl @pad
    ldy #7
@fetch:
    lda (ascii_ptr),y
    sta bitmap,y
    dey
    bpl @fetch
    rts
.endproc

.segment "CODE"
.proc write_hanzi
    lda column
    cmp #COLS-1
    bcc @room
    jsr newline
    inc wraps
@room:
    lda row
    cmp #ROWS-1
    bne @draw
    lda chinese_active
    beq @draw
    lda status_active
    bne @draw
    jsr scroll_screen
    dec row
@draw:
    lda #0
    sta half_base
    jsr enqueue
    inc column
    lda #16
    sta half_base
    jsr enqueue
    inc column
    rts
.endproc

; Recycle the top row as the new bottom. Clear one 256-byte band per NMI.
.segment "HIGH"
.proc scroll_screen
    ; Both modes pan. Chinese also relocates the status line.
    jsr drain
    lda chinese_active
    bne :+
    lda origin
    clc
    adc #8
    cmp #240
    bcc @set
    lda #0
@set: sta origin
    lda #29
    jmp clear_row
:   jmp rotate_body
.endproc
.proc clear_row
    pha
    jsr drain
    pla
    ldx chinese_active
    beq :+
    asl a
:   sta page_base
    lda origin
    lsr a
    lsr a
    lsr a
    clc
    adc page_base
    cmp #ROWS*2
    bcc :+
    sbc #ROWS*2
:   clc
    adc #1
    sta clear_page
:   lda clear_page
    bne :-
    rts
.endproc
.proc clear_band
    bit PPUSTATUS
    sec
    sbc #1
    sta PPUADDR
    ldx chinese_active
    beq @last
    and #1
    bne @last
    inc clear_page
    jmp @fill
@last:
    lda #0
    sta clear_page
@fill:
    lda #0
    sta PPUADDR
    lda #$ff
    ldx #16
:   .repeat 16
    sta PPUDATA
    .endrepeat
    dex
    bne :-
    jmp apply_scroll
.endproc
.segment "CODE"
.proc blank_screen
    jsr drain
    jsr wait_fresh_vblank
    jsr wait_vblank
    lda #0
    sta PPUMASK
    rts
.endproc

; Fixed work RAM. Never execute from the banked window while mapped.
.segment "ZEROPAGE"
bank_ptr: .res 2
.export fs_bank
fs_bank: .res 1
.segment "LOADER"
.export _ram_probe, _store_page, _fetch_page, _read_bitmap
.proc map_bank
    ldy #$a0
    sty $4800
    sta $8000
    ldy #$80
    sty $4800
    rts
.endproc
unmap:
    lda fs_bank
    jmp map_bank
; Small boards alias bank 9 to 1. Restore both test bytes.
.proc _ram_probe
    lda #1
    jsr map_bank
    lda $8000
    pha
    lda #$55
    sta $8000
    lda #9
    jsr map_bank
    lda $8000
    pha
    lda #$aa
    sta $8000
    lda #1
    jsr map_bank
    ldx #0
    lda $8000
    cmp #$55
    bne :+
    inx
:   lda #9
    jsr map_bank
    pla
    sta $8000
    lda #1
    jsr map_bank
    pla
    sta $8000
    jsr unmap
    txa
    rts
.endproc
; A/X = linear sector. A bank contains 32 sectors.
.proc select_page
    sta bank_ptr
    stx bank_ptr+1
    .repeat 5
    lsr bank_ptr+1
    ror a
    .endrepeat
    clc
    adc #1
    jsr map_bank
    lda bank_ptr
    and #31
    asl a
    ora #$80
    sta bank_ptr+1
    lda #0
    sta bank_ptr
    tay
    rts
.endproc
.proc _store_page
    jsr select_page
:   lda _sector,y
    sta (bank_ptr),y
    iny
    bne :-
    inc bank_ptr+1
:   lda _sector+256,y
    sta (bank_ptr),y
    iny
    bne :-
    jmp unmap
.endproc
.proc _fetch_page
    jsr select_page
:   lda (bank_ptr),y
    sta _sector,y
    iny
    bne :-
    inc bank_ptr+1
:   lda (bank_ptr),y
    sta _sector+256,y
    iny
    bne :-
    jmp unmap
.endproc
.proc _read_bitmap
    pha
    txa
    lsr a
    clc
    adc #1
    jsr map_bank
    txa
    and #1
    sta bank_ptr+1
    pla
    .repeat 5
    asl a
    rol bank_ptr+1
    .endrepeat
    sta bank_ptr
    lda bank_ptr+1
    ora #$80
    sta bank_ptr+1
    ldy #31
:   lda (bank_ptr),y
    sta bitmap,y
    dey
    bpl :-
    jmp unmap
.endproc
.segment "CODE"
.export _glyph_buf := bitmap
.proc show_screen
    jsr wait_fresh_vblank
.endproc
.proc restore_screen
    inc rs_cnt
    jsr apply_scroll
    lda #$80                 ; NMI 打开
    sta PPUCTRL
    lda #1
    sta nmi_ready
    lda #$0a                 ; Background on, including the leftmost column.
    sta PPUMASK
    lda #0
    rts
.endproc

.segment "LOADER"
.proc cursor_step
    dec cursor_tick
    bne @done
    lda #32
    sta cursor_tick
    lda cursor_on
    eor #1
    sta cursor_on
    lda column
    cmp #COLS
    bcs @done
    lda cursor_on
    beq @space
    lda #'_'
    bne @draw
@space:
    lda #' '
@draw:
    sta character
    jsr write_character
@done:
    rts
.endproc

.segment "CODE"

; NMI：每帧置一次 vblank_flag，主程序靠它同步。
.proc nmi_handler
    pha
    txa
    pha
    tya
    pha
    lda #1
    sta vblank_flag
    inc frame_count
    inc $6dd0
    lda $6dd0
    cmp #50
    bcc :+
    lda #0
    sta $6dd0
    inc $6dd1
    bne :+
    inc $6dd2
    bne :+
    inc $6dd3
:   lda scroll_job
    bmi @return
    beq @normal
    jsr scroll_vblank
    jmp @no_db
@normal:
    lda clear_page
    beq :+
    jsr clear_band
    jmp @no_db
:   jsr db_flush
@no_db:
    lda attr_dirty
    beq :+
    jsr update_attributes
    jsr apply_scroll
:   lda capture
    beq :+
    jsr queue_key
:
@return:
    pla
    tay
    pla
    tax
    pla
    rti
.endproc

.proc nmi_install
    inc nmi_inst_cnt
    lda #<nmi_handler
    sta $FFFA
    lda #>nmi_handler
    sta $FFFB
    lda $FFFA               ; 立刻回读，看能不能写进去
    sta nmi_readback
    rts
.endproc

.proc apply_scroll
    bit PPUSTATUS
    lda #$80
    sta PPUCTRL
    lda #0
    sta PPUSCROLL
    lda origin
    sta PPUSCROLL
    rts
.endproc

.proc ppu_address
    stx PPUADDR
    sty PPUADDR
    rts
.endproc


; NMI 驱动的 vblank 等待：NMI 处理程序把 vblank_flag 置 1，
; 主程序轮询这个标志（不再读 $2002，避免和 NMI 抢状态寄存器）。
.proc wait_fresh_vblank
    lda nmi_ready
    beq @not_yet
    lda #0
    sta vblank_flag          ; 清掉旧事件，wait_vblank 等下一次置位
    rts
@not_yet:
    bit PPUSTATUS            ; 初始化早期：NMI 还没开，只能轮询
    rts
.endproc

.proc wait_vblank
    lda nmi_ready
    beq @poll2002
@spin:
    lda vblank_flag
    beq @spin
    rts
@poll2002:
    bit PPUSTATUS
    bpl @poll2002
    rts
.endproc


.segment "IMEVARS"
capture: .res 1
editor_key: .res 1
qread: .res 1
qwrite: .res 1
qslots: .res 16
qmods: .res 16
.segment "EDITOR"
; Only NMI samples during IME I/O. Translate on the foreground thread.
.proc queue_key
    jsr scan_key
    beq @done
    ldx qwrite
    tya
    sta qslots,x
    lda modifiers
    sta qmods,x
    inx
    txa
    and #15
    cmp qread
    beq @done
    sta qwrite
@done: rts
.endproc
.segment "CODE"
.proc scan_key
    ldx #0
@scan:
    lda row_select_lo,x
    sta KEY_LO
    lda row_select_hi,x
    sta KEY_HI
    nop                      ; Allow the matrix to settle, as the ROM does.
    nop
    lda KEY_DATA
    sta keys,x
    and held,x               ; Forget releases, keep consumed key-downs.
    sta held,x
    inx
    cpx #KEY_ROWS
    bne @scan
    ; Sample modifiers after the keys so a host input update mid-scan
    ; can deliver a modifier together with a key on a later row.
    lda #1
    sta KEY_LO
    lda #0
    sta KEY_HI
    nop
    nop
    lda KEY_DATA
    and #$80
    sta modifiers
    lda #0
    sta KEY_LO
    lda #4
    sta KEY_HI
    nop
    nop
    lda KEY_DATA
    and #$20
    ora modifiers
    sta modifiers
    lda KEY_DATA
    and #$40
    beq @caps
    lda modifiers
    ora #$40
    sta modifiers
@caps:
    lda keys+CAPS_ROW
    eor held+CAPS_ROW
    and #CAPS_BIT
    beq @keys
    lda held+CAPS_ROW
    ora #CAPS_BIT
    sta held+CAPS_ROW
    lda caps
    eor #$80
    sta caps
@keys:
    ldy #0                   ; Matrix slot, row * 8 + column.
    ldx #0
@row:
    lda keys,x
    eor held,x               ; held is a subset of keys, so XOR is new downs.
    bne @bits
    tya
    clc
    adc #8
    tay
    jmp @advance
@bits:
    sta key_bits
    lda #1
    sta key_mask
@column:
    lsr key_bits
    bcc @next
    lda held,x
    ora key_mask
    sta held,x
    lda unshifted,y
    bne @done
@next:
    iny
    asl key_mask
    bne @column
@advance:
    inx
    cpx #KEY_ROWS
    bne @row
    lda #0
@done: rts
.endproc
; Wait for a new supported key and return ASCII in A. Preserve X and Y.
.import motor_on, _disk_idle
.proc yx_getc
    txa
    pha
    tya
    pha
@poll:
    lda bar_dirty
    beq :+
    lda #0
    sta bar_dirty
    ldx ime_hook+1
    bne @refresh
    lda chinese_active
    beq :+
    jsr english_label
    jmp @poll
@refresh:
    jsr @call_hook
:   lda motor_on
    beq :+
    jsr _disk_idle
:   jsr wait_fresh_vblank
    jsr wait_vblank
    lda _editing_mid
    bne :+
    jsr cursor_step
:
    ldx qread
    cpx qwrite
    beq @live
    ldy qslots,x
    lda qmods,x
    sta modifiers
    inx
    txa
    and #15
    sta qread
    lda unshifted,y
    jmp @translate
@live:
    jsr scan_key
    bne @translate
    jmp @poll

@translate:
    ldx editor_key
    beq @usual
    cmp #'f'
    beq @alt
    cmp #'h'
    bne @control
@alt:
    bit modifiers
    bvc @usual
    ora #$80
    jmp @return
@control:
    cmp #$80
    bcc @usual
    cmp #$86
    bcs @usual
    ldx modifiers
    pha
    txa
    and #$20
    tax
    pla
    cpx #0
    beq @usual
    clc
    adc #9
    jmp @return
@usual:
    cmp #F1_KEY
    bcc @check_letter
    cmp #F12_KEY+1
    bcs @check_letter
    ; 步步高的组合键：Alt-F1 中文、Alt-F9 符号、Alt-F10 英文、Ctrl-F9 全/半角。
    ; 功能键本身是 $90..$9b，修饰键信息另编码到 $a0 / $b0 两段，否则
    ; 「ora #$10」对 $90 没有任何作用，Alt-F1 与 F1 会得到同一个键码。
    lda modifiers
    and #$40                 ; Alt
    beq @no_alt
    lda unshifted,y
    clc
    adc #$a0 - F1_KEY
    jmp @return
@no_alt:
    lda modifiers
    and #$20                 ; Ctrl
    beq @plain_fkey
    lda unshifted,y
    clc
    adc #$b0 - F1_KEY
    jmp @return
@plain_fkey:
    lda unshifted,y
    jmp @return
@check_letter:
    cmp #'a'
    bcc @special
    cmp #'z'+1
    bcs @special
    tax
    lda modifiers
    and #$20                 ; Ctrl + letter produces ASCII 1-26.
    beq @letter_case
    txa
    and #$1f
    jmp @return
@letter_case:
    lda modifiers            ; Shift XOR Caps Lock for letters only.
    eor caps
    bpl @plain
    txa
    and #$df
    jmp @return
@special:
    bit modifiers
    bmi @with_shift
    bvc @plain
    cmp #'1'
    bcc @plain
    cmp #'6'
    bcs @plain
    ldx chinese_active
    beq @plain
    clc
    adc #$c0-'1'            ; separate Alt+1..5 from ordinary typing
    jmp @return
@with_shift:
    bvc @shifted
    ; Alt+Shift+1..9,0 share the Alt+F1..F10 codes, before punctuation.
    cmp #'0'
    bcc @shifted
    cmp #'9'+1
    bcs @shifted
    lda chinese_active
    beq @shifted
    lda unshifted,y
    cmp #'0'
    bne :+
    lda #'9'+1
:   clc
    adc #$a0-'1'
    jmp @return
@shifted:
    lda shifted,y
    jmp @return
@plain:
    lda unshifted,y
@return:
    sta key_bits
    ; Remove the visible cursor before returning a key that can move it.
    lda cursor_on
    beq @key_done
    lda #0
    sta cursor_on
    lda column
    cmp #COLS
    bcs @key_done
    lda #SPACE
    sta character
    jsr write_character
@key_done:
    lda #0
    sta _gb_tail
    lda key_bits
    cmp #$b8
    bne @try_hook
    lda chinese_active
    beq @eaten
    lda fullwidth
    eor #1
    sta fullwidth
    lda ime_hook+1
    beq @eaten
@try_hook:
    lda editor_key
    beq @normal_hook
    cmp #2
    beq @no_hook
    lda key_bits
    cmp #$e6
    beq @no_hook
    cmp #$e8
    beq @no_hook
@normal_hook:
    lda ime_hook+1
    beq @no_hook
    lda key_bits
    inc capture
    jsr @call_hook
    dec capture
    cmp #0
    beq @eaten
    sta key_bits
    stx _gb_tail
@no_hook:
    pla
    tay
    pla
    tax
    lda key_bits
    rts
@call_hook:
    jmp (ime_hook)
@eaten:
    jmp @poll
.endproc

; 登记/注销常驻输入法钩子。X=低字节，A=高字节；都为 0 表示注销。
.export _console_set_ime_hook
.proc _console_set_ime_hook
    sta ime_hook+1
    stx ime_hook
    rts
.endproc

_get_width:
    lda fullwidth
    rts
_ime_detach:
    ; Built-in IME code survives a COM load. Drop only external hooks.
    lda ime_hook+1
    beq @done
    cmp #>ime_key
    bne :+
    lda ime_hook
    cmp #<ime_key
    beq @done
:
    lda #0
    sta ime_hook+1
    sta ime_hook
    inc bar_dirty
    jmp _status_clear
@done: rts
_console_break:
    lda #0
    sta KEY_LO
    lda #4
    sta KEY_HI
    nop
    nop
    lda KEY_DATA
    and #$20
    beq @done
    lda #0
    sta KEY_HI
    lda #$80
    sta KEY_LO
    nop
    nop
    lda KEY_DATA
    and #$40
@done:
    pha
    lda #0
    sta KEY_LO
    sta KEY_HI
    pla
    rts


; ------------------------------------------------------------------ 键盘扫描表
row_select_lo:
    .byte $01, $02, $04, $08, $10, $20, $40, $80, $00, $00, $00, $00, $00, $00
row_select_hi:
    .byte $00, $00, $00, $00, $00, $00, $00, $00, $01, $02, $04, $08, $10, $20

shifted:
    .byte $1B, $00, $26, $00, $00, $00, $00, $00
    .byte $00, $0D, $00, $2A, $2F, $80, $08, $00
    .byte $00, $00, $00, $2B, $00, $81, $82, $83
    .byte $00, $37, $38, $2D, $39, $00, $00, $00
    .byte $00, $5E, $00, $7D, $00, $00, $00, $20
    .byte $00, $25, $00, $7B, $00, $7F, $00, $3F
    .byte $00, $24, $00, $00, $00, $7C, $00, $3E
    .byte $00, $23, $2B, $00, $00, $22, $00, $3C
    .byte $00, $40, $5F, $00, $00, $3A, $00, $00
    .byte $00, $21, $29, $00, $00, $00, $00, $00
    .byte $00, $7E, $28, $00, $00, $00, $00, $00
    .byte $00, $0D, $2A, $00, $00, $00, $00, $00
    .byte $2E, $00, $34, $36, $35, $88, $84, $86
    .byte $00, $30, $31, $33, $32, $00, $09, $00

unshifted:
    .byte $1B, $98, $37, $72, $61, $00, $00, $00
    .byte $00, $0D, $00, $2A, $2F, $80, $08, $9B
    .byte $00, $00, $00, $2B, $00, $81, $82, $83
    .byte $00, $37, $38, $2D, $39, $9A, $85, $87
    .byte $97, $36, $65, $5D, $6C, $7A, $6E, $20
    .byte $96, $35, $77, $5B, $6B, $7F, $62, $2F
    .byte $95, $34, $71, $70, $6A, $5C, $76, $2E
    .byte $94, $33, $3D, $6F, $68, $27, $63, $2C
    .byte $93, $32, $2D, $69, $67, $3B, $78, $6D
    .byte $92, $31, $30, $75, $66, $00, $00, $00
    .byte $91, $60, $39, $79, $64, $00, $00, $00
    .byte $90, $0D, $38, $74, $73, $00, $00, $00
    .byte $2E, $99, $34, $36, $35, $88, $84, $86
    .byte $00, $30, $31, $33, $32, $00, $09, $00

.assert unshifted - shifted = KEY_ROWS * 8, error, "unshifted key table length"

; 属性表 64 字节（8x8，每字节覆盖 4x4 个 tile）。前 7 行（0..55）为 0；
; 最后一行的 8 字节覆盖 y=224..239，即第 14 个字符行 = 参考行（步步高 ChineseLine equ 14），
; 全部取调色板 1（蓝底白字）。字节值 1 = 调色板 1。
; Inverted 1bpp. Both states of the second plane give identical colours.
bg_palette:
    .byte $20,$0f,$20,$0f, $20,$12,$20,$12
    .byte $20,$0f,$20,$0f, $20,$0f,$20,$0f
.segment "EDITOR"
.import _ime_init, ime_key
.export status_column
.export _start_chinese
.proc _start_chinese
    jsr _fs_load_font
    cmp #0
    bne @return
    lda chinese_active
    bne @success
    jsr drain
    lda #1
    sta chinese_active
    jsr yx_clear
@success:
    jsr _ime_init
    lda #0
@return:
    rts
.endproc
.import english_label
.export _chinese_title
.proc _chinese_title
    jsr blank_screen
    lda #3                     ; Two title rows and the top margin
    sta title_left
    jsr clear_blank_screen
    ldx #0
@next:
    lda title,x
    beq @end
    jsr yx_putc
    inx
    bne @next
@end:
    rts
title: .incbin "build/title.bin"
.endproc

; Each attribute byte covers two 16-pixel rows. Combine title and status
; before writing so clearing one half cannot erase the neighbouring half.
.proc update_attributes
    lda #0
    sta attr_dirty
    ldx #7
:   sta attr_rows,x
    dex
    bpl :-
    lda chinese_active
    beq @send
    lda title_left
    beq @bar
    ; Upper margin stays blank. Release each title row on scroll.
    cmp #2
    bcc :+
    ldx #$50
    stx attr_rows
:   ldx #$05
    stx attr_rows+1
@bar:
    lda origin
    bne :+
    lda #240
:   sec
    sbc #16
    tay
    .repeat 5
    lsr a
    .endrepeat
    tax
    tya
    and #16
    beq :+
    lda #$50
    bne @merge
:   lda #$05
@merge:
    ora attr_rows,x
    sta attr_rows,x
@send:
    bit PPUSTATUS
    lda #$23
    sta PPUADDR
    lda #$c0
    sta PPUADDR
    .repeat 8,I
    lda attr_rows+I
    .repeat 8
    sta PPUDATA
    .endrepeat
    .endrepeat
    rts
.endproc
.include "fixed-bar.inc"
.include "app.inc"
.export _screen_ascii
.proc _screen_ascii
    jsr drain
    lda #0
    sta chinese_active
    sta fullwidth
    sta ime_hook
    sta ime_hook+1
    sta status_lead
    sta _gb_tail
    sta cursor_on
    sta title_left
    sta attr_dirty
    jmp yx_clear
.endproc
.segment "ASCIIFONT"
.include "ascii.inc"
.segment "CODE"
.import welcome_mark
.export _welcome_logo
.proc _welcome_logo
    jsr blank_screen
    lda #0
    sta PPUCTRL
    sta nmi_ready
    bit PPUSTATUS
    lda #2
    jsr welcome_mark
    lda #11
    sta row
    jmp show_screen
.endproc