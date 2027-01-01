from pathlib import Path
exec(open('verify-fat-layout.py').read().split("if __name__")[0])
a,b=parse((ref/'000.IMG').read_bytes());d=(root/'build/saved-bbg.img').read_bytes();f,g=parse(d)
assert all(g[k]==v for k,v in b.items());assert g[b'SAVED   BIN']==b[b'EDIT    CMD'];assert d[512:2048]==d[2048:3584];print(a,f,len(b),len(g[b'SAVED   BIN']))
idx=d.index(b'WORK       ',3584,10240);cl=struct.unpack_from('<H',d,idx+26)[0];o=(20+(cl-2)*4)*512;j=d.index(b'NOTE    TXT',o,o+2048);cl,n=struct.unpack_from('<HI',d,j+26);o=(20+(cl-2)*4)*512;print(d[o:o+n]);assert d[o:o+n]==b'hello\r\n'
