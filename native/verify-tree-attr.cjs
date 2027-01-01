
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { dirname, resolve } = require('node:path');
const { rowText } = require('./screen-text.cjs');
const [bundle, rom, image, , model='yuxing'] = process.argv.slice(2);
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
  function frames(n){while(n--)assert(vm.runFrame()>0,vm.getError());}
  function key(name, pause=6){
    assert.equal(vm.sendKey(name,true),0,vm.getError()); frames(5);
    assert.equal(vm.sendKey(name,false),0,vm.getError()); frames(pause);
  }
  load(readFileSync(rom), (p,s)=>vm.loadRomAsMachine(p,s,model));
  vm.powerOn();
  load(readFileSync(image), (p,s)=>vm.floppyInsert(0,p,s,false,'yxdos.img'));
  frames(600);
  for (const code of ['ArrowRight','ArrowRight','Enter','Enter','ArrowRight','Enter'])
    key(code, code==='Enter'?250:30);
  frames(200);

  const h=8;
  const screen=()=>Array.from({length:240/h},(_,i)=>rowText(wasm.HEAPU8,vm.getFramebufferPtr(),i,h)).join('\n').trimEnd();
  function expect(t){assert(screen().includes(t),t+'\n'+screen());console.log('OK',t)}
  function cmd(s,n=125){for(const c of s){let shift='*?:>+'.includes(c);if(shift)vm.sendKey('ShiftLeft',true);key(({' ':'Space','.':'Period','/':'Slash','?':'Slash',':':'Semicolon','>':'Period','+':'Equal','-':'Minus','*':'Digit8','\\':'Backslash'})[c]||(/\d/.test(c)?'Digit'+c:'Key'+c.toUpperCase()));if(shift)vm.sendKey('ShiftLeft',false)}key('Enter',n)}
  const dump=()=>{let p=vm.floppyGetImage(0);return Buffer.from(wasm.HEAPU8.subarray(p,p+1474560))};
  expect('YX-DOS 1.0');
  cmd('tree /?');expect('TREE [path]');
  cmd('attrib /?');expect('R Read-only');
  cmd('md docs',440);cmd('md docs\\sub',440);cmd('md docs\\more',440);
  cmd('echo hello>docs\\a.txt',520);cmd('echo there>docs\\sub\\b.txt',520);
  cmd('cls');cmd('tree docs',420);expect('A:\\DOCS\n+-SUB\n+-MORE');assert(!screen().includes('.TXT'));
  cmd('cls');cmd('tree /f /a docs',510);expect('  A.TXT');expect('+-SUB\n    B.TXT\n+-MORE');expect('A:\\>');
  const original=dump();
  function entry(dir,name){
    for(let i=dir;i<(dir===9728?16896:dir+512)&&original[i];i+=32)if(original.toString('ascii',i,i+11)===name)return i;
    assert.fail(name);
  }
  const child=(dir,name)=>(31+original.readUInt16LE(entry(dir,name)+26))*512;
  const docs=child(9728,'DOCS       '),sub=child(docs,'SUB        ');
  const a=entry(docs,'A       TXT')+11,b=entry(sub,'B       TXT')+11;
  function check(x,y){const expected=Buffer.from(original);expected[a]=x;expected[b]=y;assert(dump().equals(expected),`unexpected disk edits for ${x},${y}\n${screen()}`)}
  cmd('attrib +r +h -a docs\\*.txt /s',640);check(3,3);
  cmd('cls');cmd('attrib docs\\*.txt /s',430);expect('R-H- A:\\DOCS\\A.TXT');expect('R-H- A:\\DOCS\\SUB\\B.TXT');
  cmd('del docs\\a.txt',330);check(3,3);
  cmd('attrib -h +s docs\\a.txt',420);check(5,3);
  cmd('attrib +x docs\\a.txt');expect('Syntax error');check(5,3);
  cmd('attrib -r -h -s +a docs\\*.txt /s',650);check(32,32);
  cmd('attrib +h docs',460);
  const hidden=Buffer.from(original);hidden[entry(9728,'DOCS       ')+11]|=2;
  assert(dump().equals(hidden),'directory bit must survive ATTRIB');
  cmd('attrib -h docs',460);check(32,32);
  cmd('cls');cmd('attrib +r -r docs\\*.txt');expect('Syntax error');check(32,32);
  cmd('cls');cmd('attrib docs\\missing.txt',300);expect('File not found');check(32,32);
  cmd('cd docs');cmd('cls');cmd('tree');expect('A:\\DOCS\n+-SUB\n+-MORE');expect('A:\\DOCS>');
  cmd('attrib');expect('---A A:\\DOCS\\A.TXT');check(32,32);
  console.log(screen()); console.log('TREE and ATTRIB OK, entire image restored');
  vm.delete();
}
main().catch(e=>{console.error(e);process.exit(1)});