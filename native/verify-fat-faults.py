exec(open('verify-fat-layout.py').read().split("if __name__")[0])
key=b'CHECK   BIN'
with tempfile.TemporaryDirectory() as tmp:
    lib=Path(tmp)/'test.so'
    subprocess.run(['gcc','-shared','-fPIC','-D__fastcall__=','-o',lib,root/'verify-fat-host.c'],check=True)
    h=c.CDLL(str(lib));buf=c.create_string_buffer(1474560)
    def snap():
        h.snapshot(buf);return buf.raw
    def load(d):assert h.mount_image(d)==0
    def check(d):
        z=d[22]*512;assert d[512:512+z]==d[512+z:512+2*z];return parse(d)
    for p in [ref/'000.IMG',root/'build/YX-DOS-w336.img']:
        base=p.read_bytes();load(base);free,files=check(base)
        for n in (0,511,512,513,2047,2048,2049,13571):
            data=bytes(i%251 for i in range(n));assert not h.write_test(key,data,n,0,0),n
            d=snap();load(d);actual,got=check(d);unit=base[13]*512
            assert got==dict(list(files.items())+[(key,data)]) and actual==free-((n+unit-1)//unit)*unit,n
        assert not h.remove_test(key);assert check(snap())==(free,files)
        rc=h.directory_test();assert not rc,('directory',rc);assert check(snap())==(free,files)
        load(base);assert not h.write_test(key,b'original',8,0,0);original=snap();expected=check(original)
        def overwrite(w,r):return h.write_test(key,b'x'*4097,4097,w,r)
        load(original);assert not overwrite(0,0);nw=h.written();nr=h.readcount()
        for w,r in [(-1,0)]+[(i,0) for i in range(1,nw+1)]+[(0,i) for i in range(1,nr)]:
            load(original);rc=overwrite(w,r);out=check(snap());assert (rc and out==expected) or (not rc and out[1][key]==b'x'*4097),(w,r,rc)
        load(original);assert h.write_test(key,b'z'*free,free,0,0)==4;assert check(snap())==expected
        print(p.name,'sizes, delete, 70 entries, full disk, write protect, fault tests',nw,nr,'OK')        # Exhaust a fragmented set of free clusters with alternating reserved slots.
        def setfat(d,cl,v):
            for a in (512,512+512*d[22]):
                o=a+cl*3//2;old=int.from_bytes(d[o:o+2],'little');x=(old&15)|(v<<4) if cl&1 else (old&61440)|v
                d[o:o+2]=x.to_bytes(2,'little')
        fragmented=bytearray(base);limit=2+(2880-1-2*base[22]-int.from_bytes(base[17:19],'little')//16)//base[13]
        for i in range(2,limit,2):
            if int.from_bytes(base[512+i*3//2:514+i*3//2],'little')&4095==0:setfat(fragmented,i,4087)
        load(bytes(fragmented));assert not overwrite(0,0);assert check(snap())[1][key]==b'x'*4097
        a=bytearray(original);off=a.index(key,512*(1+2*a[22]));cl=int.from_bytes(a[off+26:off+28],'little')
        for bad in (0,4087,cl):
            z=a.copy();setfat(z,cl,bad);load(bytes(z));assert h.remove_test(key)!=0;assert snap()==z
        a[513+512*a[22]]^=1;load(bytes(a));assert overwrite(0,0)!=0 and snap()==a
        print('fragmentation, invalid/cyclic chains and divergent FATs OK')