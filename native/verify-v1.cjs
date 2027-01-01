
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
  snap('en');cmd('help',480);snap('help');console.log(text(8));assert(text(8).includes('Command reference'));
  cmd('cls');cmd('yxcdos',120);snap('choice');console.log(text(8));assert(text(8).includes('YXCDOS /Z4'));key('Escape',75);assert(text(8).trimEnd().split('\n').at(-1).startsWith('A:\\>'));
  cmd('yxcdos',120);key('Enter',760);snap('cn');console.log(text(16));
  const titles=["『裕兴』中文DOS操作系统v1.0", "作者：恐龙蛋", "2026.12"];for(let i=1;i<=3;i++){assert.equal(row(i).trim(),titles[i-1]);assert(blue(16*i)>2400)}assert(blue(224)>3000);
  cmd('cls');cmd('help',1300);console.log(text(16));snap('cnhelp');assert(text(16).includes('命令速查'));assert(text(16).includes('HELP DIR'));assert(blue(224)>3000);
  cmd('screen 0');cmd('yxcdos',125);key('Digit2',1800);assert(row(14).includes('英文/数字'));vm.floppyEject(0);frames(28);vm.sendKey('AltLeft',true);frames(4);key('F4',25);vm.sendKey('AltLeft',false);frames(35);send('4909');frames(90);console.log(row(5));assert(row(5).includes('雪'));
  vm.delete();
}
main().catch(e=>{console.error(e);process.exit(1)});
