#ifndef BBGCDOS_RESIDENT_H
#define BBGCDOS_RESIDENT_H

/* One resident composition context, foreground calls only. */
#define BBG_QW_GB 0
#define BBG_SYMBOL 8
#define BBG_ASCII 9
void bbg_init(void);
/* Low byte = ASCII, high byte = BBG scan code (optional for printable keys).
 * Returns 0 for consumed keys, a GB pair or the unchanged BIOS key word.
 * bbg_is_gb distinguishes GB output from a BIOS scan/ASCII pair. */
unsigned __fastcall__ bbg_key(unsigned key);
unsigned __fastcall__ bbg_candidate(unsigned char slot); /* 1..5 */
extern const unsigned char bbg_mode, bbg_full, bbg_count, bbg_error, bbg_is_gb;
extern const unsigned char bbg_buffer[4]; /* first bbg_count bytes valid */
#endif
