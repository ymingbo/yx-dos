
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
  type('yxcdos');
  const startPtr=vm.allocBuffer(2),ioAddr=parseInt(process.env.IO,16);
  const reads=()=>{vm.readMemory(ioAddr,2,startPtr);return wasm.HEAPU8[startPtr]+256*wasm.HEAPU8[startPtr+1]};
  const initial=reads();vm.sendKey('Enter',true);
  for(let i=1;i<=4800;i++){
    frames(1);if(i===5)vm.sendKey('Enter',false);
    const row=n=>rowText(wasm.HEAPU8,vm.getFramebufferPtr(),n);
    if(i%10===0 && row(14)==='半角 英文/数字' && row(5).startsWith('A:')){console.log('startup',i,reads()-initial);break}
    if(i===4800)throw Error(JSON.stringify([row(1),row(2),row(3),row(5),row(14),reads()]));
  }
  frames(15);type('pinyin');key('Enter',320);
  const p=vm.allocBuffer(2), addr=parseInt(process.env.IO,16);
  function io(){vm.readMemory(addr,2,p);return wasm.HEAPU8[p]+256*wasm.HEAPU8[p+1]}
  const bar=()=>rowText(wasm.HEAPU8,vm.getFramebufferPtr(),14);
  function measure(tag,code,match){
    const before=io();vm.sendKey(code,true);
    for(let n=1;n<=650;n++){
      frames(1);if(n===4)vm.sendKey(code,false);
      const text=bar();if(match(text)){console.log(tag,n,io()-before,text);frames(12);return}
    }throw Error(tag+' timeout '+bar());
  }
  for(const [q,stage] of [['zhong','cold'],['zhong','repeat'],['shi','change'],['zhong','return']]){
    type(q.slice(0,-1));measure(stage,'Key'+q.at(-1).toUpperCase(),s=>s.startsWith('拼音 '+q+' ')&&s.includes('5')&&s.endsWith('>'));
    measure(stage+'-next','Period',s=>s.includes('<')&&s.endsWith('>'));
    measure(stage+'-prev','Comma',s=>!s.includes('<')&&s.endsWith('>'));
    key('Escape',50);
  }
  type('zhon');measure('auto','KeyG',s=>s.includes('zhong')&&s.includes('5')&&s.endsWith('>'));
  key('Escape',20);vm.sendKey('AltLeft',true);frames(3);key('F3',28);vm.sendKey('AltLeft',false);frames(6);
  type('aad');measure('wubi','KeyK',s=>s.includes('1匿'));
  vm.freeBuffer(p);vm.delete();
}
main().catch(e=>{console.error(e);process.exit(1)});