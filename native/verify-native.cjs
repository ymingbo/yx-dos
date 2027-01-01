const assert = require('node:assert/strict');
const { readFileSync, writeFileSync } = require('node:fs');
const { dirname, resolve } = require('node:path');

const [bundle, rom, image, output, model = 'yuxing98'] = process.argv.slice(2);
const {rowText}=require('./screen-text.cjs');
async function main() {
  const factory = (await import(require('node:url').pathToFileURL(resolve(bundle)))).default;
  const build = dirname(resolve(bundle));
  const wasm = await factory({
    wasmBinary: readFileSync(resolve(build, 'ember_wasm.wasm')),
    getPreloadedPackage: () => Uint8Array.from(readFileSync(resolve(build, 'ember_wasm.data'))).buffer,
  });
  const vm = new wasm.EmberWasm();
  function load(bytes, insert) {
    const ptr = vm.allocBuffer(bytes.length);
    assert(ptr);
    wasm.HEAPU8.set(bytes, ptr);
    try { assert.equal(insert(ptr, bytes.length), 0, vm.getError()); }
    finally { vm.freeBuffer(ptr); }
  }
  let frameTotal = 0;
  function frames(n) {
    frameTotal += n;
    while (n--) assert(vm.runFrame() > 0, vm.getError());
  }
  function key(code, pause = 5) {
    assert.equal(vm.sendKey(code, true), 0, vm.getError());
    frames(5);
    const rel = vm.sendKey(code, false); if (process.env.YXDOS_PROFILE) require('node:fs').writeSync(2, `release ${code} -> ${rel}` + '\n'); assert.equal(rel, 0, vm.getError());
    frames(pause);
  }
  function screen(){return Array.from({length:30},(_,i)=>rowText(wasm.HEAPU8,vm.getFramebufferPtr(),i,8)).filter(Boolean).join('\n').replace(/_$/,'')}
  function expect(text) {
    const visible = screen();
    if (text instanceof RegExp) {
      assert(text.test(visible), `Expected ${text} in screen:\n${visible}`);
      return;
    }
    assert(visible.includes(text), `Expected ${text} in screen:\n${visible}`);
  }
  function start(bytes, dos = true) {
    const bootAt = frameTotal;
    load(readFileSync(rom), (ptr, size) => vm.loadRomAsMachine(ptr, size, model));
    vm.powerOn();
    load(bytes, (ptr, size) => vm.floppyInsert(0, ptr, size, false, 'yxdos.img'));
    frames(600);
    const keys = model === 'yuxingd' ? [
      'ArrowRight', 'ArrowRight', 'Enter', 'ArrowRight', 'ArrowDown', 'Tab', 'Digit2', 'Enter', 'Enter',
      'ArrowRight', 'ArrowDown', 'Tab', 'Digit2', 'Enter', 'Enter',
    ] : ['ArrowRight', 'ArrowRight', 'Enter', 'Enter', 'ArrowRight', 'Enter'];
    for (const code of keys) key(code, code === 'Enter' ? 250 : 30);
    if (!dos) return;
    if (process.env.YXDOS_BOOT_ONLY) { frames(400); require('node:fs').writeSync(2, 'after keys:\n' + screen() + '\n'); }
    if (process.env.YXDOS_DUMP_PNG && !process.env.YXDOS_CN_COMMANDS) { frames(1200); return; }   // boot-only capture
    for (let elapsed = 0; elapsed < 9000 && !screen().endsWith('A:\\>'); elapsed += 120) frames(120);
    if (process.env.YXDOS_DUMP_PNG) return;   // capture mode: no assertions
    expect(/YX-DOS \d+\.\d+/);
    assert(screen().endsWith('A:\\>'), screen());
    require('node:fs').writeSync(2, `boot: ${frameTotal - bootAt} frames` + '\n');
  }
  function type(text) {
    for (const c of text) {
      const code = ({' ': 'Space', '.': 'Period', '\\': 'Backslash', '/': 'Slash', ':': 'Semicolon', '*': 'Digit8', '>': 'Period', '?': 'Slash'})[c] || `Key${c.toUpperCase()}`;
      if ('*:>?'.includes(c)) vm.sendKey('ShiftLeft', true);
      key(code);
      if ('*:>?'.includes(c)) vm.sendKey('ShiftLeft', false);
    }
  }
  function command(text, budget, expected) {
    const startedAt = frameTotal;
    if (process.env.YXDOS_PROFILE) console.log('typing: ' + text);
    type(text);
    key('Enter', 20);
    const atPrompt = () => /A:\\[^>\n]*>$/.test(screen());
    for (let elapsed = 20; elapsed < budget && !atPrompt(); elapsed += 30) frames(30);
    if (expected) expect(expected);
    assert(atPrompt(), `Command did not return: ${text}\n${screen()}`);
    assert(!screen().split('\n').slice(-2).includes('Disk I/O error'), screen());
    console.log(`${text}: returned to prompt${process.env.YXDOS_PROFILE ? ` (${frameTotal - startedAt} frames)` : ''}`);
  }
  function exportDisk() {
    const ptr = vm.floppyGetImage(0);
    assert(ptr);
    return Buffer.from(wasm.HEAPU8.subarray(ptr, ptr + 1474560));
  }
  function frameDigest() {
    const ptr = vm.getFramebufferPtr();
    const pixels = wasm.HEAPU8.subarray(ptr, ptr + 256 * 240 * 4);
    return require('node:crypto').createHash('sha256').update(pixels).digest('hex');
  }
  if (process.env.YXDOS_SOFTWARE_DISK) {
    const software = readFileSync(process.env.YXDOS_SOFTWARE_DISK);
    try {
      start(software, false);
      frames(1800);
      const original = new Set();
      for (let i = 0; i < 12; i++) { original.add(frameDigest()); frames(10); }
      const colors = new Set();
      const ptr = vm.getFramebufferPtr();
      for (let offset = ptr; offset < ptr + 256 * 240 * 4; offset += 4) {
        colors.add(wasm.HEAPU8[offset] * 65536 + wasm.HEAPU8[offset + 1] * 256 + wasm.HEAPU8[offset + 2]);
      }
      assert(colors.size > 1, 'Firmware launch should display the application');
      vm.floppyEject(0);
      vm.powerOff();
      start(readFileSync(image));
      command('md check', 1800);
      command('cd check', 900);
      vm.floppyEject(0);
      load(software, (ptr, size) => vm.floppyInsert(0, ptr, size, false, 'software.img'));
      command('dir *.exe /b', 1600, process.env.YXDOS_EXE.toUpperCase());
      expect('A:\\>');
      type(process.env.YXDOS_EXE.toLowerCase());
      key('Enter', 1500);
      frames(1800);
      const observed = new Set();
      for (let i = 0; i < 12; i++) { observed.add(frameDigest()); frames(10); }
      const match = [...observed].find(hash => original.has(hash));
      assert(match, `Software launch should match firmware launch (${[...observed]} vs ${[...original]})`);
      require('node:fs').writeSync(2, `${model}: ${process.env.YXDOS_EXE} matched firmware launch (${colors.size} colors, ${match})` + '\n');
    } finally { vm.delete(); }
    return;
  }
  throw Error('Set YXDOS_SOFTWARE_DISK and YXDOS_EXE');
}
main().catch(e=>{console.error(e);process.exit(1)});
