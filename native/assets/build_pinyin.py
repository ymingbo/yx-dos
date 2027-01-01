#!/usr/bin/env python3
"""Build variable-length PYN3 records in the ranked GB2312 order."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def with_prefixes(table):
    # Exact readings always win. Interleave the best matches across completions.
    out = dict(table)
    first = '的一是不了在有人我他这为之来和你上个中到大国以时要就出会可对生能好下说而地子们也年得后那行重长日用去学发新过她水天请爱从最前把分家小多开作想看没成起还问进文心都同现如当于自两只做把本见点知手样民力经公高明此气法机主实与正道理美意很比里真什'
    priority = {ch.encode('gb2312').hex():i for i,ch in enumerate(first)}
    for prefix in sorted({s[:n] for s in table for n in range(1,len(s))} - table.keys()):
        choices = {}
        for key,values in table.items():
            if key.startswith(prefix):
                for i,code in enumerate(values):
                    choices[code] = min(i,choices.get(code,i))
        out[prefix] = sorted(choices, key=lambda c:(priority.get(c,999),choices[c],c))[:5]
    return out


def pinyin_data():
    table = json.loads((ROOT / 'pinyin-ranked.json').read_text(encoding='utf-8'))
    table = with_prefixes(table)
    out = bytearray(b'PYN3' + len(table).to_bytes(2, 'little'))
    for syllable, values in sorted(table.items()):
        key = syllable.encode('ascii')
        codes = [bytes.fromhex(v) for v in values]
        if not (key.isalpha() and key.islower() and len(key) <= 6 and
                0 < len(codes) <= 127 and len(set(codes)) == len(codes)):
            raise ValueError(syllable)
        for code in codes:
            if len(code) != 2 or not 0xb0 <= code[0] <= 0xf7 or len(code.decode('gb2312')) != 1:
                raise ValueError((syllable, code))
        out.extend(bytes([len(key)]) + key + bytes([len(codes)]) + b''.join(codes))
    return bytes(out)


if __name__ == '__main__':
    target = ROOT.parent / 'build' / 'PINYIN.DAT'
    target.parent.mkdir(exist_ok=True)
    target.write_bytes(pinyin_data())
    print(target)