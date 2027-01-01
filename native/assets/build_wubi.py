#!/usr/bin/env python3
"""Build the Wubi 86 single-character table used by the DOS module.

Source: https://github.com/rime/rime-wubi/blob/master/wubi86.dict.yaml
Only characters representable in GB2312 are kept. For a character with
multiple entries, the shortest upstream code is selected.
"""
import struct
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SOURCE = ROOT / 'wubi86.dict.yaml'
OUTPUT = ROOT / 'WUBI86.DAT'
URL = 'https://raw.githubusercontent.com/rime/rime-wubi/master/wubi86.dict.yaml'

if not SOURCE.exists():
    SOURCE.write_bytes(urllib.request.urlopen(URL, timeout=30).read())

characters = {}
for line in SOURCE.read_text().splitlines():
    if not line or line[0] in '#- ':
        continue
    fields = line.split()
    if len(fields) < 2 or len(fields[0]) != 1 or not fields[1].isalpha():
        continue
    try:
        gb = fields[0].encode('gb2312')
    except UnicodeEncodeError:
        continue
    if len(gb) != 2:
        continue
    old = characters.get(gb)
    if old is None or len(fields[1]) < len(old):
        characters[gb] = fields[1]

by_code = {}
for gb, code in characters.items():
    by_code.setdefault(code.upper(), []).append(gb)

result = bytearray(b'WUB1')
result += struct.pack('<H', len(by_code))
for code in sorted(by_code):
    key = code.encode('ascii')
    candidates = by_code[code]
    if len(key) > 255 or len(candidates) > 255:
        raise ValueError(code)
    result.append(len(key))
    result += key
    result.append(len(candidates))
    result += b''.join(candidates)

OUTPUT.write_bytes(result)
print(f'{OUTPUT}: {len(result)} bytes, {len(by_code)} codes, '
      f'{len(characters)} characters')
