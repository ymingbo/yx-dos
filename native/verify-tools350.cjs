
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
  function line(s,n=130){for(const c of s){let shift='*?:>+'.includes(c);if(shift)vm.sendKey('ShiftLeft',true);key(({' ':'Space','.':'Period','/':'Slash','?':'Slash',':':'Semicolon','>':'Period','+':'Equal','-':'Minus','*':'Digit8','\\':'Backslash'})[c]||(/\d/.test(c)?'Digit'+c:'Key'+c.toUpperCase()));if(shift)vm.sendKey('ShiftLeft',false)}key('Enter',n)}
  function check(s,h=8){let a=text(h).trimEnd();console.log(s,JSON.stringify(a.slice(-170)));assert(a.includes(s),a)}
  function alt(k,shift=false){if(shift)vm.sendKey('ShiftLeft',true);vm.sendKey('AltLeft',true);frames(4);key(k,18);vm.sendKey('AltLeft',false);if(shift)vm.sendKey('ShiftLeft',false);frames(40)}
  frames(600);for(let i=0;i<4;i++)key('ArrowDown',28);snap('menu');key('Enter',22);snap('boot');frames(210);snap('dos');check('C:\\>');assert(!text(8).includes('List files'));
  const blank=Buffer.alloc(1474560,246);
  const dump=()=>Buffer.from(wasm.HEAPU8.subarray(vm.floppyGetImage(0),vm.floppyGetImage(0)+1474560));
  line('a:');line('format a:',260);check('Insert new disk');load(blank,(p,s)=>vm.floppyInsert(0,p,s,false,'blank.img'));key('Enter',310);check('(Y/N)');key('KeyY',590);check('Format completed');key('KeyN',90);cmd('cls');line('edit a.txt',590);snap('edit');console.log(text(8).trimEnd().slice(-195));send('abc');key('F2',670);snap('saved');key('Escape',170);line('type a.txt',350);check('\nabc');line('hex a.txt',430);snap('hex');console.log(text(8).trimEnd().slice(-177));check('61 62 63');vm.delete();
}
main().catch(e=>{console.error(e);process.exit(1)});
