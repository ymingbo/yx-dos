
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
  snap('en');type('yxcdos');const full=process.argv[7]==='full';if(full){key('Space');key('Slash');key('KeyZ');key('Digit4')}
  const line=i=>rowText(wasm.HEAPU8,vm.getFramebufferPtr(),i,16);
  // Match the loaded FDC code in the test VM, ignoring the disk buffer.
  const mem=Buffer.from(wasm.HEAPU8.buffer),code=readFileSync(image).subarray(33*512+0x104,33*512+0x144);
  const offsets=[];for(let k=mem.indexOf(code);k>=0;k=mem.indexOf(code,k+1))offsets.push(k+code.readUInt16LE(7)-0x6104);
  if(!full)key('Enter',135);
  const initial=offsets.map(p=>mem.readUInt16LE(p));
  vm.sendKey('Enter',true);let motor=0,n=0;
  for(n=1;n<3600;n++){
    frames(1);if(n===5)vm.sendKey('Enter',false);
    if(vm.floppyMotorRunning(0))motor++;
    if(n>10&&line(14).includes('英文/数字')&&line(5).startsWith('A:\\>'))break;
  }
  const changes=offsets.map((p,i)=>(mem.readUInt16LE(p)-initial[i])&65535).filter(n=>n>0);
  console.log({changes});console.log({n,motor},Array.from({length:15},(_,i)=>line(i)).filter(Boolean));snap('cn');assert(n<3600);
  frames(35);assert.equal(changes.length,1);const pos=offsets.find((p,i)=>mem.readUInt16LE(p)!==initial[i]);
  if(full){vm.floppyEject(0);frames(30)}
  vm.sendKey('AltLeft',true);frames(3);key('F4',15);vm.sendKey('AltLeft',false);frames(38);
  const counts=[];
  for(let j=0;j<2;j++){
    const prior=mem.readUInt16LE(pos);for(const d of '4909')key('Digit'+d,12);
    for(let i=0;i<400&&!line(5).includes('雪');i++)frames(1);
    frames(12);console.log(line(5));assert(line(5).includes('雪'));counts.push(mem.readUInt16LE(pos)-prior);key('Backspace',35);
  }
  console.log({counts});assert.equal(counts[1],0);assert.equal(counts[0],full?0:1);
  vm.delete();
}
main().catch(e=>{console.error(e);process.exit(1)});