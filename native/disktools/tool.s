.include "yx16.inc"
; The loader clears the entire unused page tail. Driver BSS occupies
; $9100..$91ff. No kernel buffers, bank registers or zero page are borrowed.
boot = $9400
root = $9600
chunk = $9800
.macro say msg
    lda #<msg
    ldx #>msg
    jsr print
.endmacro
.macro ask msg, letter
    jsr yx_motor_off
    say msg
    call KEY
    lda TAIL
    bne :+
    lda IO
    and #$df
    cmp #letter
    beq :++
:   jmp cancel
:
.endmacro
.segment "CODE"
.byte "YX16"
    tsx
    stx saved_sp
    call CURSOR
    lda $6dfc
    beq :+
    lda $6dfb
    cmp #$a5
    beq :+
    jmp invalid
:   ldx #0
    lda ARGS
    bne :+
    jmp start
:
    cmp #'/'
    beq options
    jsr drive
    jsr spaces
.ifdef DISKCOPY
    lda ARGS,x
    beq start
    cmp #'/'
    beq options
    jsr drive
    jsr spaces
.endif
options:
    lda ARGS,x
    bne :+
    jmp start
:   cmp #'/'
    bne usage
    inx
    lda ARGS,x
    and #$df
.ifdef FORMAT
    cmp #'S'
    bne :+
    lda $6dfc
    beq usage
    lda #1
    sta system_disk
    bne option_next
:   cmp #'L'
    bne :+
    lda #1
    sta low_density
option_next:
    inx
    jsr spaces
    jmp options
:
.endif
    cmp #'V'
    bne usage
    inx
.ifdef FORMAT
    lda ARGS,x
    cmp #':'
    bne usage
    inx
    ldy #0
:   lda ARGS,x
    beq label_end
    cpy #11
    bcs usage
    cmp #'!'
    bcc usage
    cmp #$7f
    bcs usage
    cmp #'a'
    bcc :+
    cmp #'z'+1
    bcs :+
    and #$df
:   sta label,y
    inx
    iny
    jmp :--
label_end:
    sty label_len
.endif
    lda ARGS,x
    beq start
usage:
    say syntax
    jmp done
spaces:
    lda ARGS,x
    cmp #' '
    bne :+
    inx
    bne spaces
:   rts
drive:
    lda ARGS,x
    and #$df
    cmp #'A'
    bne invalid
    inx
    lda ARGS,x
    cmp #':'
    bne invalid
    inx
    rts
invalid:
    say illegal
    jmp done
start:
    lda #0
    sta lba+1
.ifdef FORMAT
    lda system_disk
    beq :+
    lda low_density
    ora label_len
    beq :+
    jmp usage
:   lda low_density
    beq :+
    lda #9
    jsr _geometry
    lda #9
    sta header+24
    lda #<1440
    sta header+19
    lda #>1440
    sta header+20
    lda #$f9
    sta header+21
    lda #<1439
    sta final_sector
    lda #>1439
    sta final_sector+1
:
.endif
.ifdef DISKCOPY
    ask src,'S'
    jsr read0
    lda IO+11
    bne wrong_source
    lda IO+12
    cmp #2
    bne wrong_source
    lda IO+19
    cmp #<2880
    bne wrong_source
    lda IO+20
    cmp #>2880
    bne wrong_source
    ldx #>boot
    jsr save
    lda #7
    jsr small_read
    ldx #>root
    jsr save
    jmp load_chunk
wrong_source:
    jmp wrong
next_chunk:
    ask src,'S'
    jsr read0
    ldx #>boot
    jsr identify
    lda #7
    jsr small_read
    ldx #>root
    jsr identify
load_chunk:
    lda #>chunk
    sta page
    lda base
    sta lba
    lda base+1
    sta lba+1
load_one:
    jsr read_lba
    ldx page
    jsr save
    jsr advance
    bne load_one
    lda base
    ora base+1
    beq initial
    ask dst,'D'
    jsr read0
    ; The destination keeps an invalid boot sector until the last batch.
    ; Compare the complete marker, including expected next LBA.
    ldx #$92
    jsr identify
    jmp store_chunk
initial:
.endif
.ifdef DISKCOPY
    ask insert,'D'
.else
    jsr yx_motor_off
    say insert
    call KEY
    lda IO
    cmp #13
    beq :+
    jmp cancel
:
.endif
    jsr check_blank
    ask warning,'Y'
    ; No writes until a second inspection after confirmation.
    jsr check_blank
.ifdef DISKCOPY
store_chunk:
    lda #>chunk
    sta page
    lda base
    sta lba
    lda base+1
    sta lba+1
store_one:
    lda lba
    ora lba+1
    beq skip_boot
    ldx page
    jsr write_page
