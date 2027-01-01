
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
  let baseline,total=0,changed=0,blank=0;
  const bottom=()=>{let p=vm.getFramebufferPtr()+224*256*4;return Buffer.from(wasm.HEAPU8.subarray(p,p+16*256*4))};
  function frames(n){while(n--){assert(vm.runFrame()>0);if(baseline){let b=bottom();total++;if(!baseline.equals(b))changed++;if(!b.some((v,i)=>i%4===0&&v>128))blank++}}}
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
  cmd('yxcdos',120);key('Enter',1550);frames(40);
  const row=i=>rowText(wasm.HEAPU8,vm.getFramebufferPtr(),i);
  console.log(row(14));assert(row(14).includes('英文'));
  baseline=bottom();cmd('dir',600);cmd('dir',600);cmd('ver',90);
  console.log({total,changed,blank},Array.from({length:15},(_,i)=>row(i)));assert(row(14).includes('英文'));const listing=Array.from({length:10},(_,i)=>row(i));const disk=readFileSync(image),names=[];for(let p=19*512;disk[p];p+=32)if(!(disk[p+11]&30))names.push(disk.toString('ascii',p,p+8).trim());assert.deepEqual(listing.slice(0,9).map(l=>l.split(/\s+/)[0]),names.slice(-9));assert(row(12).includes('裕兴'));assert.equal(changed,0);
  baseline=null;cmd('pinyin',360);assert(row(14).includes('拼音'));
  baseline=bottom();total=changed=blank=0;
  for(let i=0;i<18;i++)key('Enter',35);
  console.log({total,changed,blank,bar:row(14),prompt:row(13)});
  assert(row(14).includes('拼音'));assert(row(13).startsWith('A:'));assert.equal(changed,0);vm.delete();
}
main().catch(e=>{console.error(e);process.exit(1)});