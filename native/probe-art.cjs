// Print ROM screen cells as ASCII art (deduplicated) so glyph shapes can be read directly.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { dirname, resolve } = require('node:path');
const [bundle, rom, image, model='yuxing98', ...keys] = process.argv.slice(2);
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
  load(readFileSync(rom),(p,s)=>vm.loadRomAsMachine(p,s,model));
  vm.powerOn();
  if(image!=='-') load(readFileSync(image),(p,s)=>vm.floppyInsert(0,p,s,false,'yxdos.img'));
  frames(600);
  for(const spec of keys){
    const [name,pause]=spec.split(':');
    if(/^\d+$/.test(name)) frames(+name); else key(name, pause?+pause:8);
  }
  const heap=wasm.HEAPU8, ptr=vm.getFramebufferPtr();
  const bit=(x,y)=>heap[ptr+(y*256+x)*4]>128?1:0;
  const seen=new Map();
  const cells=[];
  for(let row=0;row<15;row++) for(let col=0;col<32;col++){
    const rows=[];
    let ink=0;
    for(let y=0;y<16;y++){let s='';for(let x=0;x<8;x++){const b=bit(col*8+x,row*16+y);ink+=b;s+=b?'#':'.'}rows.push(s)}
    if(!ink) continue;
    const sig=rows.join('|');
    if(!seen.has(sig)) seen.set(sig,seen.size);
    cells.push({row,col,id:seen.get(sig),rows});
  }
  console.log('cells',cells.length,'distinct',seen.size);
  const firstUse=new Map();
  for(const c of cells) if(!firstUse.has(c.id)) firstUse.set(c.id,c);
  const ids=[...firstUse.keys()];
  for(let i=0;i<ids.length;i+=8){
    const group=ids.slice(i,i+8).map(id=>firstUse.get(id));
    console.log('--- glyphs',i,'..',i+group.length-1, group.map(g=>`#${g.id}@${g.row},${g.col}`).join(' '));
    for(let y=0;y<16;y++) console.log(group.map(g=>g.rows[y]).join(' '));
  }
  console.log('row map:', Array.from({length:15},(_,r)=>r+':'+cells.filter(c=>c.row===r).map(c=>'#'+c.id).join(' ')).filter(s=>!s.endsWith(':')).join('\n'));
  vm.delete();
}
main().catch(e=>{console.error(e);process.exit(1)});
