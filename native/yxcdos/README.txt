YXCDOS.EXE
==========

YX-DOS starts in English mode. At the DOS prompt on the system disk, run
YXCDOS or YXCDOS.EXE. Wait for "Chinese display enabled." before swapping disks.
The font remains loaded until DOS restarts. Running the command again is safe.

DIR and TYPE can then display the 3,755 first-level GB2312 characters from
CCLIB16. Chinese glyphs use 16x16 cells and ASCII uses 8x16 cells.

The loader follows the FAT chain of CCLIB16 in the root directory. It copies
complete sectors covering the supported glyphs to character RAM windows 1-15.
The console reads each glyph back through $2007 and draws it in window 0.
