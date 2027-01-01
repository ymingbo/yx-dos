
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
  let watch=false,blank=0,total=0;
  function frames(n){ while(n--){assert(vm.runFrame()>0,vm.getError());if(watch){total++;let a=vm.getFramebufferPtr()+224*256*4,ink=0;for(let y=0;y<16;y++)for(let x=0;x<32;x++)ink+=wasm.HEAPU8[a+4*(y*256+x)]>128;if(!ink)blank++;}}}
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

  function cmd(s,n=150){for(const c of s){if(c==='>')vm.sendKey('ShiftLeft',true);key(({' ':'Space','.':'Period','>':'Period','/':'Slash'})[c]||'Key'+c.toUpperCase());if(c==='>')vm.sendKey('ShiftLeft',false)}key('Enter',n)}
  let h=8;
  const screen=()=>Array.from({length:240/h},(_,i)=>rowText(wasm.HEAPU8,vm.getFramebufferPtr(),i,h)).join('\n');
  function expect(t){assert(screen().includes(t),t+'\n'+screen());console.log(t)}
  cmd('demo',250);expect('Hello from DEMO.COM');
  cmd('cls');cmd('old',250);expect('Hello from DEMO.COM');
  for(let name of ['over','huge','bad']){cmd('cls');cmd(name,200);expect('Invalid file or disk')}
  cmd('cls');cmd('probe test',1000);for(let i=0;i<60&&!screen().includes('BANK OK KEY');i++){frames(50);if(i%10===0)console.log(i,vm.floppyModified(0),screen().trim())}expect('BANK OK KEY');key('KeyZ',500);assert(screen().trimEnd().endsWith('>')||screen().trimEnd().endsWith('>_'));
  const ptr=vm.floppyGetImage(0),d=Buffer.from(wasm.HEAPU8.subarray(ptr,ptr+1474560));
  assert(d.subarray(512,5120).equals(d.subarray(5120,9728)));
  const off=d.indexOf('PROBE   TXT',19*512);assert(off>=19*512&&off<33*512);
  assert.equal(d.readUInt32LE(off+28),769);let cl=d.readUInt16LE(off+26);
  for(let i=0;i<769;i++){
    if(i===512)cl=(d.readUInt16LE(512+cl+(cl>>1))>>((cl&1)*4))&4095;
    assert.equal(d[(cl+31)*512+(i%512)],i&255);
  }
  console.log('Committed 769 bytes intact after abort and exit');
  cmd('hex probe.txt',300);expect('000000: 00 01 02 03 04 05 06 07');key('Space',180);expect('000060: 60 61 62 63 64 65 66 67');key('Escape',100);
  cmd('dir',550);expect('PROBE    TXT');cmd('yxcdos',120);key('Enter',1800);h=16;expect('英文/数字');cmd('dir',1050);expect('剩余字节');cmd('hex readme.txt',390);expect('000000: 59 58 2D 44 4F 53');cmd('pinyin',360);type('ka');for(let i=0;i<200&&!screen().includes('4咔5咯>');i++)frames(5);expect('1卡2喀3咖4咔5咯>');
  console.log(screen());vm.delete();
}
main().catch(e=>{console.error(e);process.exit(1)});