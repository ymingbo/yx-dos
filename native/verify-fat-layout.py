"""Independent FAT12 oracle plus read-only comparison against the DOS C driver."""
import ctypes as c, hashlib, json, struct, subprocess, tempfile
from pathlib import Path
root=Path(__file__).resolve().parent
ref=root.parents[1]/'famiclone-master/reference/floppy-images/bbg'
def parse(d):
    b,s,r,n,k,t,_,f=struct.unpack_from('<HBHBHHBH',d,11)
    start=(r+n*f)*b
    data=start+((32*k+b-1)//b)*b
    def fat(i):return (struct.unpack_from('<H',d,b*r+i*3//2)[0]>>(4*(i%2)))&4095
    free=sum(fat(i)==0 for i in range(2,2+(t-data//b)//s))*s*b
    files={}
    for j in range(start,start+32*k,32):
        if not d[j]: break
        if d[j]==229 or d[j+11]&24:continue
        key=d[j:j+11];cl,lenb=struct.unpack_from('<HI',d,j+26);buf=bytearray();seen=set()
        while len(buf)<lenb:
            assert 2<=cl<2+(t-data//b)//s and cl not in seen,(key,cl)
            seen.add(cl);o=data+(cl-2)*b*s;buf+=d[o:o+b*s];cl=fat(cl)
        files[key]=bytes(buf[:lenb])
    return free,files
if __name__=='__main__':
    images={p.name:p.read_bytes() for p in ref.glob('*.IMG')}
    assert set(images)=={'000.IMG','GBASIC.IMG','dos启动盘.IMG'}
    results={}
    for name,d in images.items():
        free,files=parse(d)
        results[name]=dict(free=free,files={k.decode('ascii'):dict(size=len(v),sha256=hashlib.sha256(v).hexdigest()) for k,v in files.items()})
        print(name,free,'bytes free',len(files),'files',sum(map(len,files.values())),'bytes')
    (root/'build/bbg-reference.json').write_text(json.dumps(results,indent=2))
    with tempfile.TemporaryDirectory() as tmp:
        lib=Path(tmp)/'fs.so'
        subprocess.run(['gcc','-shared','-fPIC','-O0','-D__fastcall__=','-Wno-int-to-pointer-cast','-o',lib,root/'verify-fat-host.c'],check=True)
        host=c.CDLL(str(lib));out=c.create_string_buffer(1474560)
        for name,d in images.items():
            free,files=parse(d);rc=host.mount_image(d);assert rc==0,(name,'mount',rc)
            assert host.free_bytes()==free
            for key,content in files.items():
                rc=host.read_file(key,out);assert rc==len(content) and out.raw[:rc]==content,(name,key,rc)
            assert host.written()==0,name
            print(name,'all bytes match, no hardware writes')