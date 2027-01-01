const assert=require('node:assert/strict');const {readFileSync}=require('node:fs');const {dirname,resolve}=require('node:path');
const {rowText}=require('./screen-text.cjs');
const [bundle,rom,image,model='yuxing98']=process.argv.slice(2);
async function main(){const factory=(await import(require('node:url').pathToFileURL(resolve(bundle)))).default;const build=dirname(resolve(bundle));
const wasm=await factory({wasmBinary:readFileSync(resolve(build,'ember_wasm.wasm')),getPreloadedPackage:()=>Uint8Array.from(readFileSync(resolve(build,'ember_wasm.data'))).buffer});
const vm=new wasm.EmberWasm();let total=0;
function load(b,ins){const p=vm.allocBuffer(b.length);wasm.HEAPU8.set(b,p);try{assert.equal(ins(p,b.length),0,vm.getError())}finally{vm.freeBuffer(p)}}
function frames(n){while(n--){total++;assert(vm.runFrame()>0,vm.getError())}}
function key(c,p=6){assert.equal(vm.sendKey(c,true),0);frames(4);assert.equal(vm.sendKey(c,false),0);frames(p)}
function screen(){const s=vm.getFramebufferPtr();return Array.from({length:15},(_,r)=>rowText(wasm.HEAPU8,s,r)).join('\n')}
function type(t){for(const c of t)key('Key'+c.toUpperCase())}
try{
load(readFileSync(rom),(p,s)=>vm.loadRomAsMachine(p,s,model));vm.powerOn();
load(readFileSync(image),(p,s)=>vm.floppyInsert(0,p,s,false,'yxdos.img'));frames(600);
for(const c of ['ArrowRight','ArrowRight','Enter','Enter','ArrowRight','Enter'])key(c,c==='Enter'?250:30);
for(let i=0;i<1200&&!screen().includes('A:\\>');i+=120)frames(120);
console.log('prompt:',JSON.stringify(screen().split('\n')[0]));
type('type manual.txt');key('Enter',0);const t0=total;let marks=[],prev=-1;
for(let i=0;i<400;i++){frames(1);const ss=screen().split('\n');let n=0;for(const l of ss.slice(0,14))if(l.trim())n++;if(n!==prev){marks.push([total-t0,n]);prev=n}if(screen().includes('Press any key'))break}
console.log('frames',total-t0,'marks',JSON.stringify(marks.slice(0,40)));
}finally{vm.delete()}}
main().catch(e=>{console.error(e);process.exit(1)});
