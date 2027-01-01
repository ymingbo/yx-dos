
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
  key('Enter',440);
  function snap(n){let a=vm.getFramebufferPtr();writeFileSync(out+n+'.raw',wasm.HEAPU8.slice(a,a+245760))}
  snap('en');type('yxcdos');
  const line=i=>rowText(wasm.HEAPU8,vm.getFramebufferPtr(),i,16);
  // Match the loaded FDC code in the test VM, ignoring the disk buffer.
  const mem=Buffer.from(wasm.HEAPU8.buffer),code=readFileSync(image).subarray(33*512+0x104,33*512+0x144);
  const offsets=[];for(let k=mem.indexOf(code);k>=0;k=mem.indexOf(code,k+1))offsets.push(k+code.readUInt16LE(7)-0x6104);
  key('Enter',135);
  const initial=offsets.map(p=>mem.readUInt16LE(p));
  vm.sendKey('Enter',true);let motor=0,n=0;
  for(n=1;n<3600;n++){
    frames(1);if(n===5)vm.sendKey('Enter',false);
    if(vm.floppyMotorRunning(0))motor++;
    if(n>10&&line(14).includes('英文/数字')&&line(5).startsWith('A:\\>'))break;
  }
  const changes=offsets.map((p,i)=>(mem.readUInt16LE(p)-initial[i])&65535).filter(n=>n>0);
  console.log({changes});console.log({n,motor},Array.from({length:15},(_,i)=>line(i)).filter(Boolean));snap('cn');assert(n<3600);
  frames(25);type('ver');key('Enter',160);console.log(line(6));assert(line(6).includes('裕兴中文DOS'));
  assert(!vm.floppyModified(0));vm.delete();
}
main().catch(e=>{console.error(e);process.exit(1)});