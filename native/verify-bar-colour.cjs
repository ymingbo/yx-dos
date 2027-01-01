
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
  type("yxcdos"); key('Enter',120);key("Enter",250);
  frames(1200);
  frames(600);
  type('pinyin'); key('Enter',250);
  frames(400);
  type('zhong');
  frames(100);
  const a=vm.getFramebufferPtr(), b=Buffer.from(wasm.HEAPU8.buffer,a,256*240*4);
  writeFileSync(out,b);
  const tally={};
  for(let y=224;y<240;y++)for(let x=0;x<256;x++){const i=(y*256+x)*4;const k=`${b[i]},${b[i+1]},${b[i+2]}`;tally[k]=(tally[k]||0)+1;}
  console.log('status row colours:', JSON.stringify(Object.entries(tally).sort((p,q)=>q[1]-p[1]).slice(0,5)));
  const palBuf = vm.allocBuffer(32);
  const n = vm.readMemorySpace('ppu', 0x3F00, 32, palBuf);
  const pal = Array.from(wasm.HEAPU8.subarray(palBuf, palBuf+32));
  vm.freeBuffer(palBuf);
  console.log('palette read', n, pal.map(v=>v.toString(16).padStart(2,'0')).join(' '));
  const ntBuf = vm.allocBuffer(64);
  const nn = vm.readMemorySpace('ppu', 0x23C0, 64, ntBuf);
  const nt = Array.from(wasm.HEAPU8.subarray(ntBuf, ntBuf+64));
  vm.freeBuffer(ntBuf);
  console.log('attr read', nn, nt.map(v=>v.toString(16).padStart(2,'0')).join(' '));
  const heap=wasm.HEAPU8;
  for(let r=0;r<15;r++)console.log(r, JSON.stringify(rowText(heap,a,r).trim()));
}
main().catch(e=>{console.error(e);process.exit(1)});