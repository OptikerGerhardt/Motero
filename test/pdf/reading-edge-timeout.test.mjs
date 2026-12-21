import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const source=(await readFile(new URL('../../src/pdf/boox-reader.js',import.meta.url),'utf8')).replace(/^import .*;$/mg,'');
const {PDFBooxReader}=await import('data:text/javascript,'+encodeURIComponent(source));
test('reading edge expires after five seconds and a new edge gets its own lifetime', t=>{
    t.mock.timers.enable({apis:['setTimeout']});
    const elements=[];
    const p={pdfPage:{},viewport:{convertToViewportPoint:()=>[0,100]},div:{getBoundingClientRect:()=>({top:0}),append:e=>elements.push(e)}};
    const instance=Object.create(PDFBooxReader.prototype);
    const viewer={currentScale:1,getPageView:()=>p,container:{getBoundingClientRect:()=>({top:0,bottom:800})}};
    Object.assign(instance,{view:{_destroyed:false},win:{setTimeout,clearTimeout,PDFViewerApplication:{pdfViewer:viewer}},
        doc:{createElement:()=>({style:{},setAttribute(){},remove(){this.removed=true;}})}});
    instance.showEdge({scale:1,pageIndex:0,point:[0,100]});
    t.mock.timers.tick(4999);assert.ok(instance.edgeElement);
    t.mock.timers.tick(1);assert.equal(instance.edgeElement,null);assert.equal(elements[0].removed,true);
    instance.showEdge({scale:1,pageIndex:0,point:[0,100]});t.mock.timers.tick(4000);
    instance.showEdge({scale:1,pageIndex:0,point:[0,100]});t.mock.timers.tick(1000);assert.ok(instance.edgeElement);
    instance.clearNavigation();t.mock.timers.tick(5000);assert.equal(instance.edgeElement,null);
});

test('continuous edge in a cropped gutter resolves to the first visible part of the next page', () => {
    const reader = Object.create(PDFBooxReader.prototype);
    const page = (id, top) => ({ id, pdfPage: {}, getPagePoint: (x,y) => [x,y],
        div: { clientTop: 0, clientHeight: 600, getBoundingClientRect: () => ({ top }) } });
    const first = page(1, -150), second = page(2, 370);
    const container = { clientTop: 0, clientHeight: 400, scrollTop: 150,
        getBoundingClientRect: () => ({ top: 0 }) };
    const viewer = { container, currentScale: 1, scrollMode: 0,
        _getVisiblePages: () => ({ views: [{view:first},{view:second}] }) };
    Object.assign(reader, {view: { _pageNavigation: {mode:'continuous'},
        _pageFitting: {layout:{boxes:[{bottom:60},{top:40}]}} }, win:{PDFViewerApplication:{pdfViewer:viewer}}});
    const edge = reader.captureEdge(true);
    assert.equal(edge.offset, 550);
    container.scrollTop += 200;
    first.div.getBoundingClientRect = () => ({top:-350});
    second.div.getBoundingClientRect = () => ({top:170});
    const resolved = reader.resolveEdge(edge);
    assert.equal(resolved.pageIndex,1);
    assert.deepEqual(resolved.point,[0,40]);
});
