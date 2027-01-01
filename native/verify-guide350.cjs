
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
  line('help format',210);snap('enhelp');check('Volume label');line('date 02-29-2100');check('Invalid date');cmd('cls');line('a:');line('yxcdos /z4',1150);check('恐龙蛋',16);cmd('cls');line('dir /?',330);snap('help');check('子目录',16);line('time 25:00');check('无效时间',16);line('date');check('输入新日期',16);key('Enter',55);cmd('cls');line('help format',305);snap('cnhelp');check('生成裕兴系统盘',16);line('help qw');check('5448',16);line('c:');alt('F3');send('aadk');frames(130);check('1匿',16);key('Escape',50);alt('F10');cmd('cls');line('help edit',230);check('全屏编辑',16);line('qw',240);send('5448');frames(105);check('中',16);console.log('OK');vm.delete();
}
main().catch(e=>{console.error(e);process.exit(1)});
