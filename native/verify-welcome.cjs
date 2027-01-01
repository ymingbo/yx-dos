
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
  for(const code of ['ArrowRight','ArrowRight','Enter','Enter','ArrowRight'])key(code,code==='Enter'?250:30);
  key('Enter',5);
  const row=i=>rowText(wasm.HEAPU8,vm.getFramebufferPtr(),i,8);
  const ink=(x,y)=>wasm.HEAPU8[vm.getFramebufferPtr()+4*(y*256+x)]>128;
  const mark=y=>Array.from({length:176*64},(_,i)=>+ink(40+i%176,y+Math.floor(i/176))).join('');
  let words,logo,progress=[],first=-1,ready=-1;
  for(let i=0;i<500;i++){
    frames(1);
    if(wasm.HEAPU8[vm.getFramebufferPtr()+2]===176){
      const n=Array.from({length:14},(_,k)=>ink(72+k*8,146)).filter(Boolean).length;
      if(n===9){let p=vm.getFramebufferPtr();writeFileSync(out+"boot.raw",wasm.HEAPU8.slice(p,p+245760))}if(n!==progress.at(-1))progress.push(n);
      if(!logo){logo=mark(48);first=i;assert(logo.includes('1'))}
    }
    if(i>170&&row(17).startsWith('A:\\>')){ready=i;break}
  }
  console.log({first,ready,progress});assert(ready>0);assert.equal(mark(16),logo);
  assert.deepEqual(progress,Array.from({length:14},(_,i)=>i+1));
  type('ver');key('Enter',100);assert.equal(row(18),'YX-DOS 1.0');
  type('cls');key('Enter',100);assert(row(0).startsWith('A:\\>'));assert(!mark(16).includes('1'));
  type('help');key('Enter',240);console.log(Array.from({length:30},(_,i)=>row(i)).filter(Boolean));
  assert(Array.from({length:30},(_,i)=>row(i)).some(x=>x.includes('DIR')));
  vm.delete();
}
main().catch(e=>{console.error(e);process.exit(1)});