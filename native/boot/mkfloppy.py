#!/usr/bin/env python3
"""Create a 1.44 MB FAT12 floppy containing one native YuXing EXE."""
import argparse
import re
import struct
from pathlib import Path

SECTOR = 512
FAT_SECTORS = 9
ROOT_SECTORS = 14
ROOT = (1 + 2 * FAT_SECTORS) * SECTOR
DATA = ROOT + ROOT_SECTORS * SECTOR
TOTAL_SECTORS = 2880


def make_image(payload: bytes, name: str) -> bytearray:
    if not re.fullmatch(r"[A-Z0-9_]{1,8}", name):
        raise ValueError("EXE basename must be 1–8 uppercase ASCII letters, digits or underscores")
    if not 1 <= len(payload) <= TOTAL_SECTORS * SECTOR - DATA:
        raise ValueError("payload does not fit a 1.44 MB FAT12 floppy")

    image = bytearray(TOTAL_SECTORS * SECTOR)
    image[:11] = b"\xeb\x3c\x90MSDOS5.0"
    struct.pack_into("<HBHBHHBHHHII", image, 11,
                     SECTOR, 1, 1, 2, 224, TOTAL_SECTORS, 0xf0, FAT_SECTORS, 18, 2, 0, 0)
    struct.pack_into("<BBBI11s8s", image, 36, 0, 0, 0x29, 0x59585052,
                     b"NO NAME    ", b"FAT12   ")
    image[62:66] = bytes.fromhex("fa f4 eb fd")  # Halt if a PC tries to execute the sector.
    image[510:512] = b"\x55\xaa"

    fat = bytearray(FAT_SECTORS * SECTOR)
    fat[:3] = b"\xf0\xff\xff"
    clusters = (len(payload) + SECTOR - 1) // SECTOR
    for cluster in range(2, 2 + clusters):
        next_cluster = 0xfff if cluster == 1 + clusters else cluster + 1
        offset = cluster + cluster // 2
        old_word = struct.unpack_from("<H", fat, offset)[0]
        word = ((old_word & 0x000f) | next_cluster << 4) if cluster & 1 else (
            (old_word & 0xf000) | next_cluster)
        struct.pack_into("<H", fat, offset, word)
    image[SECTOR:ROOT] = fat * 2

    entry = name.encode("ascii").ljust(8) + b"EXE"
    struct.pack_into("<11sB14xHI", image, ROOT, entry, 0x20, 2, len(payload))
    image[DATA:DATA + len(payload)] = payload
    return image


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("payload", type=Path)
    parser.add_argument("image", type=Path)
    parser.add_argument("--name", default="PROBE", help="8.3 name stem (default PROBE)")
    args = parser.parse_args()
    args.image.write_bytes(make_image(args.payload.read_bytes(), args.name))


if __name__ == "__main__":
    main()
