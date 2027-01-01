// 屏幕文字反查：ASCII（console/ascii.inc 字模表）+ 汉字（assets/CCLIB16 字模表）。
// 汉字在屏幕上占两列，每列 16 行 8 像素 → 32 字节，按「左半 16 行 + 右半 16 行」存。
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');

const glyphs = new Map();
let glyphCode = 0x20;
for (const line of readFileSync(resolve(__dirname, 'console/ascii.inc'), 'utf8').split('\n')) {
  if (!line.includes('.byte')) continue;
  const data = line.split(';')[0];
  const bytes = [...data.matchAll(/\$([0-9a-f]{2})/ig)].map(m => parseInt(m[1], 16));
  if (bytes.length === 8) { bytes.unshift(0,0,0,0); bytes.push(0,0,0,0); }
  if (bytes.length !== 16) { glyphCode++; continue; }
  glyphs.set(bytes.join(','), String.fromCharCode(glyphCode));
  glyphCode++;
}

const hanzi = new Map();
{
  const font = readFileSync(resolve(__dirname, 'assets/CCLIB16'));
  readFileSync(resolve(__dirname,'assets/bbg98-ascii.bin')).copy(font,512);
  for(let i=32;i<127;i++){
    const bytes=[...font.subarray(16*i,16*i+16)];
    glyphs.set(bytes.join(','),String.fromCharCode(i));
    if(i>=49 && i<=53)glyphs.set([0,0,0,...bytes.slice(0,13)].join(','),String.fromCharCode(i));
  }
  const FIRST = 128 + 9 * 94;           // 一级汉字在字模文件里的起始序号
  const decoder = new TextDecoder('gb2312');
  for (let i = -9*94; i < 72*94; i++) {
    const base = (FIRST + i) * 32;
    const left = [], right = [];
    for (let y = 0; y < 16; y++) { left.push(font[base + y]); right.push(font[base + 16 + y]); }
    const hi = (i < 0 ? 0xaa : 0xb0) + Math.floor(i / 94);
    const lo = 0xa1 + ((i + 9*94) % 94);
    if (!left.some(Boolean) && !right.some(Boolean)) continue;
    const ch = decoder.decode(new Uint8Array([hi, lo]));
    if (ch.length === 1 && ch !== '\ufffd')
      hanzi.set(left.join(',') + '|' + right.join(','), ch);
  }
}

// 读一行 32 列，返回文字（汉字两列合一）
function rowText(heap, start, row, height=16) {
  if(height===8){
    let result='';
    for(let col=0;col<32;col++){
      const g=Array(16).fill(0);
      for(let y=0;y<8;y++)for(let x=0;x<8;x++)
        if(heap[start+((row*8+y)*256+col*8+x)*4]>128)g[y+4]|=128>>x;
      result+=glyphs.get(g.join(','))??'?';
    }
    return result.trimEnd();
  }
  const cellBits = (col) => {
    const g = [];
    for (let y = 0; y < 16; y++) {
      const page = row * 2 + (y >= 8 ? 1 : 0);
      const line = page * 8 + (y % 8);
      let bits = 0;
      for (let x = 0; x < 8; x++)
        if (heap[start + (256 * line + col * 8 + x) * 4] > 128) bits |= 128 >> x;
      g.push(bits);
    }
    return g;
  };
  let text = '';
  for (let col = 0; col < 32; col++) {
    if (col + 1 < 32) {
      const hz = hanzi.get(cellBits(col).join(',') + '|' + cellBits(col + 1).join(','));
      if (hz) { text += hz; col++; continue; }
    }
    text += glyphs.get(cellBits(col).join(',')) ?? '?';
  }
  return text.replace(/\s+$/, '');
}

module.exports = { rowText };