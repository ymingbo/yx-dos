; ---------------------------------------------------------------------------
; 输入法状态条（参考行）实现
; 由 console.s 以 .include 引入；代码放 LOADER 段（KERNEL 窗口已满）。
;
; 导出接口（startup.s 的 API 向量）：
;   $6419  _status_clear   清空整条参考行，列号归零
;   $641c  _status_putc    在参考行当前列写一个字符(A)，列号 +1
;   $641f  status_selftest 自测：写 'Z' 到参考行
;
; 状态条占用最后一行(row = ROWS-1)。
; - ASCII：直接 write_character（不经 yx_putc，那条路会吞字符）
; - GB 双字节：先到的字节存 status_lead，第二个字节到达时拼成汉字，
;   用 write_hanzi 画到参考行（占两列），列号自动 +2
; 正文的 column/row/lead/character 在写入期间保存并恢复；X/Y 也一并保存。
; ---------------------------------------------------------------------------

.proc status_selftest
    lda #'Z'
    jmp _status_putc
.endproc

.proc _status_clear
    jsr reset_bar
    lda #0
    sta status_column
    sta status_lead
    lda #ROWS-1
    jmp clear_row
.endproc

.proc _status_putc
    ; 入口约定：A = 待写字符（ASCII 或 GB 双字节的一半）。返回时 A 保持。
    sta status_pending

    lda status_lead
    beq @no_lead
    ; 已有一个汉字首字节：本字节应作为尾字节
    lda status_pending
    cmp #$a1
    bcc @drop_lead
    cmp #$ff
    bcs @drop_lead
    jmp @hanzi
@drop_lead:
    lda #0
    sta status_lead
    jmp @ascii
@no_lead:
    lda status_pending
    cmp #$a1
    bcc @ascii
    cmp #$ff
    bcs @ascii
    sta status_lead           ; 记下首字节，等第二个字节
    lda status_pending
    rts

@hanzi:
    lda status_column
    cmp #COLS-1
    bcs @done                 ; 参考行放不下两列
    txa
    pha
    tya
    pha
    jsr status_save_body
    lda status_lead
    sta lead
    lda status_pending
    sta character
    lda status_column
    sta column
    lda #ROWS-1
    sta row
    ; 取字模进 bitmap：_fs_glyph 约定 X = lead, A = character
    ldx lead
    lda character
    jsr _fs_glyph
    bne @missing              ; 非 0 = 字库无此字
    lda #1
    sta status_active
    jsr write_hanzi           ; 内部会 inc column
    lda #0
    sta status_active
    lda column
    sta status_column
    lda #0
    sta status_lead
    jmp @restored
@missing:
    lda #0
    sta status_lead
    lda #'?'
    sta status_pending
    jmp @restored
@restored:
    jsr status_restore_body
    pla
    tay
    pla
    tax
@done:
    lda status_pending
    rts

@ascii:
    lda status_column
    cmp #COLS
    bcs @done                 ; 参考行已满：丢字符
    txa
    pha
    tya
    pha
    jsr status_save_body
    lda status_column
    sta column
    lda #ROWS-1
    sta row
    lda #0
    sta lead
    lda #1
    sta status_active
    lda status_pending
    sta character
    jsr write_character
    lda #0
    sta status_active
    lda status_column
    clc
    adc #1
    sta status_column
    jsr status_restore_body
    pla
    tay
    pla
    tax
    lda status_pending
    rts
.endproc

.proc status_save_body
    lda column
    sta status_saved_column
    lda row
    sta status_saved_row
    lda lead
    sta status_saved_lead
    lda character
    sta status_saved_char
    rts
.endproc

.proc status_restore_body
    lda status_saved_column
    sta column
    lda status_saved_row
    sta row
    lda status_saved_lead
    sta lead
    lda status_saved_char
    sta character
    rts
.endproc