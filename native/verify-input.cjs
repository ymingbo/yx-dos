
const assert = require('node:assert/strict');
const { readFileSync, writeFileSync } = require('node:fs');
const { dirname, resolve } = require('node:path');
const { rowText } = require('./screen-text.cjs');
const [bundle, rom, image, out = '/opt/data/cache/scratch/bar.png', model='yuxing98'] = process.argv.slice(2);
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
  function type(text){
    for (const c of text) key('Key' + c.toUpperCase());
  }
  load(readFileSync(rom), (p,s)=>vm.loadRomAsMachine(p,s,model));
  vm.powerOn();
  load(readFileSync(image), (p,s)=>vm.floppyInsert(0,p,s,false,'yxdos.img'));
  frames(600);
  for (const code of ['ArrowRight','ArrowRight','Enter','Enter','ArrowRight','Enter'])
    key(code, code==='Enter'?250:30);
  frames(200);
  const dump=()=>console.log(Array.from({length:15},(_,i)=>rowText(wasm.HEAPU8,vm.getFramebufferPtr(),i)).filter(Boolean));dump();
  assert.equal(rowText(wasm.HEAPU8,vm.getFramebufferPtr(),11,8),'   ------- YX-DOS 1.0 -------');
  function plain(){
    const p=vm.getFramebufferPtr();
    for(let i=p;i<p+256*240*4;i+=4)assert.equal(wasm.HEAPU8[i],wasm.HEAPU8[i+2]);
  }
  plain();for(let i=0;i<27;i++)key('Enter',35);plain();
  assert(rowText(wasm.HEAPU8,vm.getFramebufferPtr(),29,8).startsWith('A:\\>'));
  type("yxcdos");key("Space");key("Slash");key("KeyZ");key("Digit4");key("Enter",250);
  frames(1200);
  frames(600);
  dump();check('yxcdos','','英文');assert.equal(rowText(wasm.HEAPU8,vm.getFramebufferPtr(),14),'半角 英文/数字');
  const title=['『裕兴』中文DOS操作系统v1.0','作者：恐龙蛋','2026.12'];
  function verifyTitle(scrolled){
    const ptr=vm.getFramebufferPtr(), heap=wasm.HEAPU8;
    const blue=[];
    for(let i=0;i<14;i++){
      const text=rowText(heap,ptr,i).trim(), expected=title[i+scrolled-1];
      let white=0, bg=0;
      for(let j=ptr+i*16384;j<ptr+(i+1)*16384;j+=4){
        if(heap[j]===64 && heap[j+1]===64 && heap[j+2]===255)bg++;
        if(heap[j]===223 && heap[j+1]===223 && heap[j+2]===223)white++;
      }
      if(expected){assert.equal(text,expected);assert(bg && white);assert.equal(bg+white,4096);blue.push(i)}
      else {assert.equal(bg,0);assert(!title.includes(text))}
    }
    console.log('scrolled',scrolled,'title rows',blue);
    check('bottom','','英文');
  }
  verifyTitle(0);
  chord('F2','AltLeft');check('direct pinyin','','拼音');
  chord('Digit0','ShiftLeft','AltLeft');check('direct english','','英文');
  for(let i=1;i<=23;i++){
    key('Enter',45);
    if(i>=9 && i<=12 || i===23)verifyTitle(i-8);
  }
  type('pinyin'); key('Enter',250);
  frames(400);
  dump();function check(stage,expected,query){
    const ptr=vm.getFramebufferPtr(), row=i=>rowText(wasm.HEAPU8,ptr,i).trimEnd();
    const prompt=Array.from({length:14},(_,i)=>row(i)).filter(s=>s.startsWith('A:\\>')).pop()?.replace(/_$/,'');
    const bar=row(14), colors={};
    for(let i=ptr+224*256*4;i<ptr+240*256*4;i+=4){const rgb=wasm.HEAPU8.slice(i,i+3).join();colors[rgb]=(colors[rgb]||0)+1}
    console.log(stage,prompt,bar,colors);
    assert.equal(prompt,'A:\\>'+expected);assert(bar.includes(query));if(bar.includes('英文')) assert.equal(bar,stage==='full'?'全角 英文/数字':'半角 英文/数字');
    assert(colors['64,64,255'] && colors['223,223,223'] && Object.keys(colors).length===2);
  }
  function chord(k,...mods){
    for(const m of mods){assert.equal(vm.sendKey(m,true),0);frames(2)}
    key(k,32);
    for(const m of mods.reverse()){assert.equal(vm.sendKey(m,false),0);frames(2)}
  }
  const alt=k=>chord(k,'AltLeft'), number=d=>chord('Digit'+d,'ShiftLeft','AltLeft');
  alt('F10');alt('F2');check('Alt-F2','','拼音');type('ni');check('compose ni','','拼音 ni');
  number(0);check('Shift-Alt-0','','英文');type('ab');number(2);check('Shift-Alt-2','ab','拼音');
  type('zhong');frames(20);check('pinyin dictionary','ab','1中');
  alt('F3');check('Alt-F3','ab','五笔');type('aadk');frames(25);check('wubi dictionary','ab','1匿');
  chord('Digit0','AltLeft','ShiftLeft');check('Alt-Shift-0','ab','英文');
  number(3);check('Shift-Alt-3','ab','五笔');alt('F2');type('zhong');frames(20);check('switch back','ab','1中');
  key('Period',100);alt('Digit5');frames(65);check('Alt-5 next page','ab锺','拼音');
  number(0);alt('Digit2');check('no digit leak','ab锺','英文');key('Escape',35);check('clear','','英文');
  chord('Digit2','ShiftLeft');check('shift punctuation','@','英文');key('Backspace',25);
  number(3);number(0);number(4);check('resume wubi','','五笔');
  function code(text){for(const c of text)key(/[0-9]/.test(c)?'Digit'+c:'Key'+c.toUpperCase(),12);frames(60)}
  alt('F9');frames(150);check('symbols','','符号 1');key('Period',200);check('symbols next','','符号 1');key('Comma',160);key('Digit3',120);check('symbol pick','。','五笔');key('Backspace',30);
  number(9);frames(150);alt('F9');frames(150);check('symbol group','','符号 2');key('Escape',50);check('symbol cancel','','五笔');
  alt('F1');check('zone','','区位国标');code('5448');check('decimal','中','区位国标');code('d6d0');check('hex','中中','区位国标');code('0000');check('invalid','中中','?');
  alt('F10');key('Escape',25);type('qw');key('Enter',250);check('QW command','','区位国标');code('54');key('Backspace',35);code('448');check('edit code','中','区位国标');key('Backspace',30);
  alt('F2');
  for (const q of ['z','zh','zho','zhon','zhong']){
    key('Key'+q.slice(-1).toUpperCase(),10);
    const bar=rowText(wasm.HEAPU8,vm.getFramebufferPtr(),14);
    console.log('prefix',bar);assert(bar.startsWith('拼音 '+q+' ') && bar.includes('1') && !bar.includes(':'));
  }
  key('Period',30);chord('F9','ControlLeft');check('keep page','','全角拼音 zhong <1终');
  chord('F9','ControlLeft');check('width toggle','','半角拼音 zhong <1终');key('Escape',30);
  type('shang');frames(30);check('idle lookup','','1上');key('Period',110);check('page marker','','<1裳');
  key('Backspace',310);check('requery','','1山');key('Escape',50);
  type('zhong');frames(40);check('compose','','zhong');
  key('Backspace',40);check('back','','zhon');key('KeyG',6);frames(20);check('lookup','','1中2种3重4众5钟>');
  key('Period',100);check('next','','1终');key('Comma',100);check('prev','','1中');
  key('Digit5',90);check('fifth','钟','拼音');key('Backspace',35);type('zhong');frames(20);key('Period',100);key('Space',90);check('space','终','拼音');key('Backspace',35);type('zhong');key('Digit1',80);check('pick','中','拼音');key('Backspace',30);key('Backspace',30);check('protected','','拼音');
  type('zhuang');frames(20);check('max-width','','拼音 zhuang     1装2状3庄4壮5撞>');key('Enter',60);check('cancel','','拼音');
  const dict=JSON.parse(readFileSync(resolve(__dirname,'assets/pinyin-ranked.json'),'utf8'));
  const decode=new TextDecoder('gb2312');
  function page(q,n,button){
    const codes=dict[q], start=5*n;
    const choices=codes.slice(start,start+5).map((hex,i)=>`${i+1}${decode.decode(Buffer.from(hex,'hex'))}`).join('');
    const expected='拼音 '+q+' '.repeat(16-(n?1:0)-5-q.length)+(n?'<':'')+choices+(start+5<codes.length?'>':'');
    if(button)key(button,12);
    const bar=()=>rowText(wasm.HEAPU8,vm.getFramebufferPtr(),14);
    let delay=0;
    while(bar()!==expected && delay<480){frames(6);delay+=6}
    assert.equal(bar(),expected,`${q} page ${n+1}: ${bar()} vs ${expected}`);
    frames(10);check(q+' '+(n+1),'',expected);
  }
  for(const q of ['a','ka','ben','zhong','shi','ji']){
    type(q);const last=Math.ceil(dict[q].length/5)-1;
    page(q,0,null);
    for(let n=1;n<=last;n++)page(q,n,'Period');
    page(q,last,'Period');page(q,last,'Digit5');
    if(last){page(q,last-1,'Comma');page(q,last,'Period')}
    const k=dict[q].length-last*5;
    key('Digit'+k,150);check('last '+q,decode.decode(Buffer.from(dict[q].at(-1),'hex')),'拼音');key('Backspace',45);
  }
  for(const [q,expected] of Object.entries({zhong:'重',chong:'重',hang:'行',xing:'行',chang:'长',zhang:'长',le:'乐',yue:'乐',nv:'女',lv:'绿',ni:'你',hao:'好',shi:'是'})){
    type(q);frames(45);const i=dict[q].findIndex(hex=>decode.decode(Buffer.from(hex,'hex'))===expected);
    assert(i>=0 && i<5);check('auto '+q,'',`${i+1}${expected}`);
    key('Digit'+(i+1),22);check('picked '+q,expected,'拼音');key('Backspace',15);
  }
  for(const q of ['ni','hao','zhong','guo']){
    for(const ch of q){vm.sendKey('Key'+ch.toUpperCase(),true);frames(2);vm.sendKey('Key'+ch.toUpperCase(),false);frames(2)}
    key('Digit1',5);
  }
  frames(30);check('rapid','你好中国','拼音');alt('F10');key('Escape',25);alt('F2');
  function combo(mod,k){vm.sendKey(mod,true);frames(3);key(k,20);vm.sendKey(mod,false);frames(5)}
  combo('AltLeft','F10');type('a');check('ascii','a','英');combo('ControlLeft','F9');key('KeyB',80);check('full','aｂ','英文');combo('ControlLeft','F9');key('Backspace',30);check('delete','a','英文');key('Backspace');key('Backspace');check('empty','','英文');
  type('ab');key('ArrowLeft');key('Delete',20);check('del','a','英文');key('Escape',20);
  combo('AltLeft','F4');type('ni');check('chinese','','ni');key('Escape',40);combo('AltLeft','F10');
  type('wubi');key('Enter',300);type('aadk');check('wubi','','AADK');frames(25);check('wubi page','','1匿');key('Digit1',100);check('commit','匿','五笔');key('Backspace');
  combo('AltLeft','F10');for(let i=0;i<9;i++)key('Enter',55);check('scroll','','英文');vm.delete();
}
main().catch(e=>{console.error(e);process.exit(1)});