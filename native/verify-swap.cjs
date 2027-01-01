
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
  cmd('yxcdos',120);key('Enter',1450);h=16;
  for(const name of ['GBASIC.IMG','dos启动盘.IMG','000.IMG']){
    const d=readFileSync(resolve(ref,name));swap(d);cmd('cls',55);cmd('dir',name==='000.IMG'?2600:450);
    const count=results[name].free.toLocaleString('en-US');console.log(name,screen());assert(screen().includes(count));
    cmd('free',230);assert(screen().split(count).length>=3);
    const list=Object.values(results[name].files);
    assert(screen().includes(list.length+' 个文件'));
    assert(screen().includes(list.reduce((n,f)=>n+f.size,0).toLocaleString('en-US')+' 字节'));
    if(name==='GBASIC.IMG'){cmd('cd aaa');cmd('cd');console.log(screen());assert(screen().trim().split('半角')[0].trim().includes('A:\\AAA>cd'));assert(screen().includes('A:\\AAA\n'))}
    if(name==='dos启动盘.IMG')assert(screen().includes('A:\\>'));
    if(name==='000.IMG'){
      cmd('type edit.hlp',920);console.log(screen());assert(screen().includes('显示帮助文件'));
    }
    unchanged(d);
  }
  swap(readFileSync(image));cmd('dir',650);assert(screen().includes('YXCDOS'));cmd('pinyin',250);type('ka');frames(60);console.log(screen());assert(screen().includes('1卡'));vm.delete();
}
main().catch(e=>{console.error(e);process.exit(1)});