"""Pack the original sorted dictionaries without splitting a record across sectors."""
from bisect import bisect_left


def indexed(raw):
    py = raw[:4] == b'PYN3'
    assert py or raw[:4] == b'WUB1'
    width = 6 if py else 4
    rows, pages, bounds = [], [], []
    offset = 6
    for _ in range(int.from_bytes(raw[4:6], 'little')):
        size = raw[offset]
        assert 0 < size <= width
        key = raw[offset+1:offset+1+size]
        n = offset + 1 + size
        count = raw[n]
        assert 0 < count < 128
        data = raw[n+1:n+1+2*count]
        assert len(data) == 2*count
        offset = n+1+2*count
        rows.append((key, data))
    assert offset == len(raw) and rows == sorted(rows)
    for key, data in rows:
        record = bytes([len(key)]) + key + bytes([len(data)//2]) + data
        assert len(record) <= 255, key  # 6502 Y offset and record skip
        if not pages or len(pages[-1])+len(record) > 511:
            pages.append(bytearray())
            bounds.append(None)
        pages[-1].extend(record)
        bounds[-1] = key
    assert len(pages) <= 120 and 6+width*len(bounds) <= 512
    index = b'IDX1' + bytes([width, len(bounds)]) + b''.join(k.ljust(width,b'\0') for k in bounds)
    out = index.ljust(512,b'\0') + b''.join(p.ljust(512,b'\0') for p in pages)
    decoded = {}
    for i in range(len(pages)):
        page = out[(i+1)*512:(i+2)*512]
        j = 0
        while page[j]:
            n = page[j]
            k = page[j+1:j+1+n]
            assert bisect_left(bounds, k) == i
            j += n+1
            size = page[j]*2
            decoded[k] = page[j+1:j+1+size]
            j += 1+size
    assert len(decoded) == len(rows) and decoded == dict(rows)
    print(raw[:4], len(rows), 'keys verified,', len(pages), 'data sectors')
    return out