skip_boot:
    jsr advance
    bne store_one
    lda lba
    sta base
    lda lba+1
    sta base+1
    lda #0
    sta lba
    sta lba+1
    lda base
    cmp #<2880
    bne mark
    lda base+1
    cmp #>2880
    bne mark
    ldx #>boot
    jsr write_page
    say copied
    jmp done
mark:
    ldx #7
:   lda signature,x
    sta $9200,x
    dex
    bpl :-
    lda base
    sta $9208
    lda base+1
    sta $9209
    ldx #$92
    jsr write_page
    jmp next_chunk
advance:
    inc lba
    bne :+
    inc lba+1
:   inc page
    inc page
    lda page
    cmp #$c0
    rts
signature: .byte "YXCOPY36"
src: .byte 73,110,115,101,114,116,32,115,111,117,114,99,101,32,100,105,115,107,32,105,110,32,65,58,10,83,61,82,101,97,100,32,32,69,115,99,61,67,97,110,99,101,108,10,0,212,218,199,253,182,175,198,247,65,214,208,178,229,200,235,212,180,197,204,10,83,32,182,193,200,161,32,32,69,115,99,32,200,161,207,251,10,0
dst: .byte 73,110,115,101,114,116,32,116,97,114,103,101,116,32,100,105,115,107,32,105,110,32,65,58,10,68,61,87,114,105,116,101,32,32,69,115,99,61,67,97,110,99,101,108,10,0,212,218,199,253,182,175,198,247,65,214,208,178,229,200,235,196,191,177,234,197,204,10,68,32,208,180,200,235,32,32,69,115,99,32,200,161,207,251,10,0
copied: .byte 67,111,112,121,32,99,111,109,112,108,101,116,101,100,46,10,0,180,197,197,204,184,180,214,198,210,209,205,234,179,201,10,0
syntax: .byte 68,73,83,75,67,79,80,89,32,91,65,58,32,91,65,58,93,93,32,91,47,86,93,10,0,68,73,83,75,67,79,80,89,32,91,65,58,32,91,65,58,93,93,32,91,47,86,93,10,0
base: .word 0
page: .byte 0
.else
    ; Quick FAT12 format. Keep data sectors intact. Publish BPB last.
    lda system_disk
    beq quick
    ; Install the contiguous system distribution, boot sector last.
    lda #<$03ff
    sta lba
    lda #>$03ff
    sta lba+1
install:
    lda lba
    sta $5a00
    lda lba+1
    sta $5a01
    ldy #0
:   lda $5800,y
    sta chunk,y
    lda $5900,y
    sta chunk+256,y
    iny
    bne :-
    ldx #>chunk
    jsr write_page
    lda lba
    ora lba+1
    beq installed
    lda lba
    bne :+
    dec lba+1
:   dec lba
    jmp install
installed:
    say transfer_ok
    jmp repeat
quick:
    lda #19
    sta lba
format_one:
    jsr metadata
    ldx #>chunk
    jsr write_page
    dec lba
    bpl format_one
    lda low_density
    beq :+
    say formatted_low
    jmp repeat
:   say formatted
repeat:
    say another
    call KEY
    lda IO
    and #$df
    cmp #'Y'
    bne :+
    jmp start
:   jmp done
syntax: .byte 70,79,82,77,65,84,32,65,58,32,91,47,76,93,32,91,47,86,58,108,97,98,101,108,93,10,47,83,32,32,89,88,45,68,79,83,32,102,114,111,109,32,99,97,114,116,114,105,100,103,101,10,47,76,32,32,55,50,48,75,32,100,105,115,107,10,47,86,32,32,83,101,116,32,118,111,108,117,109,101,32,108,97,98,101,108,10,0,70,79,82,77,65,84,32,65,58,32,91,47,76,93,32,91,47,86,58,190,237,177,234,93,10,47,83,32,32,180,211,191,168,180,248,201,250,179,201,212,163,208,203,207,181,205,179,197,204,10,47,76,32,32,184,241,202,189,187,175,55,50,48,75,181,205,195,220,200,237,197,204,10,47,86,32,32,208,180,200,235,180,197,197,204,190,237,177,234,10,0
formatted: .byte 70,111,114,109,97,116,32,99,111,109,112,108,101,116,101,100,46,10,49,52,55,52,53,54,48,32,98,121,116,101,115,32,100,105,115,107,32,115,112,97,99,101,10,32,32,49,48,50,52,48,32,98,121,116,101,115,32,115,121,115,116,101,109,32,117,115,101,100,10,49,52,54,52,51,50,48,32,98,121,116,101,115,32,97,118,97,105,108,97,98,108,101,10,32,32,32,50,48,52,56,32,98,121,116,101,115,32,101,97,99,104,32,99,108,117,115,116,101,114,10,32,32,32,32,55,49,53,32,116,111,116,97,108,32,99,108,117,115,116,101,114,115,10,0,184,241,202,189,187,175,210,209,205,234,179,201,10,49,52,55,52,53,54,48,32,215,214,189,218,181,196,180,197,197,204,191,213,188,228,10,32,32,49,48,50,52,48,32,215,214,189,218,177,187,207,181,205,179,202,185,211,195,10,49,52,54,52,51,50,48,32,215,214,189,218,202,163,211,224,191,213,188,228,10,32,32,32,50,48,52,56,32,215,214,189,218,163,175,195,191,180,216,10,32,32,32,32,55,49,53,32,184,246,180,216,10,0
.endif

