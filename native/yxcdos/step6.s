; Step 6 probe: call kernel C entry points that take no arguments. If these
; work, crossing the boundary is fine and the failure is inside fs_find.
.setcpu "6502"

DOS_PUTC = $6404
FS_MOUNT = $86EC
FS_READ  = $8B4F
FS_FREE  = $8CD0
PTR1     = $96
SP       = $8E
PUSHAX   = $D1C4
INCSP2   = $CD52

.segment "CODE"
    .byte "YX65"
    jmp start

.segment "CODE"
start:
    cld
    lda #0
    sta SP
    lda #$80
    sta SP+1

    jsr FS_MOUNT
    sta mres
    lda #<msg_mount
    ldx #>msg_mount
    jsr print
    lda mres
    jsr hex_byte
    jsr crlf

    ; read cluster 2 (the first data cluster). fs_read(cluster, &next) takes a
    ; pointer as its second argument, so it must be pushed first.
    lda #0
    sta SP
    lda #$80
    sta SP+1
    lda #<next_cluster
    ldx #>next_cluster
    jsr PUSHAX
    lda #2
    ldx #0
    jsr FS_READ
    sta rres                 ; fs_read drops both arguments itself (incsp4)
    lda #<msg_read
    ldx #>msg_read
    jsr print
    lda rres
    jsr hex_byte
    jsr crlf

    ; and show what landed in the sector buffer
    lda #<msg_sec
    ldx #>msg_sec
    jsr print
    ldx #0
@show:
    lda $6800,x
    jsr hex_byte
    lda #' '
    jsr DOS_PUTC
    inx
    cpx #8
    bne @show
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

msg_mount: .byte "fs_mount = ", 0
msg_read:  .byte "fs_read(2) = ", 0
msg_sec:   .byte "sector: ", 0
mres:      .res 1
next_cluster: .res 2
rres:      .res 1
index:     .res 1
hexvalue:  .res 1
