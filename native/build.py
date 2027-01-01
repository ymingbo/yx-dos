#!/usr/bin/env python3
import argparse
import re
import json
from datetime import datetime, timedelta, timezone
import os
from ime_index import indexed
from assets.build_pinyin import pinyin_data
import hashlib
import math
from pathlib import Path
import struct
import subprocess

from boot.mkfloppy import DATA, ROOT, SECTOR, make_image


ROOT_DIR = Path(__file__).resolve().parent
BUILD = ROOT_DIR / 'build'


def add_file(image, index, cluster, name, data, attributes):
    count = math.ceil(len(data) / SECTOR)
    chain=list(range(cluster,cluster+count))
    if name==b'CCLIB16    ':
        # Keep the logical GB2312 file byte-identical. Place frequently used
        # pages on adjacent physical tracks and let FAT describe their order.
        text=(ROOT_DIR/'fs.c').read_text()
        mask=bytes(map(int,re.search(r'initial\[61\]=\{([0-9,]+)\}',text)[1].split(',')))
        assert len(mask)==61 and count==484
        order=sorted(range(count),key=lambda i: not (i<4 or mask[i>>3]&(1<<(i&7))))
        for pos,i in enumerate(order):chain[i]=cluster+pos
        size=len(data)
        data=b''.join(data[i*512:i*512+512].ljust(512,b'\0')for i in order)
        assert order[-1]==count-1
        data=data[:size]
    offset = DATA + (cluster - 2) * SECTOR
    image[offset:offset + len(data)] = data
    struct.pack_into('<11sB14xHI', image, ROOT + index * 32,
                     name, attributes, cluster, len(data))
    for pos,current in enumerate(chain):
        following = 0xfff if pos+1==count else chain[pos+1]
        for fat in (1, 10):
            location = fat * SECTOR + current + current // 2
            prior = struct.unpack_from('<H', image, location)[0]
            value = ((prior & 0xf) | (following << 4)) if current % 2 else (
                (prior & 0xf000) | following)
            struct.pack_into('<H', image, location, value)
    return cluster + count


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--cc65', type=Path, default=ROOT_DIR.parent / 'tools/usr')
    parser.add_argument('--output', type=Path, default=ROOT_DIR / 'YX-DOS-1.0.img')
    args = parser.parse_args()
    cc = args.cc65.resolve()
    share = cc / 'share/cc65'
    BUILD.mkdir(exist_ok=True)
    # $A0..$BF never occur in the calligraphy. Encode white runs per strip.
    art = bytes(int(x,16) for x in re.findall(r'\$([0-9A-Fa-f]{2})', (ROOT_DIR/'console/yuxing-mark.inc').read_text()))
    assert len(art)==688 and not any(0xa0<=v<0xc0 for v in art[256:])
    packed = bytearray(art[:256])
    for i in range(256,688,72):
        for strip in (art[i:i+40],art[i+40:i+72]):
            packed.extend(re.sub(b'\xff{1,31}',lambda run:bytes([160+len(run[0])]),strip))
    (BUILD/'mark.bin').write_bytes(packed)
    # GB2312 glyphs use one column per byte. Start at BBG's TitleBeginLine.
    lines = ('『裕兴』中文DOS操作系统v1.0', '作者：恐龙蛋    2026.12')
    title = bytearray(b'\n')
    for text in lines:
        data = text.encode('gb2312')
        assert len(data) <= 32
        title.extend(b' ' * ((32-len(data))//2) + data + b'\n')
    title.extend(b'\n\0')
    assert len(title) < 256
    (BUILD / 'title.bin').write_bytes(title)

    # Keep Chinese prompts in the spare 768 bytes behind the 8x8 font.
    prompts = json.loads((ROOT_DIR/'assets/messages.json').read_text(encoding='utf8'))
    header = ['extern const char *const zh_messages[];', 'extern unsigned char chinese_active;']
    header += [f'#define MSG_{key} {i}' for i,key in enumerate(prompts)]
    (BUILD/'msgids.h').write_text('\n'.join(header)+'\n')
    header += ['extern const char en_help[];', 'static const char *const en_messages[] = {']
    header += [('en_help' if k=='HELP' else json.dumps(en))+',' for k,(en,zh) in prompts.items()]
    header += ['};']
    (BUILD/'messages.h').write_text('\n'.join(header)+'\n')
    asm = ['.segment "ASCIIFONT"', '.export _zh_messages', '_zh_messages:']
    asm += [f'    .addr zh_{k}' for k in prompts]
    for k,(en,zh) in prompts.items():
        asm.append(f'zh_{k}: .byte '+','.join(map(str,zh.encode('gb2312')+bytes(1))))
    asm += ['.segment "CODE"','.export _en_help','_en_help: .byte '+','.join(map(str,prompts['HELP'][0].encode('ascii')+bytes(1)))]
    (BUILD/'messages.s').write_text('\n'.join(asm)+'\n')

    def run(tool, *arguments):
        subprocess.run([cc / 'bin' / tool, *arguments], cwd=ROOT_DIR, check=True)

    now = datetime.fromtimestamp(int(os.environ.get('SOURCE_DATE_EPOCH', datetime.now().timestamp())),timezone(timedelta(hours=8)))
    (BUILD/'epoch.h').write_text('#define BOOT_YEAR %d\n#define BOOT_MONTH %d\n#define BOOT_DAY %d\n'%(now.year-1980,now.month,now.day))
    topics=json.loads((ROOT_DIR/'assets/topics.json').read_text())
    keys=list(topics)
    aliases={'CHDIR':'CD','MKDIR':'MD','RMDIR':'RD','RENAME':'REN','ERASE':'DEL','BBGCDOS':'YXCDOS','HELP':'?'}
    indices=[keys.index(aliases.get(k,k)) for k in keys+list(aliases)]
    def literal(text):
        return '"'+''.join('\\x%02x'%b for b in text.encode('gb2312'))+'"'
    tables=['static const unsigned char indices[]={'+','.join(map(str,indices))+'};']
    for name,values in [('keys',keys+list(aliases)),('english',[t[0] for t in topics.values()]),('chinese',[t[1] for t in topics.values()])]:
        tables.append('static const char *const '+name+'[]={\n'+',\n'.join(map(literal,values))+'};')
    (BUILD/'topics.h').write_text('\n'.join(tables))
    objects = []
    for source in ('fs', 'shell', 'commands','guide'):
        asm = BUILD / f'{source}.s'
        run('cc65', '-O', '--standard', 'c99', '-I', share / 'include', '-o', asm, source + '.c')
        code = asm.read_text().replace('"CODE"', '"FS"' if source == 'fs' else '"SHELL"')
        if source=='guide':
            code=code.replace('"SHELL"','"GUIDE"').replace('"RODATA"','"GUIDE"')
            code=re.sub(r'((?:jsr|jmp)\s+)_put\b',r'\1guide_put',code)
            code+='\n'+(ROOT_DIR/'guide.inc').read_text()
        if source=='shell':
            code=code.replace('"RODATA"','"SHSTR"')
        if source=='commands':
            code=code.replace('"SHELL"','"COMMANDS"').replace('"RODATA"','"CMDSTR"').replace('"BSS"','"CMDBSS"')
            # The extension passes only fixed-memory pointers across banks.
            glue=['.segment "CODE"','.importzp fs_bank','.import change_bank',
                  'select_cmd:','ldy #25','jmp change_bank','back_shell:','ldy #0','jmp change_bank']
            for name in re.findall(r'\.export\s+(_\w+)',code):
                code=re.sub(r'(?<!\w)'+name+r'\b','ext'+name,code)
                glue += ['.export '+name,name+':','jsr select_cmd','jsr ext'+name,'jmp back_shell']
            for name in sorted(set(re.findall(r'\.import\s+(_\w+)',code)) - {'_source','_resolved','_pattern','_display_lower','_redirecting','_batch_active','_chinese_active','_directory_cluster','_sector','_dest','_output','_clock_fields','_font_mode','_help'}):
                if name.startswith(('_str','_mem','_to','_is')):continue
                if not re.search(r'\b(?:jsr|jmp)\s+'+name+r'\b',code):continue
                code=re.sub(r'((?:jsr|jmp)\s+)'+name+r'\b',r'\1via'+name,code)
                glue+=['via'+name+':','jsr back_shell','jsr '+name,'jmp select_cmd']
            code+='\n'+'\n'.join(glue)+'\n'
        if source == 'fs':
            code=code.replace('"RODATA"','"FSSTR"')
            # The shell and FS share the 16K window. All public calls enter
            # through fixed RAM, preserving fastcall A/X and return flags.
            names = [n for n in re.findall(r'\.export\s+(_\w+)', code) if n!='_fs_readonly']
            glue = ['.segment "CODE"', '.importzp fs_bank','.export change_bank']
            for name in names:
                code = re.sub(r'(?<!\w)' + name + r'\b','bank'+name,code)
                glue += ['.export '+name,name+':','jsr select_fs','jsr bank'+name,'jmp leave_fs']
            glue += ['select_fs:','ldy #28','bne change_bank','leave_fs:','ldy #0','change_bank:',
                     'sty fs_bank','ldy #$a0','sty $4800','ldy fs_bank','sty $8000','ldy #$80','sty $4800','ora #0','rts']
            code += '\n'+'\n'.join(glue)+'\n'
        asm.write_text(code)
        obj = BUILD / f'{source}.o' 
        run('ca65', '-I', share / 'asminc', '-o', obj, asm)
        objects.append(obj)
    driver = BUILD / 'fdc.s'
    driver.write_text((ROOT_DIR / 'floppy/yx_floppy.s').read_text().replace(
        '.segment "CODE"', '.segment "FDC"')+'\n.segment "LOW"\n.include "../geometry.inc"\n')
    for source, flags in [('startup.s', []), ('ime_resident.inc', []), ('console/console.s', ['-I', 'console']),
                          (BUILD/'messages.s', []), (driver, ['-D', 'YX_FLOPPY_BUFFER=$6800'])]:
        obj = BUILD / (Path(source).stem + '.o')
        run('ca65', *flags, '-o', obj, source)
        objects.append(obj)
    boot = BUILD / 'YXDOS.EXE'
    run('ld65', '-C', 'system.cfg', '-m', BUILD / 'system.map', '-Ln', BUILD / 'system.lbl',
        '-o', boot, *objects, share / 'lib/none.lib')
    boot_bytes = boot.read_bytes()
    # Keep the shell below $b000. The fixed status shadow is guarded in fixed-bar.inc.
    segments=(BUILD/'system.map').read_text().split('Segment list:')[1].split('Exports list')[0]
    assert int(re.search(r'^IMEVARS\s+\w+\s+(\w+)',segments,re.M)[1],16)<0xef00
    for seg in ('SHELL','FORMAT'):
        assert int(re.search(r'^'+seg+r'\s+\w+\s+(\w+)',segments,re.M)[1],16)<0xb000
    kernel = (BUILD / 'kernel.bin').read_bytes()
    asciifont = (BUILD / 'asciifont.bin').read_bytes()
    assert len(kernel) <= 0x6000, f'kernel too big: {len(kernel)}'
    kernel = kernel + bytes(0x6000 - len(kernel)) + asciifont + (BUILD / "editor.bin").read_bytes()
    assert len(boot_bytes) == 4 * SECTOR and boot_bytes[0x402:0x404] == b'\0\0'
    kernel += (BUILD / "extra.bin").read_bytes()
    kernel += (BUILD / "low.bin").read_bytes() + (BUILD / "high.bin").read_bytes() + bytes(6)  # reserve CPU vectors
    kernel += (BUILD / 'filesys.bin').read_bytes()
    kernel += (BUILD / 'commands.bin').read_bytes()
    kernel += (BUILD/'guide.bin').read_bytes()
    assert len(kernel) == 0xec00
    image = make_image(boot_bytes, 'YXDOS')
    image[ROOT + 11] = 0x21
    # The firmware loads YXDOS.EXE along its own FAT chain; the kernel must start after it.
    next_cluster = add_file(image, 1, 2 + math.ceil(len(boot_bytes) / SECTOR), b'YXDOS   SYS', kernel, 0x07)
    next_cluster = add_file(image, 2, next_cluster, b'README  TXT',
             b'YX-DOS 1.0\r\nNative 6502 for YuXing.\r\nType HELP for commands.\r\n', 0x20)
    run('ca65', '-o', BUILD / 'demo.o', 'demo.s')
    run('ld65', '-C', 'demo.cfg', '-o', BUILD / 'DEMO.COM', BUILD / 'demo.o')
    next_cluster = add_file(image, 3, next_cluster, b'DEMO    COM', (BUILD / 'DEMO.COM').read_bytes(), 0x20)
    readme = (ROOT_DIR / 'MANUAL.TXT').read_bytes().replace(b'\r\n', b'\n').replace(b'\n', b'\r\n')
    assert len(readme) <= 8192
    next_cluster = add_file(image, 4, next_cluster, b'MANUAL  TXT', readme, 0x20)
    next_cluster = add_file(image, 5, next_cluster, b'AUTOEXECBAT', b'@ECHO OFF\r\n', 0x20)
    add_file(image, 6, next_cluster, b'YXDOS      ', b'', 0x08)
    struct.pack_into('<H', image, ROOT + 6 * 32 + 26, 0)
    font = (ROOT_DIR / 'assets/CCLIB16').read_bytes()
    if hashlib.sha256(font).hexdigest() != '01e0193965357a77649b2d9d836919c9fdeeb61849ce11d8c759687915bdbc9a':
        raise ValueError('CCLIB16 differs from the original BBGCDOS font')
    # BBG98 BIOS printable ASCII, offset 0x13b9c0. Preserve source CCLIB16.
    ascii16 = (ROOT_DIR / 'assets/bbg98-ascii.bin').read_bytes()
    if hashlib.sha256(ascii16).hexdigest() != 'f5ffb72553cda2f207417137c76d5520f1b5e95034e74b5b86631596f3a90a5d':
        raise ValueError('Unexpected BBG98 font')
    font = font[:512] + ascii16 + font[127*16:]
    next_cluster = add_file(image, 7, next_cluster, b'CCLIB16    ', font, 0x07)
    run('ca65', '-o', BUILD / 'yxcdos.o', 'yxcdos/yxcdos.s')
    run('ld65', '-C', 'yxcdos/yxcdos.cfg', '-o', BUILD / 'YXCDOS.EXE', BUILD / 'yxcdos.o')
    next_cluster = add_file(image, 8, next_cluster, b'YXCDOS  EXE', (BUILD / 'YXCDOS.EXE').read_bytes(), 0x20)
    next_cluster = add_file(image, 9, next_cluster, b'PINYIN  DAT', indexed(pinyin_data()), 0x20)
    next_cluster = add_file(image, 10, next_cluster, b'WUBI86  DAT', indexed((ROOT_DIR / 'assets/WUBI86.DAT').read_bytes()), 0x20)
    run('ca65', '-o', BUILD / 'pinyin.o', 'pinyin/pinyin.s')
    run('ld65', '-C', 'pinyin/pinyin.cfg', '-o', BUILD / 'PINYIN.COM', BUILD / 'pinyin.o')
    next_cluster = add_file(image, 11, next_cluster, b'PINYIN  COM', (BUILD / 'PINYIN.COM').read_bytes(), 0x20)
    run('ca65', '-o', BUILD / 'wubi.o', 'wubi/wubi.s')
    run('ld65', '-C', 'wubi/wubi.cfg', '-o', BUILD / 'WUBI.COM', BUILD / 'wubi.o')
    next_cluster = add_file(image, 12, next_cluster, b'WUBI    COM', (BUILD / 'WUBI.COM').read_bytes(), 0x20)
    # Same resident selector as Alt+F4.
    next_cluster = add_file(image, 13, next_cluster, b'QW      COM', b'YX65' + bytes.fromhex('a9 a0 4c 31 64'), 0x20)
    for name in ('PINYIN.COM','WUBI.COM'):
        assert (BUILD / name).stat().st_size <= 0x400, 'COM overlaps ASCII font'
    for name in ('hex','loader-test'):
        run('ca65', '-o', BUILD/(name+'.o'),name+'.s')
        run('ld65','-C','yx16.cfg','-o',BUILD/(name.upper()+'.COM'),BUILD/(name+'.o'))
    next_cluster=add_file(image,14,next_cluster,b'HEX     COM',(BUILD/'HEX.COM').read_bytes(),0x20)
    assert int(re.search(r'^FONTCHAIN\s+\w+\s+(\w+)',segments,re.M)[1],16)<0x6dd0
    run('cc65','-O','--standard','c99','-I',share/'include','-o',BUILD/'edit.s','edit/editor.c')
    run('ca65','-I',share/'asminc','-o',BUILD/'edit.o',BUILD/'edit.s')
    run('ca65','-o',BUILD/'editor.o','edit/editor.s')
    run('ld65','-C','edit/editor.cfg','-m',BUILD/'edit.map','-o',BUILD/'EDIT.COM',BUILD/'editor.o',BUILD/'edit.o',share/'lib/none.lib')
    next_cluster=add_file(image,15,next_cluster,b'EDIT    COM',(BUILD/'EDIT.COM').read_bytes(),0x20)
    for disk_index, disk_name in enumerate(('DISKCOPY', 'FORMAT'), 16):
        disk_obj = BUILD / (disk_name + '.o')
        disk_com = BUILD / (disk_name + '.COM')
        run('ca65', '-I', '.', '-D', disk_name + '=1', '-o', disk_obj, 'disktools/tool.s')
        run('ld65', '-C', 'disktools/tool.cfg', '-o', disk_com, disk_obj)
        disk_data = disk_com.read_bytes()
        assert disk_data.startswith(b'YX16') and len(disk_data) <= 16384
        next_cluster = add_file(image, disk_index, next_cluster,
                                (disk_name.ljust(8) + 'COM').encode('ascii'), disk_data, 0x20)
    # Stamp only the files created for this image, including the firmware loader.
    now = datetime.fromtimestamp(int(os.environ.get('SOURCE_DATE_EPOCH', datetime.now().timestamp())),
                                 timezone(timedelta(hours=8)))
    day = ((now.year - 1980) << 9) | (now.month << 5) | now.day
    for offset in range(ROOT, DATA, 32):
        if not image[offset]: break
        if image[offset+11] & 0x08: continue
        for field in (16, 18, 24):
            struct.pack_into('<H', image, offset+field, day)
    image[43:54] = b'YXDOS      '
    args.output.write_bytes(image)
    probe=(BUILD/'LOADER-TEST.COM').read_bytes()
    assert len(probe)==16384
    for i,(name,data) in enumerate([(b'PROBE   COM',probe),(b'HUGE    COM',probe+b'!'),
            (b'OLD     COM', (BUILD/'DEMO.COM').read_bytes().ljust(1024,b'!')),
            (b'OVER    COM', b'YX65'+bytes(1021)),(b'BAD     COM',b'?????')],18):
        next_cluster=add_file(image,i,next_cluster,name,data,0x20)
    (BUILD/'loader-test.img').write_bytes(image)
    print(f'{args.output}: {len(image)} bytes, loader {len(boot_bytes)} bytes, kernel {len(kernel)} bytes')


if __name__ == '__main__':
    main()