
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
  function file(name){let d=dump();assert(d.subarray(512,5120).equals(d.subarray(5120,9728)));for(let i=9728;i<16896&&d[i];i+=32){if(d.toString('ascii',i,i+11)!==name||d[i]===229)continue;let cl=d.readUInt16LE(i+26),n=d.readUInt32LE(i+28),b=[];while(n){assert(cl>=2&&cl<2849);let k=Math.min(n,512);b.push(d.subarray((cl+31)*512,(cl+31)*512+k));n-=k;cl=d.readUInt16LE(512+cl+(cl>>1))>>(cl%2?4:0)&4095}return Buffer.concat(b)}}
  cmd('dir /a:h /b',430);console.log(screen());expect('CCLIB16');expect('YXDOS.SYS');
  cmd('dir /on /b',520);console.log(screen());expect('AUTOEXEC.BAT\nDEMO.COM\nDISKCOPY.COM\nEDIT.COM\nFORMAT.COM\nHEX.COM');
  cmd('dir /o:-s /b',520);expect('WUBI86.DAT\nPINYIN.DAT');
  cmd('md docs',440);cmd('copy readme.txt docs',680);cmd('dir /ad /b',350);expect('DOCS');cmd('dir *.txt /s /b',620);console.log(screen());expect('A:\\DOCS\\README.TXT');
  cmd('dir /ogn /b >list.txt',950);console.log(screen());assert(file('LIST    TXT').toString().startsWith('DOCS\r\nAUTOEXEC.BAT'));
  cmd('copy readme.txt + manual.txt both.txt',1200);console.log(screen());assert.deepEqual(file('BOTH    TXT'),Buffer.concat([file('README  TXT'),file('MANUAL  TXT')]));
  cmd('copy /y readme.txt+no.txt both.txt',510);assert.deepEqual(file('BOTH    TXT'),Buffer.concat([file('README  TXT'),file('MANUAL  TXT')]));
  cmd('del both.txt /p',210);expect('BOTH.TXT (Y/N)?');key('KeyN',120);assert(file('BOTH    TXT'));
  cmd('del /p both.txt',210);key('KeyY',500);console.log(screen());assert(!file('BOTH    TXT'));console.log('merge, rollback and DEL /P OK');
  vm.delete();
}
main().catch(e=>{console.error(e);process.exit(1)});