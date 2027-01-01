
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
  const row=(i,h=16)=>rowText(wasm.HEAPU8,vm.getFramebufferPtr(),i,h);
  const text=h=>Array.from({length:240/h},(_,i)=>row(i,h)).join('\n');
  function send(s){for(const c of s)key(({' ':'Space','/':'Slash'})[c]||(/\d/.test(c)?'Digit'+c:'Key'+c.toUpperCase()))}
  function cmd(s,n=100){send(s);key('Enter',n)}
  function blue(y){let n=0;for(let i=0;i<4096;i++){let p=vm.getFramebufferPtr()+4*(256*y+i);if(wasm.HEAPU8[p+2]===255&&wasm.HEAPU8[p]===64)n++}return n}
  cmd('cls');for(let i=0;i<19;i++)cmd('echo h'+i,33);
  const current=()=>text(8).trimEnd().split('\n').at(-1).replace(/_$/,'');
  send('draft');for(let j=18;j>=3;j--){key('ArrowUp',32);console.log(current());assert.equal(current(),'A:\\>echo h'+j)}
  key('ArrowUp',32);assert.equal(current(),'A:\\>echo h3');
  for(let j=4;j<=18;j++){key('ArrowDown',32);assert.equal(current(),'A:\\>echo h'+j)}
  key('ArrowDown',32);assert.equal(current(),'A:\\>draft');key('Escape',24);key('ArrowUp',32);key('Backspace',24);key('Digit9',24);key('Enter',70);assert(text(8).includes('\nh19\n'));
  cmd('bbgrun');console.log(text(8).trimEnd().slice(-98));assert(text(8).includes('Bad command or file name'));
  vm.delete();
}
main().catch(e=>{console.error(e);process.exit(1)});
