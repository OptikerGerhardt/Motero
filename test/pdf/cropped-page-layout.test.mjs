import test from 'node:test';
import assert from 'node:assert/strict';
import { CroppedPageLayout, layoutReadingPages } from '../../src/pdf/cropped-page-layout.mjs';
const pages=[{index:0,width:300,height:400},{index:1,width:320,height:450},{index:2,width:200,height:250}];
for(const mode of [0,1,2]) test(`cropped layout ${mode} separates visible page frames without paper-margin gaps`,()=>{
    const result=layoutReadingPages(pages,{width:700,height:800,mode});
    assert.equal(result.boxes.length,3);
    for(const b of result.boxes) {
        assert.ok(b.x>=0 && b.y>=0);
        assert.ok(b.x+b.width<=result.width && b.y+b.height<=result.height);
    }
    for(let i=0;i<3;i++) for(let j=i+1;j<3;j++) {
        const a=result.boxes[i],b=result.boxes[j];
        assert.ok(a.x+a.width<=b.x || b.x+b.width<=a.x || a.y+a.height<=b.y || b.y+b.height<=a.y);
    }
    if(mode===0) assert.equal(result.boxes[1].y-result.boxes[0].y-result.boxes[0].height,8);
    if(mode===1) assert.equal(result.boxes[1].x-result.boxes[0].x-result.boxes[0].width,8);
    if(mode===2) {assert.equal(result.boxes[1].x-result.boxes[0].x-result.boxes[0].width,8);assert.ok(result.boxes[2].y>result.boxes[1].y+result.boxes[1].height);}
});


test('Continuous page separators grow without widening the gutter within a spread',()=>{
 const p=Array.from({length:4},(_,index)=>({index,width:200,height:400}));
 const r=layoutReadingPages(p,{width:900,height:800,mode:1,spreadMode:1,pageGap:16});
 assert.equal(r.boxes[1].x-r.boxes[0].x-200,8);
 assert.equal(r.boxes[2].x-r.boxes[1].x-200,16);
 assert.equal(r.boxes[3].x-r.boxes[2].x-200,8);
});

test('horizontal first and last single pages have enough room to center their visible content',()=>{
 for(const widths of [[180,260,140],[600,160,200]]) {
  const pages=widths.map((width,index)=>({index,width,height:400}));
  const r=layoutReadingPages(pages,{width:400,height:600,mode:1});
  for(const b of [r.boxes[0],r.boxes.at(-1)]) if(b.width<400) {
   const scroll=Math.max(0,Math.min(r.width-400,b.x+(b.width-400)/2));
   assert.ok(Math.abs(b.x+b.width/2-scroll-200)<.01);
  }
 }
});

test('vertical continuous crop refinement preserves the viewport offset from the common axis', () => {
    const viewports = [
        { viewport:{width:800,height:1000}, div:{style:{}} },
        { viewport:{width:950,height:900}, div:{style:{}} },
    ];
    const viewer = {
        _pages:viewports, viewer:{style:{}}, currentScale:1, scrollMode:0, spreadMode:0, currentPageNumber:1,
        container:{clientWidth:500, clientHeight:700, scrollLeft:31, scrollTop:30},
        getPageView(index) {return viewports[index];}
    };
    let crops = [[.1,.15,.8,.93],[.25,.04,.84,.83]];
    const fitting = {viewer, layoutEpoch:0, options:{margin:0}, view:{_pageNavigation:{mode:'continuous'}},
        estimatedBounds:index => crops[index]};
    const layout = new CroppedPageLayout(fitting);
    layout.apply(new Map());
    const axisBefore = layout.width / 2;
    const verticalBefore = layout.boxes[0].y - layout.boxes[0].top;
    fitting.layoutEpoch++;
    crops = [[.18,.19,.88,.97],[.12,.04,.82,.83]];
    layout.apply(new Map(), {preservePosition:true});
    const axisAfter = layout.width / 2;
    for (const box of layout.boxes) assert.equal(box.x + box.width / 2, axisAfter);
    assert.ok(Math.abs((viewer.container.scrollLeft - axisAfter) - (31 - axisBefore)) < 1e-8);
    assert.ok(Math.abs(viewer.container.scrollTop - 30 - (layout.boxes[0].y - layout.boxes[0].top - verticalBefore)) < 1e-8);
});

test('continuous scrolling packs along the available cross axis', () => {
    const pages = Array.from({length:5}, (_, index) => ({index, width:200, height:240}));
    const viewport = {width:500, height:600, pack:true};
    const vertical = layoutReadingPages(pages, {...viewport, mode:0});
    assert.equal(vertical.boxes[0].y, vertical.boxes[1].y);
    assert.ok(vertical.boxes[2].y > vertical.boxes[1].y);
    const horizontal = layoutReadingPages(pages, {...viewport, mode:1});
    assert.equal(horizontal.boxes[0].x, horizontal.boxes[1].x);
    assert.ok(horizontal.boxes[2].x > horizontal.boxes[1].x);
    assert.deepEqual(horizontal.boxes.map(box => box.index), [0,1,2,3,4]);
    const spread = layoutReadingPages(pages, {...viewport, mode:1, spreadMode:1});
    assert.equal(spread.boxes[0].y, spread.boxes[1].y);
    assert.equal(spread.boxes[1].x - spread.boxes[0].x, 208);
});
