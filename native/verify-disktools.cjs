
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { dirname, resolve } = require('node:path');
const { rowText } = require('./screen-text.cjs');
const [bundle, rom, image, , model='yuxing'] = process.argv.slice(2);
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
  function frames(n){while(n--)assert(vm.runFrame()>0,vm.getError());}
  function key(name, pause=6){
    assert.equal(vm.sendKey(name,true),0,vm.getError()); frames(5);
    assert.equal(vm.sendKey(name,false),0,vm.getError()); frames(pause);
  }
  load(readFileSync(rom), (p,s)=>vm.loadRomAsMachine(p,s,model));
  vm.powerOn();
  load(readFileSync(image), (p,s)=>vm.floppyInsert(0,p,s,false,'yxdos.img'));
  frames(600);
  for (const code of ['ArrowRight','ArrowRight','Enter','Enter','ArrowRight','Enter'])
    key(code, code==='Enter'?250:30);
  frames(200);

  const h=8;
  const screen=()=>Array.from({length:240/h},(_,i)=>rowText(wasm.HEAPU8,vm.getFramebufferPtr(),i,h)).join('\n').trimEnd();
  function expect(t){assert(screen().includes(t),t+'\n'+screen());console.log('OK',t)}
  function cmd(s,n=125){for(const c of s){let shift='*?:>+'.includes(c);if(shift)vm.sendKey('ShiftLeft',true);key(({' ':'Space','.':'Period','/':'Slash','?':'Slash',':':'Semicolon','>':'Period','+':'Equal','-':'Minus','*':'Digit8','\\':'Backslash'})[c]||(/\d/.test(c)?'Digit'+c:'Key'+c.toUpperCase()));if(shift)vm.sendKey('ShiftLeft',false)}key('Enter',n)}
  const dump=()=>{let p=vm.floppyGetImage(0);return Buffer.from(wasm.HEAPU8.subarray(p,p+1474560))};
  const source=readFileSync(image),blank=Buffer.alloc(source.length,246);
  function swap(d,ro=false){vm.floppyEject(0);load(d,(p,s)=>vm.floppyInsert(0,p,s,ro,'test.img'));frames(2)}
  function see(t){for(let i=0;i<150;i++){if((t==='S=read'||t.startsWith('D=')||t==='Y=yes'?screen().replace(/_$/,'').trimEnd().split('\n').at(-1).includes(t):screen().split('\n').slice(-3).join('\n').includes(t))){frames(4);return}frames(14)}throw Error(t+' missing\n'+screen())}
  function ready(t){see(t);frames(70);assert(screen().includes(t),screen());assert(/A:\\>_?$/.test(screen()),screen());console.log(t)}
  function launch(c){swap(source);cmd(c,220);see(c==='format'?'D=check':'S=read')}
  function confirm(d){swap(d);key('KeyD');see('Y=yes')}
  if(process.argv[7]==='guards'){
    launch('format');confirm(blank);swap(blank,true);key('KeyY');ready('Disk I/O');assert(dump().equals(blank));
    launch('diskcopy');key('KeyS');see('D=check');confirm(blank);key('KeyY');see('S=read');const old=dump();
    swap(source,true);key('KeyS');see('D=write');const bad=Buffer.from(old);bad[8]^=1;swap(bad);key('KeyD');ready('Wrong disk');assert(dump().equals(bad));
    launch('diskcopy');key('KeyS');see('D=check');confirm(blank);key('KeyY');see('S=read');const wrong=Buffer.from(source);wrong[9728]^=1;swap(wrong);key('KeyS');ready('Wrong disk');assert(dump().equals(wrong));console.log('write protect and partial-copy guards passed');
  }else if(process.argv[7]==='copy'){
    launch('diskcopy');let dst=Buffer.alloc(source.length);
    for(let i=0;i<120;i++){
      swap(source,true);key('KeyS');see(i?'D=write':'D=check');assert(dump().equals(source));
      if(!i){confirm(dst);key('KeyY')}else{swap(dst);key('KeyD')}
      if(i===119)ready('DISKCOPY verified');else see('S=read');dst=dump();
      const stop=(i+1)*24*512;
      assert(dst.subarray(512,stop).equals(source.subarray(512,stop)),`chunk ${i} ${screen()}`);
      if(i<119)assert.equal(dst.readUInt16LE(8),stop/512);
      if(i%10===0)console.log('verified sectors through',stop/512-1);
    }
    assert(dst.equals(source));console.log('COPY byte match',dst.length);
  } else {
    launch('format');key('KeyD');ready('Wrong disk');assert(dump().equals(source));
    launch('format');confirm(blank);key('KeyN');ready('Cancelled');assert(dump().equals(blank));
    launch('format');confirm(blank);swap(source);key('KeyY');ready('Wrong disk');assert(dump().equals(source));
    launch('format');confirm(blank);key('KeyY');ready('FORMAT verified');let d=dump();
    assert.equal(d.readUInt16LE(510),43605);assert(d.subarray(11,36).equals(source.subarray(11,36)));
    let fat=Buffer.alloc(4608);fat.set([240,255,255]);assert(d.subarray(512,5120).equals(fat));assert(d.subarray(5120,9728).equals(fat));assert(d.subarray(9728,16896).equals(Buffer.alloc(7168)));assert(d.subarray(16896).equals(blank.subarray(16896)));
    launch('diskcopy');key('Escape');ready('Cancelled');assert(dump().equals(source));
    launch('diskcopy');swap(blank);key('KeyS');ready('Wrong disk');assert(dump().equals(blank));
    launch('diskcopy');key('KeyS');see('D=check');key('KeyD');ready('Wrong disk');assert(dump().equals(source));console.log('FORMAT + target guards passed');
  }
  vm.delete();
}
main().catch(e=>{console.error(e);process.exit(1)});
