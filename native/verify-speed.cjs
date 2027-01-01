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

    // TYPE README.TXT —— 输出约 3 行文字
    type('type readme.txt'); key('Enter', 0);
    const t0 = total;
    let done = 0;
    for (let i = 0; i < 400; i++) {
      frames(10);
      if (screen().includes('A:\\>')) { done = total - t0; break; }
    }
    console.log('TYPE README.TXT 用时(帧):', done, ' ≈', (done / 60).toFixed(2), '秒');
    console.log(screen());

    // 连续输出：MANUAL.TXT 较长
    type('type manual.txt'); key('Enter', 0);
    const t1 = total;
    let d2 = 0, chars = 0, prev=0;
    for (let i = 0; i < 900; i++) {
      frames(10);
      const s = screen().replace(/\s/g,'');
      chars = s.length;
      if (s.includes('Pressanykeytocontinue')) { d2 = total - t1; break; }
      if (s.includes('A:\\>') && i > 5) { d2 = total - t1; break; }
    }
    console.log('TYPE MANUAL.TXT 到暂停提示用时(帧):', d2, ' ≈', (d2 / 60).toFixed(2), '秒');
    console.log(screen());
  } finally { vm.delete(); }
}
main().catch(e => { console.error(e); process.exit(1); });
