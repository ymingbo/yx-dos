const assert = require('node:assert/strict');
const { readFileSync, writeFileSync } = require('node:fs');
const { dirname, resolve } = require('node:path');
const { rowText } = require('../native/screen-text.cjs');
const [bundle, rom, image, out, scenario='boot'] = process.argv.slice(2);
async function main() {
  const factory = (await import(require('node:url').pathToFileURL(resolve(bundle)))).default;
  const build = dirname(resolve(bundle));
  const wasm = await factory({ wasmBinary: readFileSync(resolve(build,'ember_wasm.wasm')),
    getPreloadedPackage: () => Uint8Array.from(readFileSync(resolve(build,'ember_wasm.data'))).buffer });
  const vm = new wasm.EmberWasm();
  function load(bytes, insert) {
    const ptr = vm.allocBuffer(bytes.length);
    wasm.HEAPU8.set(bytes, ptr);
    try { assert.equal(insert(ptr, bytes.length), 0, vm.getError()); } finally { vm.freeBuffer(ptr); }
  }
  function frames(n){ while(n--) assert(vm.runFrame()>0, vm.getError()); }
  function key(name, pause=6){
    assert.equal(vm.sendKey(name,true),0,vm.getError()); frames(5);
    assert.equal(vm.sendKey(name,false),0,vm.getError()); frames(pause);
  }
  const nes = readFileSync(rom);
  assert.equal(nes.length, 1048592);
  assert.equal(nes.subarray(0,16).toString('hex'), '4e45531a400091a00000000000000000');
  load(nes, (p,s) => vm.loadRom(p,s));
  vm.powerOn();
  function snap(n){let a=vm.getFramebufferPtr();writeFileSync(out+n+'.raw',wasm.HEAPU8.slice(a,a+245760))}
  const row=(i,h=16)=>rowText(wasm.HEAPU8,vm.getFramebufferPtr(),i,h);
  const text=h=>Array.from({length:240/h},(_,i)=>row(i,h)).join('\n');
  const punctuation = {
    ' ': 'Space', '.': 'Period', '/': 'Slash', '?': 'Slash', ':': 'Semicolon',
    '>': 'Period', '+': 'Equal', '-': 'Minus', '*': 'Digit8', '\\': 'Backslash',
  };
  function send(input) {
    for (const c of input) {
      const shift = '*?:>+'.includes(c);
      if (shift) vm.sendKey('ShiftLeft', true);
      key(punctuation[c] || (/\d/.test(c) ? 'Digit' + c : 'Key' + c.toUpperCase()));
      if (shift) vm.sendKey('ShiftLeft', false);
    }
  }
  function line(input, pause = 130) {
    send(input);
    key('Enter', pause);
  }
  function check(expected, height = 8) {
    const screen = text(height).trimEnd();
    assert(screen.includes(expected), screen);
    console.log('PASS', expected);
  }
  function alt(code, shift = false) {
    if (shift) vm.sendKey('ShiftLeft', true);
    vm.sendKey('AltLeft', true);
    frames(4);
    key(code, 18);
    vm.sendKey('AltLeft', false);
    if (shift) vm.sendKey('ShiftLeft', false);
    frames(40);
  }
  const mount = () => load(readFileSync(image), (p,s) => vm.floppyInsert(0,p,s,false,'yx.img'));
  if (scenario === 'boot') {
    assert(!vm.floppyInserted(0));
    frames(229);
    check('C:\\>');
    vm.reset();
    frames(245);
    check('C:\\>');
    assert(!vm.floppyInserted(0));
    line('dir /a', 550);
    check('C:\\>');
    line('ver');
    check('YX-DOS 1.0');
    line('yxcdos');
    check('Basic');
    key('Enter', 980);
    check('恐龙蛋', 16);
    snap('cn');
    for (const k of ['F1','Digit1']) {
      line('cls', 100); send('echo '); alt(k, k === 'Digit1'); send('5448');
      frames(110); alt('F10'); key('Enter', 95); check('中', 16);
    }
    alt('F2'); send('zhong'); frames(120); check('1中', 16); key('Escape');
    alt('F3'); send('aadk'); frames(120); check('1匿', 16); key('Escape');
    alt('F10'); line('screen 0', 100); line('a:'); check('A:\\>');
    mount(); line('dir', 700); check('README');
    line('c:'); line('cls', 100); line('vol'); check('drive C');
  } else if (scenario === 'drives') {
    frames(230);
    check('C:\\>');
    line('cls', 100);
    line('vol b:');
    check('Invalid drive');
    line('vol c: abc');
    check('Syntax error');
    line('free');
    check('bytes free (RO)');
    mount();
    line('vol a:',370);
    check('drive A is');
    line('dir a:readme.txt',520);
    check('Directory of A:');
    check('C:\\>');
    snap('a');
    line('a:');
    line('md docs',620);
    line('cd docs',450);
    check('A:\\DOCS>');
    line('cls', 100);
    line('dir /b c:*.com',620);
    check('EDIT.COM');
    assert(!text(8).includes('Directory of'));
    line('vol c:',320);
    check('drive C is');
    line('free c:',450);
    check('A:\\DOCS>');
    line('cd',330);
    check('\nA:\\DOCS\n');
    snap('docs');
    line('yxcdos /z4',1200);
    check('恐龙蛋',16);
    line('cls', 100);
    line('dir c:readme.txt',570);
    check('磁盘C',16);
    check('目录是 C:',16);
    check('只读',16);
    snap('cn');
    line('cls', 100);
    line('vol a:',360);
    line('free a:',560);
    check('磁盘A',16);
    check('剩余字节',16);
    snap('free');
  } else throw new Error('Expected boot or drives');
  vm.delete();
  console.log('OK', scenario);
}
main().catch(e => { console.error(e); process.exit(1); });
