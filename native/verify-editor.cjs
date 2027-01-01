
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
  const mode=process.argv[7]||'en',d=readFileSync(image),root=19*512;
  const fat=(b,i)=>(b.readUInt16LE(512+i+(i>>1))>>(4*(i&1)))&4095;
  function set(i,n){for(const base of [512,5120]){let p=base+i+(i>>1),a=d.readUInt16LE(p);d.writeUInt16LE(i&1?(a&15)|(n<<4):(a&61440)|n,p)}}
  const data=Buffer.concat(Array.from({length:64},(_,i)=>Buffer.concat([Buffer.from([0xd6,0xd0,0xce,0xc4]),Buffer.from(' line '+String(i).padStart(2,'0')+' test!\r\n')])));
  let idx=root;while(d[idx])idx+=32;let cl=2;while(fat(d,cl))cl++;
  d.write('LONG    TXT',idx);d[idx+11]=32;d.writeUInt16LE(cl,idx+26);d.writeUInt32LE(data.length,idx+28);data.copy(d,(cl+31)*512);
  for(let i=0;i*512<data.length;i++)set(cl+i,(i+1)*512<data.length?cl+i+1:4095);
  if(mode==='full')for(let i=2;i<=2848;i++)if(!fat(d,i))set(i,4095);
  const disk=()=>{const p=vm.floppyGetImage(0);return Buffer.from(wasm.HEAPU8.subarray(p,p+d.length))};
  function file(){let b=disk(),c=b.readUInt16LE(idx+26),a=[];assert(b.subarray(512,5120).equals(b.subarray(5120,9728)));while(c<4088){assert(c>=2&&a.length<20);a.push(b.subarray((c+31)*512,(c+32)*512));c=fat(b,c)}return Buffer.concat(a).subarray(0,b.readUInt32LE(idx+28))}
  load(d, (p,s)=>vm.floppyInsert(0,p,s,false,'yxdos.img'));
  frames(600);
  for (const code of ['ArrowRight','ArrowRight','Enter','Enter','ArrowRight','Enter'])
    key(code, code==='Enter'?250:30);
  frames(200);

  function cmd(s,wait=110){for(const c of s)key(c===' '?'Space':c==='.'?'Period':'Key'+c.toUpperCase());key('Enter',wait)}
  const screen=()=>Array.from({length:30},(_,i)=>rowText(wasm.HEAPU8,vm.getFramebufferPtr(),i,8)).filter(Boolean);
  function combo(m,k,n=120){vm.sendKey(m,true);frames(3);key(k,4);vm.sendKey(m,false);frames(n)}
  if(mode==='en'){
    cmd('edit a.txt',900);type('abc');frames(90);key('Home',40);key('Insert',40);key('KeyQ',40);key('End',40);key('Enter',50);type('def');frames(90);
    key('F1',170);assert(screen().join('|').includes('Keyboard help'),screen());key('Escape',170);
    combo('AltLeft','KeyF');assert(screen().join('|').includes('Save+Exit'));key('KeyX',330);cmd('type a.txt',200);assert(screen().join('|').includes('qbc|def'),screen());
    cmd('edit a.txt',900);key('Delete',50);key('Escape',60);key('Escape',60);assert(screen().includes('|bc'),screen());key('Escape',60);key('KeyN',140);cmd('type a.txt',180);assert(screen().join('|').includes('qbc|def'),screen());console.log('save, reopen, cancel, discard passed');
  }else if(mode==='full'){
    cmd('edit long.txt',1200);key('KeyA',120);key('F2',550);console.log(screen().slice(-2));assert(screen().join('|').includes('Disk full'));assert(file().equals(data));key('Space',90);key('Escape',90);key('KeyN',130);assert(disk().equals(d));console.log('full disk unchanged');
  }else{
    cmd('yxcdos',120);key('Enter',1700);cmd('edit long.txt',1200);const cn=()=>Array.from({length:15},(_,i)=>rowText(wasm.HEAPU8,vm.getFramebufferPtr(),i));console.log(cn());assert(cn()[0].startsWith('|中文'));
    combo('AltLeft','F2');type('ka');for(let i=0;i<180&&!cn()[14].includes('1卡');i++)frames(5);frames(45);assert(cn()[14].includes('1卡'),cn());key('Space',170);assert(cn()[0].startsWith('卡|中文'),cn());key('Backspace',140);combo('AltLeft','F10');assert(cn()[0].startsWith('|中文'),cn());key('PageDown',350);console.log(cn().slice(-3));assert(cn()[12].startsWith('|中文 line 13'));key('ArrowRight',130);key('Backspace',120);assert(cn()[12].startsWith('|文 line 13'),cn());key('F2',440);assert(file().equals(Buffer.concat([data.subarray(0,260),data.subarray(262)])),file().length);
    combo('ControlLeft','End',450);console.log(cn().slice(-3));assert.equal(cn()[12],'|');combo('ControlLeft','Home',400);assert(cn()[0].startsWith('|中文'));key('Escape',160);assert(cn().join('|').includes('A:\\>'));console.log('GB2312, page and save passed',data.length);
  }vm.delete();
}
main().catch(e=>{console.error(e);process.exit(1)});