import assert from 'node:assert/strict';
import test from 'node:test';
import { navigateWithHardwareButton as move, getHardwareScrollLimits, isHardwareReadingUnitRendered } from '../../src/pdf/hardware-navigation.mjs';

test('EPUB hardware navigation respects document ends and ignores an uninitialized flow', async () => {
	let calls = [];
	let view = {initialized:true,canNavigateToNextPage:()=>false,canNavigateToPreviousPage:()=>true,
		navigateToNextPage(){calls.push('next');},navigateToPreviousPage(){calls.push('previous');}};
	assert.equal(await move(view,true),'none');
	assert.equal(await move(view,false),'page');
	assert.deepEqual(calls,['previous']);
	view.initialized=false;
	assert.equal(await move(view,false),'ignored');
	assert.deepEqual(calls,['previous']);
});

test('a queued page outside the visible reading unit does not block a refresh', () => {
    const rendered = { canvas: {}, renderingState: 3 };
    const views = [
        { id: 1, view: rendered },
        { id: 2, view: { renderingState: 1 } },
        { id: 3, view: { renderingState: 0 } },
    ];
    const viewer = { pagesCount: 6, spreadMode: 0, _getVisiblePages: () => ({ views }) };
    assert.equal(isHardwareReadingUnitRendered(viewer), true);
    views[1].percent = 16;
    assert.equal(isHardwareReadingUnitRendered(viewer, true), false, 'continuous waits for the newly visible sheet');
    assert.equal(isHardwareReadingUnitRendered(viewer), true, 'jumped ignores the adjacent sheet');
    viewer.spreadMode = 1;
    assert.equal(isHardwareReadingUnitRendered(viewer), false, 'wait for the visible partner page');
    views[1].view = rendered;
    assert.equal(isHardwareReadingUnitRendered(viewer), true);
    views.length = 0;
    assert.equal(isHardwareReadingUnitRendered(viewer), false);
});

function fixture({ height = 1800, viewport = 600, pages = 3, mode = 1 } = {}) {
	let container = { clientHeight: viewport, clientWidth: 400, clientTop: 2,
		scrollTop: 0, scrollLeft: 17, getBoundingClientRect: () => ({ top: 40 }) };
	let list = Array.from({ length: pages }, (_, i) => ({
		pdfPage: {}, div: { clientHeight: height, clientTop: 1,
			getBoundingClientRect: () => ({ top: 41 + (mode === 0 ? i * height : 0) - container.scrollTop }) },
	}));
	let viewer = { container, currentPageNumber: 1, currentScale: 2, scrollMode: mode,
		spreadMode: 0, getPageView: i => list[i] };
	let view = { _iframeWindow: { PDFViewerApplication: { pdfViewer: viewer } },
		async _navigateToPage({ direction }) { viewer.currentPageNumber += direction; },
	};
	return { view, viewer, container, list };
}

test('forward steps stay inside page; only the following press at bottom turns', async () => {
	let { view, container, viewer } = fixture();
	assert.equal(await move(view, true, 2 / 3), 'scroll');
	assert.equal(container.scrollTop, 400);
	await move(view, true, 2 / 3); await move(view, true, 2 / 3);
	assert.equal(container.scrollTop, 1200); assert.equal(viewer.currentPageNumber, 1);
	assert.equal(await move(view, true, 2 / 3), 'page');
	assert.equal(viewer.currentPageNumber, 2); assert.equal(container.scrollTop, 0);
	assert.equal(container.scrollLeft, 17); assert.equal(viewer.currentScale, 2);
});

test('last partial step clamps to bottom without skipping visible text', async () => {
	let { view, container, viewer } = fixture({ height: 1700 });
	container.scrollTop = 900;
	assert.equal(await move(view, true, 0.67), 'scroll');
	assert.equal(container.scrollTop, 1100); assert.equal(viewer.currentPageNumber, 1);
});

test('backward scroll clamps to top, then enters previous page at bottom', async () => {
	let { view, container, viewer } = fixture();
	viewer.currentPageNumber = 2; container.scrollTop = 80;
	assert.equal(await move(view, false, 0.5), 'scroll'); assert.equal(container.scrollTop, 0);
	assert.equal(await move(view, false, 0.5), 'page');
	assert.equal(viewer.currentPageNumber, 1); assert.equal(container.scrollTop, 1200);
});

