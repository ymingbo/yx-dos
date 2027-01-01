"""Pack the w355 floppy as a mapper 169 read-only C: drive."""
import argparse
import hashlib
from pathlib import Path
import struct
import subprocess

HERE = Path(__file__).resolve().parent
BANK = 32768
SECTOR = 512
PAYLOAD = BANK - SECTOR  # Leave the final sector for vectors.
BANKS = bytes([1, 2, 3, 4, 27, 17, 18, 19, 20, 21, 23, 24, 26])
FIRMWARE_RANGES = ((0x28000, 0x38000), (0x3D000, 0x40000), (0x40000, 0x5F600),
                   (0x60000, 0x78000), (0x85000, 0x88000), (0xB0000, 0xB8000))
HEADER = bytes.fromhex('4e45531a400091a00000000000000000')
BIOS_SHA = 'addf1382fec9c4b74155785fe9c5aae1f5d82d3eca2bee03e8aa68d3071088e0'


def patch(buf, offset, old, new):
    expected, update = bytes.fromhex(old), bytes.fromhex(new)
    if len(expected) != len(update) or buf[offset:offset + len(expected)] != expected:
        raise ValueError(f'Unexpected w355 layout at {offset:#x}')
    buf[offset:offset + len(expected)] = update


def make_rom(image, bios, code):
    if len(image) != 1474560 or any(image[len(BANKS) * PAYLOAD:]):
        raise ValueError('Invalid floppy geometry or insufficient cartridge banks')
    if len(code) != 401 or hashlib.sha256(bios).hexdigest() != BIOS_SHA:
        raise ValueError('Unexpected reset code or F-series firmware')
    disk = bytearray(image)
    loader = disk[33 * SECTOR:37 * SECTOR]
    # Redirect the read inside boot_read, keeping the w355 retry wrapper.
    patch(loader, 0x441, '201c61858c68', '20907b858c68')
    kernel = 37 * SECTOR
    # Only drive C: uses the ROM reader. Keep drive A: on the floppy driver.
    patch(disk, kernel + 0x427F, 'acfd6df01c8d005a8e015aa000b90058990068b90059990069c8d0f1a900aa1860',
          'acfd6df01c4c947b' + 'ea' * 25)
    patch(disk, kernel + 0x435A, 'ca9a4c0060', '4c00caeaea')
    rom = bytearray([255]) * (32 * BANK)
    for start, end in FIRMWARE_RANGES:
        if not set(range(start // BANK, (end - 1) // BANK + 1)).isdisjoint(BANKS):
            raise ValueError('Firmware overlaps a system disk bank')
        rom[start:end] = bios[start:end]
    for index, bank in enumerate(BANKS):
        offset = bank * BANK
        rom[offset:offset + PAYLOAD] = disk[index * PAYLOAD:(index + 1) * PAYLOAD]
        rom[offset + 0x7FF9:offset + BANK] = struct.pack('<BHHH', 0x40, 0x6DDA, 0xC000, 0xFFF9)
    rom[0x4000:0x4100] = code[:256]
    rom[0x4100:0x4900] = loader
    rom[0x4900:0x4991] = code[256:]
    rom[0x4991:0x4991 + len(BANKS)] = BANKS
    # Preserve the stack and the running $0300 stub when launching a native EXE.
    cleanup = bytes.fromhex('8a95009d00029d00049d00059d00069d0007e8d0eca9408df903ca9a4c0060')
    rom[0x4A00:0x4A00 + len(cleanup)] = cleanup
    rom[0x7FF9:0x8000] = bytes.fromhex('40f90300c0f9ff')
    return HEADER + rom


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    for name in ('img', 'bios', 'cc65', 'output'):
        cli.add_argument('--' + name, type=Path, required=True)
    args = cli.parse_args()
    work = args.output.parent / 'cartridge'
    work.mkdir(exist_ok=True, parents=True)
    tools = args.cc65 / 'bin'
    obj, code = work / 'reset.o', work / 'reset.bin'
    subprocess.run([tools / 'ca65', HERE / 'reset.s', '-o', obj], check=True)
    subprocess.run([tools / 'ld65', '-C', HERE / 'reset.cfg', obj, '-o', code], check=True)
    args.output.write_bytes(make_rom(args.img.read_bytes(), args.bios.read_bytes(), code.read_bytes()))


if __name__ == '__main__':
    main()
