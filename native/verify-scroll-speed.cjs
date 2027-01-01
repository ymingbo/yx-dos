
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
    function time(command,limit){
      type(command);frames(15);
      const snap=()=>Buffer.from(wasm.HEAPU8.subarray(vm.getFramebufferPtr(),vm.getFramebufferPtr()+n*h*1024));
      let old=snap(),events=[],end=0,departed=false;
      assert.equal(vm.sendKey('Enter',true),0);
      for(let i=1;i<=limit;i++){
        frames(1);if(i===4)vm.sendKey('Enter',false);
        let b=snap(),diff=[];
        for(let j=0;j<n;j++)if(!b.subarray(j*h*1024,(j+1)*h*1024).equals(old.subarray(j*h*1024,(j+1)*h*1024)))diff.push(j);
        if(diff.length) events.push([i,diff]);old=b;
        if(!/^A:\\>_?$/.test(row(n-1)))departed=true;
        if(departed&&/^A:\\>_?$/.test(row(n-1))&&events.some(e=>e[1].includes(0))){end=i;break}
      }
      console.log(h,command,end,command===''?JSON.stringify(events.slice(0,12)):events.length);
      if(end<4)vm.sendKey('Enter',false);frames(45); console.log(Array.from({length:n},(_,i)=>row(i)).join('|'));
      if(command==='dir')assert(end);assert.equal(changed,0);
    }
    cmd('dir',490);cmd('dir',490);time('dir',650);time('',90);
  }vm.delete();
}
main().catch(e=>{console.error(e);process.exit(1)});