test('fitted whole pages, including centered pages, turn immediately', async () => {
	let { view, viewer, list } = fixture({ height: 400 });
	for (let p of list) p.div.getBoundingClientRect = () => ({ top: 141 });
	assert.equal(await move(view, true), 'page'); assert.equal(viewer.currentPageNumber, 2);
});

test('Android content fitting skips hidden paper margins on the first button press', async () => {
	let {view,viewer,container,list} = fixture({height:1000});
	container.scrollTop = 120;
	view._pageFitting = {active:true, options:{mode:'content'}, applied:{pageIndex:0,scale:2,top:120}};
	assert.deepEqual(getHardwareScrollLimits(view,viewer,list[0]),{min:120,max:120,viewportHeight:600});
	assert.equal(await move(view,true),'page'); assert.equal(viewer.currentPageNumber,2);
});

test('first and last pages cannot move outside document', async () => {
	let { view, viewer, container } = fixture();
	assert.equal(await move(view, false), 'none');
	viewer.currentPageNumber = 3; container.scrollTop = 1200;
	assert.equal(await move(view, true), 'none'); assert.equal(viewer.currentPageNumber, 3);
});

test('zero selects page-only mode; step size uses actual viewport', async () => {
	let { view, viewer, container } = fixture();
	assert.equal(await move(view, true, 0), 'page'); assert.equal(viewer.currentPageNumber, 2);
	await move(view, true, 1 / 3); assert.equal(container.scrollTop, 200);
});

test('fractional pixels near edge do not require an extra tiny scroll', async () => {
	let { view, viewer, container } = fixture(); container.scrollTop = 1199.5;
	assert.equal(await move(view, true), 'page'); assert.equal(viewer.currentPageNumber, 2);
});

test('vertical positions use current page bounds, not document bottom', async () => {
	let { view, viewer, container } = fixture({ mode: 0 });
	viewer.currentPageNumber = 2; container.scrollTop = 2000;
	await move(view, true, 0.5); assert.equal(container.scrollTop, 2300);
	container.scrollTop = 3000; await move(view, true, 0.5);
	assert.equal(viewer.currentPageNumber, 3); assert.equal(container.scrollTop, 3600);
});

test('content fit omits white margins; zoom changes restore full-page bounds', () => {
	let { view, viewer, list } = fixture({ height: 2000 });
	view._contentFit = { margin: 0 };
	view._appliedContentFit = { scale: 2, margin: 0, bounds: [0.1, 0.1, 0.9, 0.9] };
	assert.deepEqual(getHardwareScrollLimits(view, viewer, list[0]), { min: 200, max: 1200, viewportHeight: 600 });
	viewer.currentScale = 3; assert.equal(getHardwareScrollLimits(view, viewer, list[0]).max, 1400);
});

test('content shorter than viewport after cropping turns immediately', async () => {
	let { view, viewer } = fixture({ height: 1800 }); view._contentFit = { margin: 0 };
	view._appliedContentFit = { scale: 2, margin: 0, bounds: [0, 0.2, 1, 0.4] };
	assert.equal(await move(view, true), 'page'); assert.equal(viewer.currentPageNumber, 2);
});

test('pending geometry load is cancelled by manual scrolling and failed loads stay put', async () => {
	let { view, viewer, list, container } = fixture(); list[1].pdfPage = null;
	let resolve; viewer.pdfDocument = { getPage: () => new Promise(r => { resolve = r; }) };
	container.scrollTop = 1200; let result = move(view, true); container.scrollTop = 1100; resolve({});
	assert.equal(await result, 'ignored'); assert.equal(viewer.currentPageNumber, 1);
	container.scrollTop = 1200; viewer.pdfDocument.getPage = async () => { throw Error('load failed'); };
	assert.equal(await move(view, true), 'none');
});

test('invalid geometry and destroyed readers ignore press; EPUB uses own navigation', async () => {
	let { view, container } = fixture(); container.clientHeight = 0;
	assert.equal(await move(view, true), 'ignored'); view._destroyed = true;
	assert.equal(await move(view, true), 'ignored'); let called = 0;
	assert.equal(await move({ navigateToNextPage() { called++; } }, true), 'page'); assert.equal(called, 1);
});

