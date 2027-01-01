const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { dirname, resolve } = require('node:path');

const { rowText } = require('./screen-text.cjs');

const [bundle, rom, image, model = 'yuxing98'] = process.argv.slice(2);

async function main() {
  const factory = (await import(require('node:url').pathToFileURL(resolve(bundle)))).default;
  const build = dirname(resolve(bundle));
  const wasm = await factory({
    wasmBinary: readFileSync(resolve(build, 'ember_wasm.wasm')),
    getPreloadedPackage: () => Uint8Array.from(readFileSync(resolve(build, 'ember_wasm.data'))).buffer,
  });
  const vm = new wasm.EmberWasm();
  let total = 0, stage='',ref,stats={};
  function sample(){const a=vm.getFramebufferPtr(),b=Buffer.from(wasm.HEAPU8.buffer,a,256*240*4);let count=0,diff=0;for(let i=0;i<b.length;i+=4){if(b[i]>128)count++;if(ref&&b[i]!=ref[i])diff++}
  const st=stats[stage]??={frames:0,blank:0,max:-1};st.frames++;if(!count)st.blank++; if(diff>st.max){st.max=diff;require('fs').writeFileSync(image+stage,b)} }

  function load(bytes, insert) {
    const ptr = vm.allocBuffer(bytes.length);
    wasm.HEAPU8.set(bytes, ptr);
    try { assert.equal(insert(ptr, bytes.length), 0, vm.getError()); }
    finally { vm.freeBuffer(ptr); }
  }
  function frames(n) { while (n--) { total++; assert(vm.runFrame() > 0, vm.getError()); if(stage) sample(); } }
  function key(code, pause = 6) {
    assert.equal(vm.sendKey(code, true), 0, vm.getError());
    frames(5);
    assert.equal(vm.sendKey(code, false), 0, vm.getError());
    frames(pause);
  }
  function screen() {
    const start = vm.getFramebufferPtr(), heap = wasm.HEAPU8;
    return Array.from({length: 15}, (_, row) => rowText(heap, start, row)).join('\n');
  }
  function rawRow(row) {
    const start = vm.getFramebufferPtr(), heap = wasm.HEAPU8;
    const cols = [];
    for (let col = 0; col < 32; col++) {
      const bits = [];
      for (let y = 0; y < 16; y++) {
        const page = row * 2 + (y >= 8 ? 1 : 0);
        const line = page * 8 + (y % 8);
        let b = 0;
        for (let x = 0; x < 8; x++)
          if (heap[start + (256 * line + col * 8 + x) * 4] > 128) b |= 128 >> x;
        bits.push(b);
      }
      cols.push(bits);
    }
    return cols;
  }
  function start(bytes) {
    load(readFileSync(rom), (ptr, size) => vm.loadRomAsMachine(ptr, size, model));
    vm.powerOn();
    load(bytes, (ptr, size) => vm.floppyInsert(0, ptr, size, false, 'yxdos.img'));
    frames(600);
    for (const code of ['ArrowRight', 'ArrowRight', 'Enter', 'Enter', 'ArrowRight', 'Enter'])
      key(code, code === 'Enter' ? 250 : 30);
  }
  function type(text) {
    for (const c of text) {
      if (c === ' ') { key('Space'); continue; }
      if (c === '.') { key('Period'); continue; }
      if (c === '\\') { key('Backslash'); continue; }
      if (c === '/') { key('Slash'); continue; }
      key('Key' + c.toUpperCase());
    }
  }
  try {
    start(readFileSync(image));
    for (let i = 0; i < 1200 && !screen().includes('A:\\>'); i += 120) frames(120);
    assert(screen().includes('A:\\>'), screen().slice(-200));
    const ptr=vm.allocBuffer(2),addr=parseInt(process.env.IO,16);
    function io(){vm.readMemory(addr,2,ptr);return wasm.HEAPU8[ptr]+256*wasm.HEAPU8[ptr+1]}
    let last=io();function report(name){let now=io();console.log(name,(now-last)&65535,screen().split('\n').at(-1));last=now}
    type('ver');key('Enter',90);report('ver');type('yxcdos');key('Enter',120);key('Enter',2000);report('font');let w=process.env.WB;type(w?'wubi':'pinyin');key('Enter',600);report('start');
    for(let word of (w?['zzzy','zzzy','aadk']:['zhong','zhong','ai'])){type(word);frames(40);report('type');key('Space',0);let i=0;while(i<16000&&!screen().split('\n').at(-1).includes('1:')){frames(20);i+=20}frames(100);report(word);if(!w&&word=='zhong'){key('Period',100);report('page')}key('Digit1',120);report('pick')}
    console.log(screen());
  } finally {vm.delete()}
} main().catch(e=>{console.error(e);process.exit(1)});