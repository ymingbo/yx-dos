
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

  console.log('fps',vm.getFps());
  for(const h of [8,16]){
    if(h===16){cmd('yxcdos',120);key('Enter',1600);baseline=bottom();assert(rowText(wasm.HEAPU8,vm.getFramebufferPtr(),14).includes('英文'))}
    const n=h===8?30:14, row=i=>rowText(wasm.HEAPU8,vm.getFramebufferPtr(),i,h);
    const text='abcdefghijklmnopqrstuvw';
    type('echo');key('Space');type(text);frames(12);
    const pos=Array.from({length:n},(_,i)=>row(i)).findIndex(s=>s.toLowerCase().includes('echo '));assert(pos>=0&&pos<n-2);
    vm.sendKey('Enter',true);let lengths=[];
    for(let i=1;i<=30;i++){frames(1);if(i===4)vm.sendKey('Enter',false);
      const s=row(pos+1);lengths.push(s.length);
      if(s.toLowerCase()===text)break;
    }
    assert.equal(row(pos+1).toLowerCase(),text);console.log(h,lengths);vm.sendKey('Enter',false);frames(35);assert.equal(changed,0);
  }vm.delete();
}
main().catch(e=>{console.error(e);process.exit(1)});