; Accept uniform 00 / F6 metadata or the exact empty FORMAT layout.
; Test the last LBA as well, before touching any sector.
check_blank:
    lda final_sector
    ldx final_sector+1
    jsr yx_read_sector
    bcs io_error
    jsr read0
    lda IO
    sta fill
    beq uniform
    cmp #$f6
    beq uniform
    cmp #$eb
    bne wrong
    lda #0
    sta lba
    sta lba+1
empty_loop:
    jsr metadata
    jsr read_lba
    ldx #>scratch
    jsr identify
    inc lba
    lda lba
    cmp #20
    bne empty_loop
    rts
uniform:
    lda #0
    sta lba
    sta lba+1
blank_loop:
    jsr read_lba
    ldx #0
    lda fill
:   cmp IO,x
    bne wrong
    cmp IO+256,x
    bne wrong
    inx
    bne :-
    inc lba
    lda lba
    cmp #20
    bne blank_loop
    rts
wrong:
    say rejected
    lda #5
    jmp tool_finish
io_error:
    say failed
    lda #1
    jmp tool_finish
cancel:
    say stopped
done:
    lda #0
tool_finish:
    sta tool_result
    jsr yx_motor_off
    ldx saved_sp
    txs
    lda tool_result
    rts

.ifdef DISKCOPY
scratch = $9200
.else
scratch = chunk
.endif
metadata:
    ldx #0
    lda #0
:   sta scratch,x
    sta scratch+256,x
    inx
    bne :-
    lda lba
    beq make_boot
    cmp #1
    beq fat
    cmp #4
    beq fat
.ifdef FORMAT
    cmp #7
    bne ready
    lda label_len
    beq ready
    ldx #10
:   lda label,x
    sta scratch,x
    dex
    bpl :-
    lda #8
    sta scratch+11
.endif
    rts
fat:
    lda header+21
    sta scratch
    lda #$ff
    sta scratch+1
    sta scratch+2
ready:
    rts
make_boot:
    ldx #65
:   lda header,x
    sta scratch,x
    dex
    bpl :-
    lda #$55
    sta scratch+510
    lda #$aa
    sta scratch+511
    rts
header:
    .byte $eb,$3c,$90,"YXFORMAT"
    .word 512
    .byte 4
    .word 1
    .byte 2
    .word 208,2880
    .byte $f0
    .word 3,18,2
    .dword 0,0
    .byte 0,0,$29
    .dword $59583336
    .byte "NO NAME    FAT12   ",$fa,$f4,$eb,$fd
read0:
    lda #0
small_read:
    ldx #0
    jsr yx_read_sector
    bcc :+
    jmp io_error
:   rts
read_lba:
    lda lba
    ldx lba+1
    jsr yx_read_sector
    bcc :+
    jmp io_error
:   rts
; All pages are aligned. Self-modifying absolute addressing keeps the
; kernel zero page untouched and allows direct PIO read-back checks.
save:
    stx store1+2
    inx
    stx store2+2
    ldy #0
:   lda IO,y
store1: sta $ff00,y
    lda IO+256,y
store2: sta $ff00,y
    iny
    bne :-
    rts
write_page:
    stx expected
    stx get1+2
    inx
    stx get2+2
    ldy #0
get1: lda $ff00,y
    sta IO,y
get2: lda $ff00,y
    sta IO+256,y
    iny
    bne get1
    lda lba
    ldx lba+1
    jsr yx_write_sector
    bcc :+
    jmp io_error
:   jsr read_lba
    ldx expected
    jsr compare
    beq match
    jmp io_error
identify:
    jsr compare
    beq match
    jmp wrong
compare:
    stx cmp1+2
    inx
    stx cmp2+2
    ldy #0
:   lda IO,y
cmp1: cmp $ff00,y
    bne match
    lda IO+256,y
cmp2: cmp $ff00,y
    bne match
    iny
    bne :-
match: rts
print:
    sta text+1
    stx text+2
    lda HEIGHT
    cmp #14
    bne text
:   jsr grab
    bne :-
text: lda $ffff
    beq match
    sta IO
    call PUT
    inc text+1
    bne text
    inc text+2
    jmp text
