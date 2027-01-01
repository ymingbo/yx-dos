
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

  function cmd(s,wait=110){for(const c of s)key(c===' '?'Space':c==='.'?'Period':'Key'+c.toUpperCase());key('Enter',wait)}
  const screen=()=>Array.from({length:30},(_,i)=>rowText(wasm.HEAPU8,vm.getFramebufferPtr(),i,8)).filter(Boolean);
  if(!image.includes('before')){
    cmd('ledit a.txt');cmd('one');cmd('two');cmd('.s',250);cmd('ledit a.txt');cmd('.r');cmd('three');cmd('.s',250);cmd('ledit a.txt');cmd('.d');cmd('.q');cmd('type a.txt');console.log(screen());assert(screen().join('|').includes('three|two'));
    const ptr=vm.floppyGetImage(0),disk=Buffer.from(wasm.HEAPU8.subarray(ptr,ptr+1474560)),before=readFileSync(image);
    assert(disk.subarray(512,5120).equals(disk.subarray(5120,9728)));
    const fat=(d,i)=>(d.readUInt16LE(512+i+(i>>1))>>(i%2?4:0))&4095;
    const delta=[];for(let i=2;i<=2848;i++)if(fat(disk,i)!==fat(before,i))delta.push(i);
    console.log('Changed clusters',delta);assert.equal(delta.length,1);assert.equal(fat(before,delta[0]),0);assert.equal(fat(disk,delta[0]),4095);
    cmd('dir');cmd('dir');console.log(screen().slice(-5));assert(screen().length>=26);cmd('bbgcdos',1500);
  }else cmd('yxcdos',120);key('Enter',1500);
  cmd('pinyin',320);watch=true;type('ka');const bar=()=>rowText(wasm.HEAPU8,vm.getFramebufferPtr(),14);function until(t){let i=0;for(;i<1000&&!bar().includes(t);i++)frames(1);console.log(t,i,bar());assert(bar().includes(t));frames(12)}until('4咔5咯>');key('Period',40);until('2佧');key('Backspace',40);key('Escape',40);for(let i=0;i<180&&bar()!=='拼音';i++)frames(5);watch=false;console.log({total,blank,bar:rowText(wasm.HEAPU8,vm.getFramebufferPtr(),14)});if(!image.includes('before')){assert.equal(blank,0);assert.equal(rowText(wasm.HEAPU8,vm.getFramebufferPtr(),14),'拼音')}vm.delete();
}
main().catch(e=>{console.error(e);process.exit(1)});