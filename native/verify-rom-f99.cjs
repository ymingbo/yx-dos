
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
  function snap(n){let a=vm.getFramebufferPtr();writeFileSync(out+n+'.raw',wasm.HEAPU8.slice(a,a+245760))}
  const row=(i,h=16)=>rowText(wasm.HEAPU8,vm.getFramebufferPtr(),i,h);
  const text=h=>Array.from({length:240/h},(_,i)=>row(i,h)).join('\n');
  function send(s){for(const c of s)key(({' ':'Space','/':'Slash'})[c]||(/\d/.test(c)?'Digit'+c:'Key'+c.toUpperCase()))}
  function cmd(s,n=100){send(s);key('Enter',n)}
  function blue(y){let n=0;for(let i=0;i<4096;i++){let p=vm.getFramebufferPtr()+4*(256*y+i);if(wasm.HEAPU8[p+2]===255&&wasm.HEAPU8[p]===64)n++}return n}
  const mount=()=>load(readFileSync(image),(p,s)=>vm.floppyInsert(0,p,s,false,'yx.img'));
  if(process.argv[7]==='disk')mount();
  frames(165);snap('boot');frames(435);snap('menu');for(let j=0;j<4;j++)key('ArrowDown',28);snap('active');key('Enter',520);snap('dos');console.log(text(8).trimEnd());assert(text(8).includes('YX-DOS 1.0'));assert(text(8).includes('A:\\>'));
  cmd('ver',160);console.log(text(8).trimEnd().slice(-95));assert(text(8).includes('\nYX-DOS 1.0\n'));cmd('help',360);assert(text(8).includes('Command reference'));
  if(process.argv[7]!=='disk'){mount();frames(55)}
  cmd('cls');cmd('dir',850);console.log(text(8).trimEnd().slice(-170));assert(text(8).includes('README'));cmd('yxcdos',140);assert(text(8).includes('Basic'));key('Enter',690);snap('cn');console.log(text(16));assert(text(16).includes('『裕兴』中文DOS操作系统v1.0'));assert(blue(224)>3000);
  cmd('ver',130);assert(text(16).includes('裕兴中文DOS 1.0'));cmd('screen 0',140);cmd('screen 1',205);assert(blue(224)>3000);assert(!vm.floppyModified(0));console.log('OK');vm.delete();
}
main().catch(e=>{console.error(e);process.exit(1)});
