const assert = require('node:assert/strict');
const { readFileSync, writeFileSync } = require('node:fs');
const { dirname, resolve } = require('node:path');

const [bundle, rom, image, output, model = 'yuxing98'] = process.argv.slice(2);
// ASCII glyphs are eight by sixteen pixels, stored sixteen bytes each in
// console/ascii.inc, and every character cell is sixteen pixels tall.
const glyphs = new Map();
let glyphCode = 0x20;
for (const line of readFileSync(resolve(__dirname, 'console/ascii.inc'), 'utf8').split('\n')) {
  if (!line.includes('.byte')) continue;
  const data = line.split(';')[0];           // drop the trailing code comment
  const bytes = [...data.matchAll(/\$([0-9a-f]{2})/ig)].map(m => parseInt(m[1], 16));
  if (bytes.length !== 16) { glyphCode++; continue; }
  glyphs.set(bytes.join(','), String.fromCharCode(glyphCode));
  glyphCode++;
}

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
  function screen() {
    const start = vm.getFramebufferPtr();
    const heap = wasm.HEAPU8;
    return Array.from({length: 15}, (_, row) => {
      let text = '';
      for (let col = 0; col < 32; col++) {
        const glyph = [];
        for (let y = 0; y < 16; y++) {
          const page = row * 2 + (y >= 8 ? 1 : 0);
          const line = page * 8 + (y % 8);
          let bits = 0;
          for (let x = 0; x < 8; x++) {
            if (heap[start + (256 * line + col * 8 + x) * 4] > 128) bits |= 128 >> x;
          }
          glyph.push(bits);
        }
        text += glyphs.get(glyph.join(',')) ?? '?';
      }
      return text.trimEnd();
    }).filter(Boolean).join('\n');
  }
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
  if (process.env.YXDOS_BOOT_ONLY) { try { start(readFileSync(image)); } catch (e) { const ptr = vm.getFramebufferPtr(); const colors = new Set(); for (let o = ptr; o < ptr + 256 * 240 * 4; o += 4) colors.add(wasm.HEAPU8[o] + ',' + wasm.HEAPU8[o+1] + ',' + wasm.HEAPU8[o+2]); require('node:fs').writeSync(2, 'colors ' + [...colors].join(' ') + '\nscreen:\n' + screen() + '\n'); } return; }
  if (process.env.YXDOS_PROFILE) {
    start(readFileSync(image));
    for (const text of ['dir', 'type manual.txt', 'free', 'dir /b', 'ver', 'copy readme.txt cp.txt', 'del cp.txt']) {
      command(text, 9000);
      require('node:fs').writeSync(2, screen().split('\n').slice(-14).join('\n') + '\n');
      const tail = screen().split('\n').filter(l => l.includes('reads='));
      if (tail.length) console.log('   ' + tail[tail.length - 1]);
    }
    return;
  }
  if (process.env.YXDOS_DUMP_PNG) {
    try {
      start(readFileSync(process.env.YXDOS_CN_DIR || image));
      frames(900);
      for (let elapsed = 0; elapsed < 9000 && !screen().endsWith('A:\\>'); elapsed += 120) frames(120);
      for (const cmd of (process.env.YXDOS_CN_COMMANDS || '').split('|')) {
        if (!cmd) continue;
        type(cmd); key('Enter', 20); frames(Number(process.env.YXDOS_WAIT || 600));
      }
      frames(4);
      if (process.env.YXDOS_EXPORT_IMG) {
        const fp = vm.floppyGetImage(0);
        require('node:fs').writeFileSync(process.env.YXDOS_EXPORT_IMG,
          Buffer.from(wasm.HEAPU8.subarray(fp, fp + 1474560)));
      }
      const ptr = vm.getFramebufferPtr();
      const { writeFileSync } = require('node:fs');
      const header = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      const width = 256, height = 240;
      const raw = Buffer.alloc((width * 3 + 1) * height);
      for (let y = 0; y < height; y++) {
        raw[y * (width * 3 + 1)] = 0;
        for (let x = 0; x < width; x++) {
          const o = ptr + (y * width + x) * 4;
          raw[y * (width * 3 + 1) + 1 + x * 3] = wasm.HEAPU8[o];
          raw[y * (width * 3 + 1) + 2 + x * 3] = wasm.HEAPU8[o + 1];
          raw[y * (width * 3 + 1) + 3 + x * 3] = wasm.HEAPU8[o + 2];
        }
      }
      const zlib = require('node:zlib');
      const chunks = [];
      const crcTable = [];
      for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c >>> 0; }
      const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
      const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type, 'ascii'), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); };
      const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2;
      const png = Buffer.concat([header, chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
      writeFileSync(process.env.YXDOS_DUMP_PNG, png);
      console.log('wrote ' + process.env.YXDOS_DUMP_PNG);
    } finally { vm.delete(); }
    return;
  }
  if (process.env.YXDOS_CN_DIR) {
    /* FAT12 directory entries with a GB2312 file name are not writable from
       this shell, so the Chinese DIR case starts from a prepared image. */
    try {
      start(readFileSync(process.env.YXDOS_CN_DIR));
      command('dir', 9000, '');
      const text = screen();
      assert.strictEqual(text, process.env.YXDOS_CN_EXPECT, text);
    } finally { vm.delete(); }
    return;
  }
  if (process.env.YXDOS_SPREADSHEET_DISK) {
    try {
      start(readFileSync(image));
      vm.floppyEject(0);
      load(readFileSync(process.env.YXDOS_SPREADSHEET_DISK), (ptr, size) =>
        vm.floppyInsert(0, ptr, size, false, 'spreadsheet.ima'));
      command('dir', 9000, '361,207 bytes');
      assert(screen().trimEnd().endsWith('A:\\>'), screen().slice(-400));
      const extensions = ['BIN', 'EXE', 'BIN', 'EXE', 'WPS', 'TAB', 'TAB', 'TAB'];
      assert.deepEqual(screen().split('\n').filter(line => /\d{2}-\d{2}-\d{2}$/.test(line)).map(line => line.slice(9, 12)), extensions);
    } finally { vm.delete(); }
    return;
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
  try {
    start(readFileSync(image));
    require('node:fs').writeSync(2, `${model}: disk menu to YX-DOS prompt` + '\n');
    command('echo', 550, 'ECHO is off.');
    command('help', 1200, 'COPY CON');
    command('dir', 3000, 'README   TXT');
    assert(/^README   TXT +[0-9,]+(?: +[0-9-]+)?$/m.test(screen()), screen());
    command('dir *.txt /w', 1600, 'README.TXT     MANUAL.TXT');
    command('dir *.txt /b', 1300, 'MANUAL.TXT');
    command('demo', 1500, 'Hello from DEMO.COM');
    command('type manual.txt', 2300, 'End of YX-DOS manual.');
    type('copy con con.txt');
    key('Enter', 600);
    type('hello dos'); key('Enter');
    vm.sendKey('ControlLeft', true); key('KeyZ'); vm.sendKey('ControlLeft', false);
    frames(1500);
    expect('1 file(s) copied');
    command('type con.txt', 850, 'hello dos');
    command('copy /y readme.txt con.txt', 2500, '1 file(s) copied');
    command('type con.txt', 900, 'Native 6502 for YuXing.');
    command('del con.txt', 1600);
    command('echo first > redir.txt', 2800);
    command('echo second >> redir.txt', 3300);
    command('type redir.txt', 1300, 'second');
    expect('first');
    command('type redir.txt > typed.txt', 4400);
    command('type typed.txt', 1300, 'second');
    command('dir /b > names.txt', 5400);
    command('type names.txt', 1400, 'TYPED.TXT');
    type('vr'); key('ArrowLeft'); type('e'); key('ArrowRight');
    key('Enter', 450); expect(/YX-DOS \d+\.\d+/);
    key('ArrowUp'); key('Enter', 450); expect('ver');
    command('md bulk', 2300);
    command('copy redir.t?t bulk', 4400, '1 file(s) copied');
    command('type bulk\\redir.txt', 1300, 'second');
    type('del bulk\\*.*'); key('Enter', 500); expect('Delete all files');
    type('n'); frames(600);
    command('type bulk\\redir.txt', 1300, 'second');
    command('del bulk\\r*.txt', 2600);
    command('rd bulk', 2300);
    if (process.env.YXDOS_BATCH_TEST) {
      command('exercise readme.txt batch.txt', 8500);
      command('type batch.txt', 1100, 'Native 6502 for YuXing.');
      command('type trace.txt', 900, 'label reached');
    }
    command('md data', 2200);
    command('md data\\sub', 2200);
    command('cd data\\sub', 1200);
    expect('A:\\DATA\\SUB>');
    command('copy a:\\readme.txt note.txt', 3600, '1 file(s) copied');
    command('type note.txt', 900, 'Native 6502 for YuXing.');
    command('ren note.txt saved.txt', 1800);
    command('cd\\', 900);
    command('rd data\\sub', 1500, 'Directory is not empty');
    assert(vm.floppyModified(0));
    const saved = exportDisk();
    writeFileSync(output, saved);
    vm.floppyEject(0);
    load(saved, (ptr, size) => vm.floppyInsert(0, ptr, size, false, 'yxdos.img'));
    command('type data\\sub\\saved.txt', 1600, 'Native 6502 for YuXing.');
    command('del data\\sub\\saved.txt', 1800);
    command('rd data\\sub', 1800);
    command('rd data', 1800);
    command('type data\\sub\\saved.txt', 1300, 'Invalid directory');
  } finally {
    vm.delete();
  }
}

main().catch(err => { console.error(err); process.exitCode = 1; });