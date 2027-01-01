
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
  let watch=false,blank=0,total=0;
  function frames(n){ while(n--){assert(vm.runFrame()>0,vm.getError());if(watch){total++;let a=vm.getFramebufferPtr()+224*256*4,ink=0;for(let y=0;y<16;y++)for(let x=0;x<32;x++)ink+=wasm.HEAPU8[a+4*(y*256+x)]>128;if(!ink)blank++;}}}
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

  let h=8;
  const screen=()=>Array.from({length:240/h},(_,i)=>rowText(wasm.HEAPU8,vm.getFramebufferPtr(),i,h)).join('\n').trimEnd();
  function expect(t){assert(screen().includes(t),t+'\n'+screen());console.log('OK',t)}
  function cmd(s,n=125){for(const c of s){let shift='*?:>+'.includes(c);if(shift)vm.sendKey('ShiftLeft',true);key(({' ':'Space','.':'Period','/':'Slash','?':'Slash',':':'Semicolon','>':'Period','+':'Equal','-':'Minus','*':'Digit8','\\':'Backslash'})[c]||(/\d/.test(c)?'Digit'+c:'Key'+c.toUpperCase()));if(shift)vm.sendKey('ShiftLeft',false)}key('Enter',n)}
  const dump=()=>{let p=vm.floppyGetImage(0);return Buffer.from(wasm.HEAPU8.subarray(p,p+1474560))};
  expect('YX-DOS 1.0');
  function alt(name){vm.sendKey('AltLeft',true);frames(3);key(name,42);vm.sendKey('AltLeft',false);frames(9)}
  cmd('bbgcdos /z3',1550);h=16;console.log(screen());expect('英文/数字');
  const row=i=>rowText(wasm.HEAPU8,vm.getFramebufferPtr(),i);
  alt('F2');expect('拼音');type('ka');frames(75);expect('1卡');key('Period',220);expect('1胩');key('Escape',50);
  alt('F3');type('aadk');frames(210);expect('1匿');key('Escape',50);alt('F4');expect('区位国标');for(const n of '5448')key('Digit'+n,22);expect('中');key('Backspace',40);
  alt('F9');frames(95);expect('符号');key('Escape',50);alt('F10');expect('英文');
  cmd('bbgcdos /u',145);h=8;expect('A:\\>');cmd('bbgcdos /z1',1600);h=16;console.log(screen());expect('『裕兴』中文DOS操作系统v1.0');expect('英文');
  cmd('bbgcdos /z2',1700);expect('『裕兴』中文DOS操作系统v1.0');cmd('bbgcdos /z4',2000);expect('『裕兴』中文DOS操作系统v1.0');
  vm.delete();
}
main().catch(e=>{console.error(e);process.exit(1)});