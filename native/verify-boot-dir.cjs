
const assert = require('node:assert/strict');
const { readFileSync, writeFileSync } = require('node:fs');
const { dirname, resolve } = require('node:path');
const { rowText } = require('./screen-text.cjs');
const [bundle, rom, image, out = '/opt/data/cache/scratch/bar.png', model='yuxing98'] = process.argv.slice(2);
async function main() {
  const factory = (await import(require('node:url').pathToFileURL(resolve(bundle)))).default;
  const build = dirname(resolve(bundle));
  const wasm = await factory({ wasmBinary: readFileSync(resolve(build,'ember_wasm.wasm')),
    getPreloadedPackage: () => Uint8Array.from(readFileSync(resolve(build,'ember_wasm.data'))).buffer });
  const vm = new wasm.EmberWasm();
  function load(bytes, insert) {
    const ptr = vm.allocBuffer(bytes.length);
    wasm.HEAPU8.set(bytes, ptr);
    try { assert.equal(insert(ptr, bytes.length), 0, vm.getError()); } finally { vm.freeBuffer(ptr); }
  }
  function frames(n){ while(n--) assert(vm.runFrame()>0, vm.getError()); }
  function key(name, pause=6){
    assert.equal(vm.sendKey(name,true),0,vm.getError()); frames(5);
    assert.equal(vm.sendKey(name,false),0,vm.getError()); frames(pause);
  }
  function type(text){
    for (const c of text) key('Key' + c.toUpperCase());
  }
  load(readFileSync(rom), (p,s)=>vm.loadRomAsMachine(p,s,model));
  vm.powerOn();
  load(readFileSync(image), (p,s)=>vm.floppyInsert(0,p,s,false,'yxdos.img'));
  frames(600);
  for (const code of ['ArrowRight','ArrowRight','Enter','Enter','ArrowRight','Enter'])
    key(code, code==='Enter'?250:30);
  frames(200);
  let height=8;
  const dump=()=>console.log(Array.from({length:15},(_,i)=>rowText(wasm.HEAPU8,vm.getFramebufferPtr(),i,height)).filter(Boolean));dump();
  const row=i=>rowText(wasm.HEAPU8,vm.getFramebufferPtr(),i,height);
  const boot=row(11);
  const font=readFileSync(resolve(__dirname,'build/asciifont.bin'));
  for(const [line,text] of [[11,'   ------- YX-DOS 1.0 -------'],[13,'     YXCDOS    Chinese mode'],[14,'     DIR       List files'],[15,'     HELP      Command guide']]){
    for(let i=0;i<text.length;i++){
      const ch=text.charCodeAt(i)-32;
      for(let y=0;y<8;y++){
        let bits=0;
        for(let x=0;x<8;x++) if(wasm.HEAPU8[vm.getFramebufferPtr()+((line*8+y)*256+i*8+x)*4]>128)bits|=128>>x;
        assert.equal(bits,font[ch*8+y],`${text[i]} row ${y}`);
      }
    }
  }
  type('dir');key('Enter',420);dump();
  const listing=Array.from({length:30},(_,i)=>row(i)).filter(l=>l.startsWith('README'));
  const disk=readFileSync(image),fat=disk.subarray(512),root=19*512;
  let free=0,files=0,bytes=0;
  for(let c=2;c<=2848;c++)if(!((fat.readUInt16LE(c+(c>>1))>>(c%2?4:0))&4095))free+=512;
  for(let j=root;disk[j];j+=32)if(!(disk[j+11]&30)){files++;bytes+=disk.readUInt32LE(j+28)}
  function summary(zh){
    let all='';
    for(let i=0;i<80;i++){
      all=Array.from({length:zh?14:30},(_,j)=>row(j)).join('\n');
      if(/A:\\>_?$/.test(all.trim()))break;
      frames(10);
    }
    console.log('DIR',files,bytes,free,all.trim().split('\n').slice(-6));
    assert(/A:\\>_?$/.test(all.trim()));
    assert(all.includes(files+(zh?' 个文件':' file(s)')));
    assert(all.includes(bytes.toLocaleString('en-US')+(zh?' 字节':' bytes')));
    assert(all.includes(free.toLocaleString('en-US')+(zh?' 剩余字节':' bytes free')))}
  summary(false);
  type('yxcdos');key('Enter',120);key('Enter',1450);
  height=16; const cn=Buffer.concat([Buffer.alloc(512),readFileSync(resolve(__dirname,'assets/bbg98-ascii.bin'))]);
  function verifyGlyph(line,col,ch,shift=0){
    for(let y=0;y<16;y++){
      let bits=0;
      for(let x=0;x<8;x++) if(wasm.HEAPU8[vm.getFramebufferPtr()+((line*16+y)*256+col*8+x)*4]>128)bits|=128>>x;
      assert.equal(bits,y<shift?0:cn[ch.charCodeAt(0)*16+y-shift],`${ch} row ${y}`);
    }
  }
  const sample='abcdefghijklmnopqrstuvwxyz';type(sample);frames(25);
  for(let i=0;i<sample.length;i++)verifyGlyph(5,4+i,sample[i]);
  key('Escape',30);vm.sendKey('ShiftLeft',true);frames(3);type(sample);vm.sendKey('ShiftLeft',false);frames(25);
  for(let i=0;i<sample.length;i++)verifyGlyph(5,4+i,sample[i].toUpperCase());
  key('Escape',30);for(let i=0;i<10;i++)key('Digit'+i);frames(25);
  for(let i=0;i<10;i++)verifyGlyph(5,4+i,String(i));
  console.log('BBG98 glyphs verified: 52 letters, 10 digits');key('Escape',30);type('dir');key('Enter',600);dump();summary(true);
  type('free');key('Enter',200);dump();assert(row(12).includes('剩余字节'));
  type('bogus');key('Enter',250);dump();assert(row(12).includes('未知命令'));
  type('pinyin');key('Enter',250);
  type('ka');for(let i=0;i<200&&!row(14).includes('4咔5咯>');i++)frames(5);frames(55);const first=row(14);for(let i=0;i<5;i++)verifyGlyph(14,16+i*3,String(i+1),3);key('Period',45);for(let i=0;i<140&&!row(14).includes('2佧');i++)frames(5);frames(24);const last=row(14);
  console.log({boot,listing,first,last});
  assert.equal(boot,'   ------- YX-DOS 1.0 -------');assert.equal(first,'拼音 ka         1卡2喀3咖4咔5咯>');assert.equal(last,'拼音 ka        <1胩2佧');
  const date=readFileSync(image).readUInt16LE(19*512+2*32+24);
  const fmt=[(date>>5)&15,date&31,((date>>9)+80)%100].map(v=>String(v).padStart(2,'0')).join('-');
  assert(date && listing.length===1 && listing[0].endsWith(fmt));vm.delete();
}
main().catch(e=>{console.error(e);process.exit(1)});