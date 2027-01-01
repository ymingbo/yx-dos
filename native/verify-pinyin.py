"""Check the actual FAT12 image, every IDX1 key, candidate and glyph."""
import json
import struct
import sys
from pathlib import Path

image = Path(sys.argv[1]).read_bytes()

def extract(name):
    entry = next(image[i:i+32] for i in range(19*512, 33*512, 32) if image[i:i+11] == name)
    cluster, size = struct.unpack_from('<HI', entry, 26)
    seen = set()
    result = bytearray()
    while len(result) < size:
        assert 2 <= cluster < 2849 and cluster not in seen
        seen.add(cluster)
        start = (31+cluster)*512
        result.extend(image[start:start+512])
        word = struct.unpack_from('<H', image, 512+cluster+cluster//2)[0]
        cluster = word >> 4 if cluster & 1 else word & 4095
    assert cluster >= 0xff8
    return result[:size]

src = json.loads(Path(__file__).with_name('assets').joinpath('pinyin-map.json').read_text())
original = src
src = json.loads(Path(__file__).with_name('assets').joinpath('pinyin-ranked.json').read_text())
assert all(set(v) <= set(src[k]) for k,v in original.items())
assert set(sum(src.values(), [])) == set(sum(original.values(), []))
font = extract(b'CCLIB16    ')
raw = extract(b'PINYIN  DAT')
assert raw[:5] == b'IDX1\x06' and len(raw) == (raw[5]+1)*512
rows = {}
for i in range(raw[5]):
    sector = raw[(1+i)*512:(2+i)*512]
    j = 0
    while sector[j]:
        width = sector[j]
        key = sector[j+1:j+1+width].decode()
        j += width+1
        n = sector[j]
        assert 0 < n < 128 and j+1+n*2 <= 511 and key not in rows
        rows[key] = [sector[x:x+2].hex() for x in range(j+1,j+1+2*n,2)]
        j += 1+2*n
    assert raw[6+i*6:12+i*6].rstrip(b'\0').decode() == key
prefixes = {s[:n] for s in src for n in range(1,len(s))} - src.keys()
assert list(rows) == sorted(src.keys() | prefixes)
for k in prefixes:
    available = {code for s in src if s.startswith(k) for code in src[s]}
    assert len(rows[k]) == min(5,len(available)) and set(rows[k]) <= available
print(len(prefixes),'prefixes checked')
for key, codes in rows.items():
    assert (key in prefixes or codes == src[key]) and len(codes)==len(set(codes)), key
    for code in codes:
        high,low = bytes.fromhex(code)
        base = 32*(974+(high-0xb0)*94+low-0xa1)
        assert any(font[base:base+32]), (key,code)
print(len(src),'syllables',sum(map(len,src.values())),'candidates',sum((len(v)+4)//5 for v in src.values()),'pages',raw[5],'data sectors')