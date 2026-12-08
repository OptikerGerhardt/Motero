import test from 'node:test';
import assert from 'node:assert/strict';
import { bookmarkFlagRect } from '../../src/common/reader-bookmark.mjs';
test('bookmark flag stays on the physical page corner under zoom and rotation',()=>{
 assert.deepEqual(bookmarkFlagRect({width:600,height:800,scale:1}),[566.5,0,584,25]);
 assert.deepEqual(bookmarkFlagRect({width:1200,height:1600,scale:2}),[1133,0,1168,50]);
 assert.deepEqual(bookmarkFlagRect({width:800,height:600,scale:1}),[766.5,0,784,25]);
});

test('viewport bookmark inset clears system bars and rounded screen corners even without chrome',async()=>{
 const {readerIndicatorPosition}=await import('../../src/common/reader-bookmark.mjs');
 const p=readerIndicatorPosition({top:0,left:0,width:393,height:900},{top:32,right:0});
 assert.deepEqual(p,{top:40,left:319});
 assert.equal(readerIndicatorPosition({top:0,left:0,width:393,height:900}).top,32,'hidden system bars retain a safe initial fallback');
 const notch=readerIndicatorPosition({top:0,left:0,width:800,height:500},{top:24,right:30});
 assert.ok(notch.left+34<=800-38);assert.equal(notch.top,38);assert.equal(800-(notch.left+34),notch.top);
});

test('the inset bookmark remains tappable on a short landscape viewport without stealing lower page turns',async()=>{
 const {readerBookmarkCorner,readerIndicatorPosition}=await import('../../src/common/reader-bookmark.mjs');
 const viewport={top:0,left:0,width:900,height:500},insets={top:32};
 const flag=readerIndicatorPosition(viewport,insets);
 assert.equal(readerBookmarkCorner(viewport,insets,flag.left+17,flag.top+17),true);
 assert.equal(readerBookmarkCorner(viewport,insets,890,250),false);
 assert.equal(readerBookmarkCorner(viewport,insets,20,30),false);
});

test('reading flags touch the top edge and use a 32 px right margin even with a cutout', async () => {
 const {bookmarkFrameAnchor}=await import('../../src/common/reader-bookmark.mjs');
 const viewport={left:0,top:0,right:400,bottom:800};
 assert.deepEqual(bookmarkFrameAnchor(viewport),{left:324,top:0});
 assert.deepEqual(bookmarkFrameAnchor(viewport,{left:20,right:200,top:60}),{left:156,top:0});
});
