// 量化输出速度：从发出 TYPE 命令到输出完成用了多少帧
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { dirname, resolve } = require('node:path');

const [bundle, rom, image, model = 'yuxing98'] = process.argv.slice(2);

const { rowText } = require('./screen-text.cjs');

async function main() {
  const factory = (await import(require('node:url').pathToFileURL(resolve(bundle)))).default;
  const build = dirname(resolve(bundle));
  const wasm = await factory({
    wasmBinary: readFileSync(resolve(build, 'ember_wasm.wasm')),
    getPreloadedPackage: () => Uint8Array.from(readFileSync(resolve(build, 'ember_wasm.data'))).buffer,
  });
  const vm = new wasm.EmberWasm();
  let total = 0;
  function load(bytes, insert) {
    const ptr = vm.allocBuffer(bytes.length);
    wasm.HEAPU8.set(bytes, ptr);
    try { assert.equal(insert(ptr, bytes.length), 0, vm.getError()); }
    finally { vm.freeBuffer(ptr); }
  }
  function frames(n) { while (n--) { total++; assert(vm.runFrame() > 0, vm.getError()); } }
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
    load(readFileSync(rom), (ptr, size) => vm.loadRomAsMachine(ptr, size, model));
    vm.powerOn();
    load(readFileSync(image), (ptr, size) => vm.floppyInsert(0, ptr, size, false, 'yxdos.img'));
    frames(600);
    for (const code of ['ArrowRight', 'ArrowRight', 'Enter', 'Enter', 'ArrowRight', 'Enter'])
      key(code, code === 'Enter' ? 250 : 30);
    for (let i = 0; i < 1200 && !screen().includes('A:\\>'); i += 120) frames(120);


    function lineCount(){return screen().split('\n').filter(l=>l.length).length}
    function countNonblank(n){let k=0;for(let r=0;r<n;r++){if(screen().split('\n')[r].trim())k++}return k}
    for(let rep=0;rep<3;rep++){
      type('type manual.txt'); key('Enter', 0);
      const t0 = total; let marks=[]; let prev=-1;
      for(let i=0;i<600;i++){
        frames(1);
        const s=screen();
        const nl=countNonblank(15);
        if(nl!==prev){marks.push([total-t0,nl]);prev=nl}
        if(s.includes('Press any key')||s.includes('A:\\>')&&i>30)break;
      }
      console.log('RUN',rep,'frames',total-t0,'line-transitions',JSON.stringify(marks.slice(0,30)));
    }
    console.log(screen());
  } finally { vm.delete(); }
}
main().catch(e => { console.error(e); process.exit(1); });
