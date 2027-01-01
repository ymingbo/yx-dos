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
  function key(code, pause = 25) {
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
    type('yxcdos'); key('Enter',120);key('Enter'); frames(2000);
    console.log('--- after yxcdos ---\n' + screen());
    type('pinyin'); key('Enter'); frames(600);
    type('zhon');
    key('Backspace');       // 删掉 n → zho
    key('Backspace');       // 再删 o → zh
    type('ong');            // 重打 → zhong
    console.log('after backspace test\n' + screen());
    console.log('before space frames=' + total);
    key('Space', 0);
    const before = total;
    let seen = false;
    for (let i = 0; i < 400; i++) {
      frames(100);
      const s = screen();
      if (s.includes('1:')) { seen = true; console.log('RESULT after ' + (total - before) + ' frames'); break; }
    }
    console.log('--- screen ---\n' + screen());
    if (!seen) { console.log('NO RESULT within 40000 frames'); return; }
    const preDump = { rows: [] };
    for (let r = 0; r < 15; r++) preDump.rows.push(rawRow(r));
    require('node:fs').writeFileSync('/tmp/pre-screen.json', JSON.stringify(preDump));
    key('Digit1', 0);
    let picked = false;
    for (let i = 0; i < 400; i++) {
      frames(100);
      const s = screen();
      const status = s.split('\n').pop() || '';
      const bodyRows = s.split('\n').slice(2, -1).filter(r => r.trim().length > 0).length;
      if (!status.includes('1:') && bodyRows >= 2) {
        picked = true; console.log('PICKED after ' + i*100 + ' frames'); break;
      }
    }
    console.log('--- after pick ---\n' + screen());
    if (!picked) console.log('NO PICK within 40000 frames');
    const dump = { rows: [] };
    for (let r = 0; r < 15; r++) dump.rows.push(rawRow(r));
    require('node:fs').writeFileSync('/tmp/pick-screen.json', JSON.stringify(dump));
  } finally { vm.delete(); }
}
main().catch(e => { console.error(e); process.exit(1); });