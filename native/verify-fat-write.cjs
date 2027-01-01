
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

  const ref=resolve(__dirname,'../../famiclone-master/reference/floppy-images/bbg');
  const results=JSON.parse(readFileSync(resolve(__dirname,'build/bbg-reference.json')));
  function cmd(s,n=150){for(const c of s){if(c==='>')vm.sendKey('ShiftLeft',true);key(({' ':'Space','.':'Period','>':'Period','/':'Slash'})[c]||'Key'+c.toUpperCase());if(c==='>')vm.sendKey('ShiftLeft',false)}key('Enter',n)}
  let h=8;
  const screen=()=>Array.from({length:240/h},(_,i)=>rowText(wasm.HEAPU8,vm.getFramebufferPtr(),i,h)).join('\n');
  function swap(d){vm.floppyEject(0);load(d,(p,s)=>vm.floppyInsert(0,p,s,false,'data.img'));frames(20)}
  function unchanged(d){let p=vm.floppyGetImage(0);assert(p);assert(d.equals(Buffer.from(wasm.HEAPU8.subarray(p,p+d.length))));assert(!vm.floppyModified(0))}
  const dump=()=>{const p=vm.floppyGetImage(0);assert(p);return Buffer.from(wasm.HEAPU8.subarray(p,p+1474560))};
  const d=readFileSync(resolve(ref,'000.IMG'));swap(d);
  function expect(x){console.log(screen().trim().split('\n').slice(-5));assert(screen().includes(x),x)}
  cmd('copy edit.cmd test.bin',950);for(let n=0;n<90&&!screen().includes('copied')&&!screen().includes('error');n++)frames(40);expect('1 file(s) copied');
  cmd('ren test.bin saved.bin',330);cmd('md work',400);cmd('cd work');cmd('echo hello>note.txt',400);cmd('type note.txt',240);expect('hello\n');
  const disk=dump();assert(disk.subarray(512,2048).equals(disk.subarray(2048,3584)));writeFileSync(resolve(__dirname,'build/saved-bbg.img'),disk);swap(disk);
  cmd('cd',150);cmd('type note.txt',220);expect('hello\n');cmd('del note.txt',420);cmd('cd..');cmd('rd work',420);cmd('del saved.bin',600);cmd('free',260);expect('143,360 bytes free');
  const end=dump();assert(end.subarray(512,3584).equals(d.subarray(512,3584)));console.log('FAT restored');vm.delete();
}
main().catch(e=>{console.error(e);process.exit(1)});