test('an unloaded previous page uses its resolved height for bottom entry', async () => {
	let { view, viewer, list } = fixture();
	viewer.currentPageNumber = 2;
	list[0].pdfPage = null;
	list[0].setPdfPage = data => { list[0].pdfPage = data; list[0].div.clientHeight = 2400; };
	viewer.pdfDocument = { getPage: async () => ({ loaded: true }) };
	assert.equal(await move(view, false), 'page');
	assert.equal(viewer.currentPageNumber, 1);
	assert.equal(viewer.container.scrollTop, 1800);
});

test('content margin is included in scroll limits and changing crop settings invalidates old bounds', () => {
	let { view, viewer, list } = fixture({ height: 2000 });
	view._contentFit = { margin: 0.01 };
	view._appliedContentFit = { scale: 2, margin: 0.01, bounds: [0.1, 0.1, 0.9, 0.9] };
	assert.deepEqual(getHardwareScrollLimits(view, viewer, list[0]), { min: 196, max: 1204, viewportHeight: 600 });
	view._contentFit.margin = 0.04;
	assert.deepEqual(getHardwareScrollLimits(view, viewer, list[0]), { min: 0, max: 1400, viewportHeight: 600 });
});

test('spread SmartScroll uses the taller partner and advances to the next pair',async()=>{
 const {view,viewer,container}=fixture({pages:4});viewer.pagesCount=4;viewer.spreadMode=1;
 view._pageFitting={active:true,layout:{boxes:[
  {x:0,y:100,width:200,height:300},{x:212,y:100,width:200,height:1500},
  {x:0,y:1612,width:200,height:300},{x:212,y:1612,width:200,height:800}]}};
 view._navigateToPage=async({direction})=>{viewer.currentPageNumber+=direction*2;};
 assert.deepEqual(getHardwareScrollLimits(view,viewer,viewer.getPageView(0)),{min:100,max:1000,viewportHeight:600});
 container.scrollTop=100;assert.equal(await move(view,true),'scroll');assert.equal(container.scrollTop,500);
 container.scrollTop=1000;assert.equal(await move(view,true),'page');assert.equal(viewer.currentPageNumber,3);
 assert.equal(container.scrollTop,1612);
});

for (const mode of [0,1,2]) test(`continuous mode ${mode} crosses page boundaries by exactly the requested viewport fraction`,async()=>{
 const {view,viewer,container}=fixture({mode});
 view._pageNavigation={mode:'continuous'};
 container.scrollHeight=5400;container.scrollWidth=3600;
 container.scrollTop=1180;container.scrollLeft=1180;
 const axis=mode===1?'scrollLeft':'scrollTop';
 let turns=0;view._navigateToPage=()=>turns++;
 assert.equal(await move(view,true,.5),'scroll');
 assert.equal(container[axis],1180+(mode===1?200:300));
 assert.equal(turns,0);
 assert.equal(await move(view,false,.5),'scroll');assert.equal(container[axis],1180);
 container[axis]=mode===1?3200:4800;
 assert.equal(await move(view,true,.5),'none');assert.equal(turns,0);
});

test('horizontal continuous keys use fitted crop centers instead of fractional offsets', async () => {
    const {view,viewer,container}=fixture({mode:1});
    viewer.pagesCount=3;
    container.scrollWidth=1450;
    const boxes=[0,410,825].map((x,i)=>({x,y:0,width:400-i*5,height:600}));
    view._pageFitting={active:true,layout:{boxes}};
    view._pageNavigation={mode:'continuous',centerCurrentPage({force}) {
        assert.equal(force,true);
        const box=boxes[viewer.currentPageNumber-1];
        container.scrollLeft=box.x+(box.width-container.clientWidth)/2;
    }};
    for (const [next,expected] of [[true,407.5],[true,820],[false,407.5],[false,0]]) {
        assert.equal(await move(view,next,2/3),'page');
        assert.equal(container.scrollLeft,expected);
    }
    assert.equal(await move(view,false,2/3),'none');
});
