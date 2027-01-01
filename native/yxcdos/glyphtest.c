/* Probe: ask the kernel for a glyph in C so cc65 generates the call itself.
   Hand-written assembly kept landing on the wrong stack frame. */
#include "fs.h"

#define BIOS_PUTC ((void (__fastcall__ *)(unsigned char))0x6404)

static unsigned char test_bitmap[32];
static unsigned char i;

static void out(unsigned char ch)
{
    BIOS_PUTC(ch);
}

static void hex(unsigned char value)
{
    unsigned char digit = value >> 4;
    out(digit < 10 ? '0' + digit : 'A' + digit - 10);
    digit = value & 0x0f;
    out(digit < 10 ? '0' + digit : 'A' + digit - 10);
}

int main(void)
{
    unsigned char status;
    status = fs_glyph(0xd6d0, test_bitmap);
    out('S'); out('=');
    hex(status);
    out(' ');
    for (i = 0; i < 32; ++i) {
        hex(test_bitmap[i]);
        out(' ');
    }
    out(13);
    out(10);

    return 0;
}
