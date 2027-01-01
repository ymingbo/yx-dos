from pathlib import Path
from subprocess import run
from tempfile import TemporaryDirectory
from py65.devices.mpu6502 import MPU
import os
os.chdir(Path(__file__).resolve().parents[1])
source=Path('../../famiclone-master/reference/floppy-images/bbg/000.IMG').read_bytes()
blank=b'\xf6'*len(source)

def build(name,tmp):
    obj=tmp+'/tool.o'
    run(['../tools/usr/bin/ca65','-g','-I','.','-D',name+'=1','-o',obj,'disktools/tool.s'],check=True)
    run(['../tools/usr/bin/ld65','-C','disktools/tool.cfg','-Ln',tmp+'/sym','-o',tmp+'/tool.com',obj],check=True)
    code=Path(tmp+'/tool.com').read_bytes()
    print(name,len(code))
    assert code.startswith(b'YX16')
    symbols={s[2][1:]:int(s[1],16) for line in Path(tmp+'/sym').read_text().splitlines() if len(s:=line.split())==3}
    def execute(args,keys,cn=False,copy=False,fail=False):
        m=bytearray(65536); cpu=MPU(memory=m,pc=0x8004); cpu.stPushWord(0x7776)
        m[32768:32768+len(code)]=code;m[0xe280:0xe280+len(args)]=args.encode()
        out=bytearray();dest=bytearray(blank);disk=dest;keys=iter(keys);writes=[]
        io=slice(0xe000,0xe200)
        for _ in range(3000000):
            pc=cpu.pc
            if pc==0x7777:return out.decode('gb2312'),dest,writes
            if pc==0x6434:
                if cpu.a==3:m[0xe21d]=14 if cn else 30
                elif cpu.a==0:out.append(m[0xe000])
                elif cpu.a==1:
                    k=next(keys);m[0xe000]=ord(k)
                    if copy:disk=source if k=='S' else dest
                else:raise AssertionError(cpu.a)
                cpu.a=0
            elif pc in (symbols['yx_read_sector'],symbols['yx_write_sector']):
                n=cpu.a+256*cpu.x;assert n<2880;sec=slice(n*512,(n+1)*512)
                if pc==symbols['yx_read_sector']:m[io]=disk[sec]
                else:
                    assert disk is dest;writes.append(n);disk[sec]=m[io]
                    if fail:disk[n*512]^=1
                cpu.p &= ~1
            elif pc==symbols['yx_motor_off']:pass
            elif pc in (symbols['save'],symbols['compare']):
                buf=slice(cpu.x*256,cpu.x*256+512)
                if pc==symbols['save']:m[buf]=m[io]
                else:cpu.p=(cpu.p&~2)|(2 if m[buf]==m[io] else 0)
            elif pc==symbols['get1']:
                q=m[pc+2]*256;m[io]=m[q:q+512];cpu.pc=pc+15;continue
            else:cpu.step();continue
            cpu.pc=cpu.stPopWord()+1
        raise AssertionError((hex(cpu.pc),out[-120:]))
    return execute
with TemporaryDirectory() as tmp:
    fmt=build('FORMAT',tmp);cp=build('DISKCOPY',tmp)
    for tool in (fmt,cp):
        assert '非法' in tool('C:','',True)[0] or '不能' in tool('C:','',True)[0]
        assert '/V' in tool('/?','')[0]
        assert not tool('A:','\x1b')[2]
    assert not fmt('A:','\rN')[2]
    text,d,w=fmt('a: /v:TEST','\ryN',True)
    assert '格式化已完成' in text and w==list(range(19,-1,-1)),text
    assert d[11:36]==source[11:36] and d[510:512]==b'\x55\xaa'
    assert d[512:2048]==d[2048:3584]==b'\xf0\xff\xff'+bytes(1533)
    assert d[3584:3596]==b'TEST       \x08' and d[10240:]==blank[10240:]
    assert 'verify' in fmt('A:','\rY',fail=True)[0]
    assert not cp('A: A:','SDN',copy=True)[2]
    text,d,w=cp('A: A: /V','SDY'+'SD'*143+'N',copy=True)
    assert d==source and w[-1]==0,text[-300:]
    print('PASS',len(d),'bytes,',len(w),'writes')
