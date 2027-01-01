; Step 3 probe: report the zero-page state a COM inherits, then try fs_find
; twice — once with the inherited software stack, once after resetting sp to the
; value the kernel itself uses. This pins down whether the fastcall handshake
; fails because of the stack pointer.
.setcpu "6502"

DOS_PUTC = $6404
FS_FIND  = $8987
PUSHAX   = $D1C4
INCSP2   = $CD52
PTR1     = $96
SP       = $8E

.segment "CODE"
    .byte "YX65"
    jmp start

.segment "CODE"
start:
    cld
    jsr report_sp

    ; --- attempt 1: whatever stack the shell left behind ---
    lda #<font_entry
    ldx #>font_entry
    jsr PUSHAX
    lda #<font_name
    ldx #>font_name
    jsr FS_FIND
    sta status1
    jsr INCSP2
    lda #<msg_a1
    ldx #>msg_a1
    jsr print
    lda status1
    jsr hex_byte
    jsr crlf

    ; --- attempt 2: reset the software stack the way the kernel does ---
    lda #0
    sta SP
    lda #$80
    sta SP+1
    lda #<font_entry
    ldx #>font_entry
    jsr PUSHAX
    lda #<font_name
    ldx #>font_name
    jsr FS_FIND
    sta status2
    jsr INCSP2
    lda #<msg_a2
    ldx #>msg_a2
    jsr print
    lda status2
    jsr hex_byte
    lda #<msg_first
    ldx #>msg_first
    jsr print
    lda font_entry+13
    jsr hex_byte
    lda font_entry+12
    jsr hex_byte
    jsr crlf

    ; --- attempt 3: an 11-byte name that definitely exists ---
    lda #0
    sta SP
    lda #$80
    sta SP+1
    lda #<font_entry
    ldx #>font_entry
    jsr PUSHAX
    lda #<readme_name
    ldx #>readme_name
    jsr FS_FIND
    sta status1
    jsr INCSP2
    lda #<msg_a3
    ldx #>msg_a3
    jsr print
    lda status1
    jsr hex_byte
    lda #<msg_first
    ldx #>msg_first
    jsr print
    lda font_entry+13
    jsr hex_byte
    lda font_entry+12
    jsr hex_byte
    jsr crlf
    rts

report_sp:
    lda #<msg_sp
    ldx #>msg_sp
    jsr print
    lda SP+1
    jsr hex_byte
    lda SP
    jsr hex_byte
    lda #<msg_ptr1
    ldx #>msg_ptr1
    jsr print
    lda PTR1+1
    jsr hex_byte
    lda PTR1
    jsr hex_byte
    lda #<msg_5500
    ldx #>msg_5500
    jsr print
    lda $5500
    jsr hex_byte
    lda #<msg_4800
    ldx #>msg_4800
    jsr print
    lda $4800
    jsr hex_byte
    jsr crlf
    rts

crlf:
    lda #13
    jsr DOS_PUTC
    lda #10
    jmp DOS_PUTC

print:
    sta PTR1
    stx PTR1+1
    ldy #0
@loop:
    lda (PTR1),y
    beq @done
    sty index
    jsr DOS_PUTC
    ldy index
    iny
    bne @loop
@done:
    rts

hex_byte:
    sta hexvalue
    lsr a
    lsr a
    lsr a
    lsr a
    jsr hex_digit
    lda hexvalue
    and #$0f
    jsr hex_digit
    rts
hex_digit:
    cmp #10
    bcc @num
    clc
    adc #$41-10
    jmp DOS_PUTC
@num:
    clc
    adc #$30
    jmp DOS_PUTC

msg_sp:     .byte "sp=", 0
msg_ptr1:   .byte "  ptr1=", 0
msg_5500:   .byte "  5500=", 0
msg_4800:   .byte " 4800=", 0
msg_a1:     .byte "find(inherited sp)=", 0
msg_a2:     .byte "find(sp=$8000)=", 0
msg_first:  .byte " first=", 0
msg_a3:     .byte "find(README)=", 0
font_name:  .byte "CCLIB16    "
            .byte 0
readme_name: .byte "README  TXT"
             .byte 0
demo_name:   .byte "DEMO    COM"
             .byte 0
font_entry: .res 32
status1:    .res 1
status2:    .res 1
index:      .res 1
hexvalue:   .res 1
