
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
  const dump=()=>console.log(Array.from({length:15},(_,i)=>rowText(wasm.HEAPU8,vm.getFramebufferPtr(),i)).filter(Boolean));dump();
  const row=i=>rowText(wasm.HEAPU8,vm.getFramebufferPtr(),i);
  const boot=row(0);
  function expect(cmd,txt,n=200){for(const c of cmd)key(c===' '?'Space':c==='.'?'Period':'Key'+c.toUpperCase());key('Enter',n);const rows=Array.from({length:15},(_,i)=>row(i));console.log(cmd,rows.filter(Boolean).slice(-5));assert(rows.some(s=>s.includes(txt)))}
  expect('bogus','Bad command');expect('vol','Volume in drive');expect('ver','YX-DOS 1.0');expect('echo','ECHO is');expect('yxcdos','半角 英文/数字',1450);
  expect('vol','卷标');expect('ver','裕兴中文DOS');expect('echo','回显');expect('help','文件名',400);expect('dir readme.txt','目录 A:',350);
  vm.delete();}
main().catch(e=>{console.error(e);process.exit(1)});