grab:
    lda text+1
    sta read_s+1
    lda text+2
    sta read_s+2
    inc text+1
    bne :+
    inc text+2
:   
read_s: lda $ffff
    rts
illegal: .byte 73,110,118,97,108,105,100,32,100,114,105,118,101,32,115,112,101,99,105,102,105,99,97,116,105,111,110,10,0,183,199,183,168,199,253,182,175,198,247,186,197,10,0
.ifdef FORMAT
label: .byte "           "
label_len: .byte 0
system_disk: .byte 0
low_density: .byte 0
transfer_ok: .byte 70,111,114,109,97,116,32,99,111,109,112,108,101,116,101,100,46,10,89,88,45,68,79,83,32,115,121,115,116,101,109,32,116,114,97,110,115,102,101,114,114,101,100,10,0,184,241,202,189,187,175,210,209,205,234,179,201,10,212,163,208,203,68,79,83,207,181,205,179,197,204,210,209,190,173,201,250,179,201,10,0
formatted_low: .byte 70,111,114,109,97,116,32,99,111,109,112,108,101,116,101,100,46,10,55,51,55,50,56,48,32,98,121,116,101,115,32,100,105,115,107,32,115,112,97,99,101,10,32,49,48,50,52,48,32,98,121,116,101,115,32,115,121,115,116,101,109,32,117,115,101,100,10,55,50,55,48,52,48,32,98,121,116,101,115,32,97,118,97,105,108,97,98,108,101,10,32,32,50,48,52,56,32,98,121,116,101,115,32,101,97,99,104,32,99,108,117,115,116,101,114,10,32,32,32,51,53,53,32,116,111,116,97,108,32,99,108,117,115,116,101,114,115,10,0,184,241,202,189,187,175,210,209,205,234,179,201,10,55,51,55,50,56,48,32,215,214,189,218,181,196,180,197,197,204,191,213,188,228,10,32,49,48,50,52,48,32,215,214,189,218,177,187,207,181,205,179,202,185,211,195,10,55,50,55,48,52,48,32,215,214,189,218,202,163,211,224,191,213,188,228,10,32,32,50,48,52,56,32,215,214,189,218,163,175,195,191,180,216,10,32,32,32,51,53,53,32,184,246,180,216,10,0
another: .byte 70,111,114,109,97,116,32,97,110,111,116,104,101,114,32,40,89,47,78,41,63,10,0,184,241,202,189,187,175,193,237,210,187,213,197,200,237,197,204,32,40,89,47,78,41,63,10,0
.endif
.ifdef FORMAT
insert: .byte 73,110,115,101,114,116,32,110,101,119,32,100,105,115,107,32,102,111,114,32,100,114,105,118,101,32,65,58,10,97,110,100,32,112,114,101,115,115,32,69,78,84,69,82,32,119,104,101,110,32,114,101,97,100,121,46,46,46,10,0,212,218,199,253,182,175,198,247,65,214,208,178,229,200,235,208,194,200,237,197,204,10,200,187,186,243,176,180,187,216,179,181,188,252,46,46,46,10,0
.else
insert: .byte 73,110,115,101,114,116,32,110,101,119,32,116,97,114,103,101,116,32,100,105,115,107,32,105,110,32,65,58,10,68,61,67,104,101,99,107,32,32,69,115,99,61,67,97,110,99,101,108,10,0,212,218,199,253,182,175,198,247,65,214,208,178,229,200,235,208,194,196,191,177,234,197,204,10,68,32,188,236,178,233,32,32,69,115,99,32,200,161,207,251,10,0
.endif
warning: .byte 69,114,97,115,101,32,116,97,114,103,101,116,32,100,105,115,107,32,65,58,32,40,89,47,78,41,63,10,0,199,229,179,253,65,197,204,202,253,190,221,32,40,89,47,78,41,63,10,0
rejected: .byte 87,114,111,110,103,32,100,105,115,107,32,111,114,32,116,97,114,103,101,116,32,110,111,116,32,101,109,112,116,121,10,0,180,197,197,204,178,187,183,251,187,242,196,191,177,234,197,204,183,199,191,213,10,0
failed: .byte 68,105,115,107,32,73,47,79,32,111,114,32,118,101,114,105,102,121,32,101,114,114,111,114,10,0,180,197,197,204,182,193,208,180,187,242,208,163,209,233,180,237,206,243,10,0
stopped: .byte 67,97,110,99,101,108,108,101,100,10,0,178,217,215,247,210,209,200,161,207,251,10,0
final_sector: .word 2879
tool_result: .byte 0
saved_sp: .byte 0
expected: .byte 0
fill: .byte 0
lba: .word 0
YX_FLOPPY_BUFFER = IO
.include "floppy/yx_floppy.s"
.include "geometry.inc"
