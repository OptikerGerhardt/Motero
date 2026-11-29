import test from 'node:test';
import assert from 'node:assert/strict';
import { extendTrailingPunctuation, snapResizeCaretOffset } from '../../src/pdf/direct-selection.mjs';
const chars = text => [...text].map((c,i)=>({c,rect:[i*6,0,i*6+6,12],inlineRect:[i*6,0,i*6+6,12],rotation:0}));
test('direct word selection retains an attached period, ellipsis and closing quote',()=>{
 for(const ending of ['.','?!','…','.”',');'])assert.equal(extendTrailingPunctuation(chars('word'+ending),4),4+ending.length);
});
test('punctuation never extends into another word or over a real space or line break',()=>{
 assert.equal(extendTrailingPunctuation(chars('word.next'),4),5);
 for(const prop of ['spaceAfter','lineBreakAfter','paragraphBreakAfter']){
  let c=chars('word.');c[3][prop]=true;assert.equal(extendTrailingPunctuation(c,4),4,prop);
 }
 let c=chars('word .');assert.equal(extendTrailingPunctuation(c,4),4);
});
test('separate lines, distant punctuation and auxiliary footnotes remain untouched',()=>{
 for(const change of [c=>{c[4].inlineRect=[24,20,30,32]},c=>{c[4].inlineRect=[40,0,46,12]},c=>{c[4].flowClass='auxiliary'},c=>{c[4].rotation=90}]){
  let c=chars('word.');change(c);assert.equal(extendTrailingPunctuation(c,4),4);
 }
});
test('rotated character geometry retains punctuation without crossing a line',()=>{
 for(const rotation of [90,180,270]){
  let c=chars('word.');c.forEach(x=>{x.rotation=rotation;if(rotation%180)x.inlineRect=[0,x.rect[0],12,x.rect[2]];});
  assert.equal(extendTrailingPunctuation(c,4),5);
 }
});

test('resize preserves exact carets around punctuation in both directions', () => {
 const text = '“word,”next…';
 const c = chars(text);
 for (const backwards of [false, true]) {
  for (const offset of [0, 1, 5, 6, 7, 11, 12]) {
   assert.equal(snapResizeCaretOffset(c, offset, backwards), offset, text + ' @ ' + offset);
  }
  for (const ending of ['.', ',', '?!', '…', '—', '）', '。', '”']) {
   const c = chars('word' + ending + 'next');
   for (let i = 4; i <= 4 + [...ending].length; i++) {
    assert.equal(snapResizeCaretOffset(c, i, backwards), i, ending + ' @ ' + i);
   }
  }
 }
});
test('resize still snaps word interiors but never crosses extraction breaks', () => {
 const c = chars('wordnext');
 c[3].wordBreakAfter = true;
 assert.equal(snapResizeCaretOffset(c, 2, false), 4);
 assert.equal(snapResizeCaretOffset(c, 2, true), 0);
 assert.equal(snapResizeCaretOffset(c, 4, false), 4);
 assert.equal(snapResizeCaretOffset(c, 4, true), 4);
 assert.equal(snapResizeCaretOffset(c, 6, false), 8);
 assert.equal(snapResizeCaretOffset(c, 6, true), 4);
 for (const prop of ['spaceAfter','lineBreakAfter','paragraphBreakAfter']) {
  const separated = chars('wordnext'); separated[3][prop] = true;
  assert.equal(snapResizeCaretOffset(separated, 4, false), 4, prop);
  assert.equal(snapResizeCaretOffset(separated, 4, true), 4, prop);
 }
 const rotated = chars('wordnext'); rotated.slice(4).forEach(c => c.rotation=90);
 assert.equal(snapResizeCaretOffset(rotated, 4, false), 4);
 const separateFlow = chars('wordnext'); separateFlow.slice(4).forEach(c => c.flowClass='auxiliary');
 assert.equal(snapResizeCaretOffset(separateFlow, 4, true), 4);
});
