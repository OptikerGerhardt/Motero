const { chromium } = require('playwright');
const fs = require('fs');
const http = require('http');
const path = require('path');
const assert = require('assert/strict');
const root = path.resolve(__dirname, '../build/android');
const fixture = path.resolve(__dirname, '../test/fixtures/boox-pages.pdf');
const problem = process.env.BOOX_PROBLEM_PDF;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript',
 '.css': 'text/css', '.pdf': 'application/pdf', '.wasm': 'application/wasm' };

(async () => {
 const server = http.createServer((req, res) => {
  const name = new URL(req.url, 'http://localhost').pathname;
  const file = name === '/fixture.pdf' ? fixture : name === '/problem.pdf' ? problem : path.join(root, name);
  if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end(); return; }
  res.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
  fs.createReadStream(file).pipe(res);
 });
 await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
 const origin = 'http://127.0.0.1:' + server.address().port;
 const browser = await chromium.launch({ executablePath: process.env.BOOX_TEST_BROWSER,
  headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
 const page = await browser.newPage({ viewport: { width: 600, height: 800 }, isMobile: true, hasTouch: true });
 const errors = [];
 page.on('pageerror', error => { errors.push(error.message); console.error('PAGE ERROR', error.stack); });
 page.setDefaultTimeout(30000);
 const cdp = await page.context().newCDPSession(page);
 const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type,
  touchPoints: points.map((p, i) => ({ ...p, id: i + 1, radiusX: 2, radiusY: 2 })) });
 async function tap(point) { await touch('touchStart', [point]); await touch('touchEnd', []); await page.waitForTimeout(450); }
 async function open(pdf = '/fixture.pdf', extra = {}) {
  await page.goto(origin + '/view.html');
  await page.evaluate(() => {
   window.testMessages = [];
   const channel = new MessageChannel();
   channel.port1.onmessage = e => window.testMessages.push(JSON.parse(e.data));
   window.postMessage('initPort', '*', [channel.port2]);
  });
  await page.waitForFunction(() => window.testMessages.some(x => x.message?.event === 'onInitialized'));
  await page.evaluate(({ origin, pdf, extra }) => window.createView(btoa(JSON.stringify({
   type: 'pdf', url: origin + pdf, annotations: [], directHighlight: true,
   viewState: { pageIndex: 0, scale: 'page-width', scrollMode: 2, spreadMode: 0 }, ...extra,
  }))), { origin, pdf, extra });
  await page.waitForFunction(() => window._view?._view?._resolveInitializedPromise === null);
  await page.evaluate(() => window._view._view._ensureBasicPageData(0));
  await page.waitForTimeout(250);
 }
 try {
  await open();
  const points = await page.evaluate(() => {
   const v=window._view._view,p=v._iframeWindow.PDFViewerApplication.pdfViewer.getPageView(0);
   const r=p.div.getBoundingClientRect(),f=v._iframe.getBoundingClientRect();
   return [1,25].map(i=>{
    const c=v._pdfPages[0].chars[i].rect,q=p.viewport.convertToViewportPoint((c[0]+c[2])/2,(c[1]+c[3])/2);
    return {x:f.left+r.left+q[0],y:f.top+r.top+q[1]};
   });
  });
  async function inspectPreview(color,type) {
   await page.waitForFunction(()=>window._view._view._directHighlight.magnifier.canvas?.isConnected);
   const actual=await page.evaluate(()=>{
    const v=window._view._view,d=v._directHighlight,m=d.magnifier,items=[];
    v._pages.find(p=>p.pageIndex===0)._pushSelection(items);
    // Capture the real lens canvas paint, rather than trusting the color
    // argument alone. Existing alpha and page renderer remain unchanged.
    const ctx=m.canvas.getContext('2d'),fill=ctx.fillRect,paint=[];
    ctx.fillRect=function(...args){if(this.globalAlpha===.3)paint.push(this.fillStyle);return fill.apply(this,args);};
    try{m.paint();}finally{ctx.fillRect=fill;}
    return {items:items.map(i=>({kind:i.kind,color:i.color})),lens:paint,
     frameColor:m.point?.color,ranges:JSON.parse(JSON.stringify(v._selectionRanges)),count:v._annotations.length};
   });
   assert.equal(actual.count,0,'preview must not persist an annotation');
   assert.ok(actual.items.length,'page must paint selection');
   assert.ok(actual.items.every(i=>i.color?.toLowerCase()===color),JSON.stringify(actual.items));
   assert.equal(actual.frameColor,color);
   assert.ok(actual.lens.length && actual.lens.every(c=>c.toLowerCase()===color),JSON.stringify(actual.lens));
   assert.ok(actual.ranges.length && !actual.ranges[0].collapsed);
   return actual.ranges;
  }
  for(const [color,tool] of [['#5fb236',null],['#e56eee',null],['#a28ae5','highlight'],['#2ea8e5',null]]){
   await page.evaluate(({color,tool})=>{
    window.setReaderHighlightColor(tool?'#ffd400':color);
    if(tool)window.setTool({type:tool,color});else window.clearTool();
   },{color,tool});
   await touch('touchStart',[points[0]]);
   await page.waitForFunction(()=>window._view._view._directHighlight.gesture.active);
   await inspectPreview(color,tool||'highlight');
   for(let i=1;i<=8;i++)await touch('touchMove',[{x:points[0].x+(points[1].x-points[0].x)*i/8,y:points[0].y}]);
   const ranges=await inspectPreview(color,tool||'highlight');
   await touch('touchEnd',[]);
   await page.waitForFunction(()=>window._view._view._annotations.length===1);
   const saved=await page.evaluate(()=>window._view._view._annotations[0]);
   assert.equal(saved.color,color);assert.equal(saved.type,'highlight');
   assert.deepEqual(saved.position.rects,ranges[0].position.rects);
   assert.equal(await page.evaluate(()=>!!window._view._view._directHighlight.magnifier.box),false);
   await page.evaluate(id=>{const r=window._view;r._view._booxReader.closePalette();r.selectAnnotations([]);r.deleteAnnotations([id]);},saved.id);
   await page.waitForFunction(()=>window._view._view._annotations.length===0);
  }
  await touch('touchStart',[points[0]]);
  await page.waitForFunction(()=>window._view._view._directHighlight.gesture.active);
  await inspectPreview('#2ea8e5','highlight');
  await touch('touchCancel',[]);
  await page.waitForFunction(()=>!window._view._view._directHighlight.gesture.active);
  assert.deepEqual(await page.evaluate(()=>({count:window._view._view._annotations.length,ranges:window._view._view._selectionRanges.length,lens:!!window._view._view._directHighlight.magnifier.box})),{count:0,ranges:0,lens:false});
  const loupeColors = await page.evaluate(async () => {
   const reader = window._view, v = reader._view;
   const page = v._iframeWindow.PDFViewerApplication.pdfViewer.getPageView(0);
   const canvas = page.canvas.getBoundingClientRect();
   const rect = v._pdfPages[0].chars[1].rect;
   const center = page.viewport.convertToViewportPoint((rect[0]+rect[2])/2,(rect[1]+rect[3])/2);
   const purple = reader._annotationManager.addAnnotation({type:'highlight', color:'#a28ae5', pageLabel:'1',
    sortIndex:'00000|00001|00001', position:{pageIndex:0,rects:[rect]}, text:'Saved purple'});
   const green = reader._annotationManager.addAnnotation({type:'highlight', color:'#5fb236', pageLabel:'1',
    sortIndex:'00000|00002|00001', position:{pageIndex:0,rects:[rect]}, text:'Saved green'});
   const m = v._directHighlight.magnifier;
   m.show({clientX:canvas.left+center[0],clientY:canvas.top+center[1]}, {pageIndex:0},
    [{position:{pageIndex:0,rects:[rect]}}], '#2ea8e5');
   await new Promise(resolve => v._iframeWindow.requestAnimationFrame(resolve));
   const ctx = m.canvas.getContext('2d'), fill = ctx.fillRect;
   const colors = [];
   ctx.fillRect = function(...args) { colors.push(this.fillStyle); return fill.apply(this,args); };
   let creating, resizing;
   try {
    m.paint();
    creating = colors.splice(0);
    v.action = {type:'updateAnnotationRange',annotation:green};
    m.paint();
    resizing = colors.splice(0);
   } finally {
    v.action = null;
    ctx.fillRect = fill;
    m.hide();
    reader.deleteAnnotations([purple.id,green.id]);
   }
   return {creating,resizing};
  });
  assert.ok(loupeColors.creating.includes('#a28ae5') && loupeColors.creating.includes('#5fb236'));
  assert.ok(loupeColors.resizing.includes('#a28ae5') && loupeColors.resizing.includes('#2ea8e5'));
  assert.ok(!loupeColors.resizing.includes('#5fb236'), 'the active range replaces its saved shape');
  console.log('PASS the PDF lens shows saved colors during creation and handle editing');
  const tags = [{name:'Review',color:'#a28ae5'}, {name:'Important',color:'#ff6666'}];
  await open('/fixture.pdf', {quickTags:tags, deviceProfile:{protectReaderEdges:true}});
  await page.evaluate(tags=>window.setFloatingQuickTags(tags,'#dce4f7'),tags);
  await touch('touchStart',[points[0]]);
  await page.waitForFunction(()=>window._view._view._directHighlight.gesture.active);
  await touch('touchMove',[{x:points[0].x+40,y:points[0].y}]);
  await page.waitForFunction(()=>window.testMessages.some(m=>m.message?.event==='onReaderEdgeState' && m.message.params.active));
  await touch('touchEnd',[]);
  const palette = page.frameLocator('#view iframe').getByRole('toolbar',{name:'Annotation'});
  const review = palette.getByRole('button',{name:'Review',exact:true});
  const important = palette.getByRole('button',{name:'Important',exact:true});
  await review.waitFor();
  await palette.evaluate(node => { node.ownerDocument.defaultView.testPalette = node; });
  assert.equal(await review.getAttribute('aria-pressed'),'false');
  await review.tap();
  assert.equal(await review.getAttribute('aria-pressed'),'true');
  assert.equal(await review.evaluate(node=>getComputedStyle(node).backgroundColor),'rgb(220, 228, 247)');
  await important.tap();
  assert.equal(await review.getAttribute('aria-pressed'),'true');
  assert.equal(await important.getAttribute('aria-pressed'),'true');
  await page.waitForFunction(()=>window.testMessages.some(m=>m.message?.event==='onSaveAnnotations'
   && m.message.params.annotations.some(a=>a.tags?.some(tag=>tag.name==='Review')
    && a.tags.some(tag=>tag.name==='Important'))));
  await review.tap();
  assert.equal(await review.getAttribute('aria-pressed'),'false');
  assert.equal(await review.evaluate(node=>getComputedStyle(node).backgroundColor),'rgba(0, 0, 0, 0)');
  assert.equal(await important.getAttribute('aria-pressed'),'true');
  assert.equal(await palette.evaluate(node => node === node.ownerDocument.defaultView.testPalette),true);
  await palette.locator('button[data-color="#2ea8e5"]').tap();
  await palette.waitFor({state:'detached'});
  await page.waitForFunction(()=>window.testMessages.some(m=>m.message?.event==='onSaveAnnotations'
   && m.message.params.annotations.some(a=>a.color==='#2ea8e5' && a.tags?.length===1
    && a.tags[0].name==='Important')));
  const outsidePalette = await page.evaluate(() => {
   const view = window._view._view;
   view._booxReader.showPalette(view._annotations);
   const frame = view._iframe.getBoundingClientRect();
   return {x:frame.left+frame.width/2,y:frame.bottom-30};
  });
  await review.tap();
  await tap(outsidePalette);
  await palette.waitFor({state:'detached'});
  await page.waitForFunction(()=>window._view._view._annotations[0].tags.length===2);
  console.log('PASS PDF Quick Tags stay in the same palette and retain combinations after color selection or an outside tap');

  await open('/fixture.pdf', {pageNavigation:'jumped'});
  await page.evaluate(()=>{window.turnPageWithHardwareButton(true,0,true).then(result=>window.pageKeyResult=result);});
  const refresh = await (await page.waitForFunction(()=>window.testMessages.find(m=>m.message?.event==='onPageKeyRefreshReady')?.message.params.request)).jsonValue();
  assert.equal(await page.evaluate(()=>window.pageKeyResult),undefined,'wait for the native refresh acknowledgement');
  await page.evaluate(id=>window.finishPageKeyRefresh(id),refresh);
  await page.waitForFunction(()=>window.pageKeyResult==='page');
  assert.equal(await page.evaluate(()=>window.testMessages.filter(m=>m.message?.event==='onPageKeyRefreshReady').length),1);
  await page.evaluate(async () => {
   const v = window._view._view;
   const viewer = v._iframeWindow.PDFViewerApplication.pdfViewer;
   await v._navigateToPage({pageIndex:viewer.pagesCount-1});
   window.pageKeyResult = await window.turnPageWithHardwareButton(true,0,true);
  });
  assert.equal(await page.evaluate(()=>window.pageKeyResult),'none');
  assert.equal(await page.evaluate(()=>window.testMessages.filter(m=>m.message?.event==='onPageKeyRefreshReady').length),1);
  console.log('PASS hardware navigation acknowledges one refresh and skips it at the document boundary');
  assert.deepEqual(errors,[]);
  console.log('PASS PDF direct-highlight first/update frames, lens paint, save, next color and cancel');
 }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
