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
  function type(text) {
    for (const c of text) {
      if (c === ' ') { key('Space'); continue; }
      if (c === '.') { key('Period'); continue; }
      if (c === ',') { key('Comma'); continue; }
      if (c >= '0' && c <= '9') { key('Digit' + c); continue; }
      key('Key' + c.toUpperCase());
    }
  }
  const status = () => rowText(wasm.HEAPU8, vm.getFramebufferPtr(), 14);

  load(readFileSync(rom), (p, s) => vm.loadRomAsMachine(p, s, model));
  vm.powerOn();
  load(readFileSync(image), (p, s) => vm.floppyInsert(0, p, s, false, 'yxdos.img'));
  frames(600);
  for (const c of ['ArrowRight', 'ArrowRight', 'Enter', 'Enter', 'ArrowRight', 'Enter'])
    key(c, c === 'Enter' ? 250 : 30);
  frames(800);

  type('yxcdos'); key('Enter',120);key('Enter'); frames(2000);
  type('pinyin'); key('Enter'); frames(600);
  type('zhong'); frames(600);
  console.log('输入后:', JSON.stringify(status()));
  key('Space'); frames(1500);
  console.log('按空格后:', JSON.stringify(status()));

  type('.');   frames(2000);
  console.log('按 . (下一页):', JSON.stringify(status()));

  type(',');   frames(600);
  console.log('按 , (上一页):', JSON.stringify(status()));

  type('.');   frames(2000);
  console.log('再按 . :', JSON.stringify(status()));

  // 第 2 页选 1 号
  type('1'); frames(600);
  frames(1500);
  console.log('第2页选1后(状态条):', JSON.stringify(status()));
  const all = Array.from({length:15},(_,r)=>rowText(wasm.HEAPU8, vm.getFramebufferPtr(), r)).join('\n');
  console.log('全屏:\n'+all);

  console.log('总帧数', total);
  vm.delete();
}
main().catch(e => { console.error(e); process.exit(1); });