// Boot YX-DOS, swap in another floppy, run a program, then dump screen cells as art.
const assert = require('node:assert/strict');
const { readFileSync, writeFileSync } = require('node:fs');
const { dirname, resolve } = require('node:path');
const { rowText } = require('./screen-text.cjs');
const [bundle, rom, dosImage, secondImage, command, outPng, model='yuxing98'] = process.argv.slice(2);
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
  const KEY={'.':'Period',' ':'Space','/':'Slash','\\':'Backslash','-':'Minus','_':'Minus'};
  function type(text){for(const c of text){
    let n=KEY[c]||('Key'+c.toUpperCase());
    if(c==='_'){vm.sendKey('ShiftLeft',true);frames(3);key('Minus');vm.sendKey('ShiftLeft',false);frames(3);continue}
    key(n);}}
  function text(){const p=vm.getFramebufferPtr();return Array.from({length:15},(_,i)=>rowText(wasm.HEAPU8,p,i))}
  load(readFileSync(rom),(p,s)=>vm.loadRomAsMachine(p,s,model));
  vm.powerOn();
  load(readFileSync(dosImage),(p,s)=>vm.floppyInsert(0,p,s,false,'yxdos.img'));
  frames(600);
  for(const code of ['ArrowRight','ArrowRight','Enter','Enter','ArrowRight','Enter']) key(code, code==='Enter'?250:30);
  frames(200);
  console.log('dos boot:', text().filter(Boolean).slice(0,3));
  load(readFileSync(secondImage),(p,s)=>vm.floppyInsert(0,p,s,false,'second.img'));
  frames(120);
  type('dir');key('Enter',600);
  console.log('dir after swap:\n'+text().filter(Boolean).join('\n'));
  type(command);key('Enter',900);frames(600);
  console.log('after run:\n'+text().filter(Boolean).join('\n'));
  const heap=wasm.HEAPU8, ptr=vm.getFramebufferPtr();
  if(outPng && outPng!=='-'){
    const zlib=require('node:zlib');
    function crc32(buf){let c,crc=~0;for(let n=0;n<buf.length;n++){c=(crc^buf[n])&0xff;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;crc=(crc>>>8)^c}return ~crc>>>0}
    function chunk(t,d){const l=Buffer.alloc(4);l.writeUInt32BE(d.length);const td=Buffer.concat([Buffer.from(t),d]);const c=Buffer.alloc(4);c.writeUInt32BE(crc32(td));return Buffer.concat([l,td,c])}
    const S=3,W=256,H=240,raw=Buffer.alloc((W*S*3+1)*H*S);
    for(let y=0;y<H*S;y++){raw[y*(W*S*3+1)]=0;for(let x=0;x<W*S;x++){const o=ptr+((y/S|0)*W+(x/S|0))*4,d=y*(W*S*3+1)+1+x*3;raw[d]=heap[o];raw[d+1]=heap[o+1];raw[d+2]=heap[o+2]}}
    const ih=Buffer.alloc(13);ih.writeUInt32BE(W*S,0);ih.writeUInt32BE(H*S,4);ih[8]=8;ih[9]=2;
    writeFileSync(outPng,Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ih),chunk('IDAT',zlib.deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]));
    console.log('png',outPng);
  }
  const bit=(x,y)=>heap[ptr+(y*256+x)*4]>128?1:0;
  const seen=new Map(), cells=[];
  for(let row=0;row<15;row++) for(let col=0;col<32;col++){
    const rows=[];let ink=0;
    for(let y=0;y<16;y++){let s='';for(let x=0;x<8;x++){const b=bit(col*8+x,row*16+y);ink+=b;s+=b?'#':'.'}rows.push(s)}
    if(!ink) continue;
    const sig=rows.join('|'); if(!seen.has(sig)) seen.set(sig,seen.size);
    cells.push({row,col,id:seen.get(sig),rows});
  }
  console.log('cells',cells.length,'distinct',seen.size);
  console.log('row map:\n'+Array.from({length:15},(_,r)=>cells.some(c=>c.row===r)?r+': '+cells.filter(c=>c.row===r).map(c=>'#'+c.id).join(' '):null).filter(Boolean).join('\n'));
  const first=new Map(); for(const c of cells) if(!first.has(c.id)) first.set(c.id,c);
  const ids=[...first.keys()];
  for(let i=0;i<ids.length;i+=8){
    const g=ids.slice(i,i+8).map(id=>first.get(id));
    console.log('--- glyphs',i,'..',i+g.length-1,g.map(x=>`#${x.id}@${x.row},${x.col}`).join(' '));
    for(let y=0;y<16;y++) console.log(g.map(x=>x.rows[y]).join(' '));
  }
  vm.delete();
}
main().catch(e=>{console.error(e);process.exit(1)});
