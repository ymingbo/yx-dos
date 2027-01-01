// Dump emulator frames as PNG so ROM screens can be inspected.
const assert = require('node:assert/strict');
const { readFileSync, writeFileSync } = require('node:fs');
const { dirname, resolve } = require('node:path');
const zlib = require('node:zlib');
const [bundle, rom, image, outPrefix, model='yuxing98'] = process.argv.slice(2);
function crc32(buf){let c, crc=~0;for(let n=0;n<buf.length;n++){c=(crc^buf[n])&0xff;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;crc=(crc>>>8)^c}return ~crc>>>0}
function chunk(type,data){const len=Buffer.alloc(4);len.writeUInt32BE(data.length);const td=Buffer.concat([Buffer.from(type),data]);const crc=Buffer.alloc(4);crc.writeUInt32BE(crc32(td));return Buffer.concat([len,td,crc])}
function png(heap,ptr,W,H,scale=2){
  const raw=Buffer.alloc((W*scale*3+1)*H*scale);
  for(let y=0;y<H*scale;y++){
    raw[y*(W*scale*3+1)]=0;
    for(let x=0;x<W*scale;x++){
      const sx=x/scale|0, sy=y/scale|0, o=ptr+(sy*W+sx)*4, d=y*(W*scale*3+1)+1+x*3;
      raw[d]=heap[o];raw[d+1]=heap[o+1];raw[d+2]=heap[o+2];
    }
  }
  const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(W*scale,0);ihdr.writeUInt32BE(H*scale,4);ihdr[8]=8;ihdr[9]=2;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ihdr),chunk('IDAT',zlib.deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
}
async function main(){
  const factory=(await import(require('node:url').pathToFileURL(resolve(bundle)))).default;
  const build=dirname(resolve(bundle));
  const wasm=await factory({wasmBinary:readFileSync(resolve(build,'ember_wasm.wasm')),
    getPreloadedPackage:()=>Uint8Array.from(readFileSync(resolve(build,'ember_wasm.data'))).buffer});
  const vm=new wasm.EmberWasm();
  function load(bytes,insert){const ptr=vm.allocBuffer(bytes.length);wasm.HEAPU8.set(bytes,ptr);
    try{assert.equal(insert(ptr,bytes.length),0,vm.getError())}finally{vm.freeBuffer(ptr)}}
  function frames(n){while(n--)assert(vm.runFrame()>0,vm.getError())}
  function key(name,pause=8){assert.equal(vm.sendKey(name,true),0,vm.getError());frames(6);
    assert.equal(vm.sendKey(name,false),0,vm.getError());frames(pause)}
  function shot(tag){writeFileSync(`${outPrefix}-${tag}.png`,png(wasm.HEAPU8,vm.getFramebufferPtr(),256,240));
    console.log('shot',tag)}
  load(readFileSync(rom),(p,s)=>vm.loadRomAsMachine(p,s,model));
  vm.powerOn();
  load(readFileSync(image),(p,s)=>vm.floppyInsert(0,p,s,false,'yxdos.img'));
  frames(600);shot('01-boot');
  frames(400);shot('02-boot');
  vm.delete();
}
main().catch(e=>{console.error(e);process.exit(1)});
