; IDX1 sector 0 contains the padded upper bound of each data sector.
; E4/E5 are scratch bytes in the DOS file API. No record crosses a sector.
IME_SECTOR = $6422
ptr = $e4
.segment "IMEVARS"
opened: .res 1
cached: .res 1
page: .res 1
.segment "CODE"
ensure_lookup:
    lda dirty
    bne :+
    rts
:
    lda #0
    sta dirty
    sta count
    sta pgbase
    lda qlen
    beq done
    lda opened
    bne find_page
    ldx #10
:   lda method
    beq @py
    lda wname,x
    bne @put
@py: lda fname,x
@put: sta NAMEBUF,x
    dex
    bpl :-
    lda #0
    jsr IME_SECTOR
    bne failed
    lda $f004
    cmp width
    bne failed
    inc opened
find_page:
    lda #6
    sta ptr
    lda #$f0
    sta ptr+1
    lda #1
    sta page
@next:
    ldy #0
@compare:
    cpy qlen
    beq fetch
    lda query,y
    cmp (ptr),y
    bcc fetch
    bne @higher
    iny
    bne @compare
@higher:
    lda page
    cmp $f005
    bcs done
    inc page
    clc
    lda ptr
    adc width
    sta ptr
    bcc @next
    inc ptr+1
    jmp @next
failed:
    lda #0
    sta opened
    sta cached
    inc dirty
done:
    rts
fetch:
    lda page
    cmp cached
    beq search
    jsr IME_SECTOR
    bne failed
    ldx #0
:   lda BUF,x
    sta sbuf,x
    lda BUF+256,x
    sta sbuf+256,x
    inx
    bne :-
    lda page
    sta cached
search:
    lda #<sbuf
    sta ptr
    lda #>sbuf
    sta ptr+1
@record:
    ldy #0
    lda (ptr),y
    beq done
    cmp width
    beq :+
    bcs done
:   tax
    cmp qlen
    bne @skip
    ldx #0
@key:
    iny
    lda (ptr),y
    cmp query,x
    bne @mismatch
    inx
    cpx qlen
    bne @key
    iny
    lda (ptr),y
    beq done
    bmi done
    sta count
    ; Save the first GB pair in the cached sector. Disk/font calls use ptr.
    iny
    tya
    clc
    adc ptr
    sta pos
    lda ptr+1
    adc #0
    sta pos+1
    rts
@mismatch:
    ldx qlen
@skip:
    inx
    txa
    tay
    lda (ptr),y
    beq done
    asl a
    bcs done
    sta ch
    iny
    tya
    clc
    adc ch
    bcs @end
    clc
    adc ptr
    sta ptr
    bcc :+
    inc ptr+1
:   lda ptr+1
    cmp #>(sbuf+512)
    bcc @record
    bne @end
    lda ptr
    cmp #<(sbuf+512)
    bcc @record
@end:
    rts