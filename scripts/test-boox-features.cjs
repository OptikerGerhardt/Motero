const { chromium } = require('playwright');
const fs = require('fs');
const http = require('http');
const path = require('path');
const assert = require('assert/strict');
const root = path.resolve(__dirname, '../build/android');
const fixture = path.resolve(__dirname, '../test/fixtures/boox-pages.pdf');
const problem = process.env.BOOX_PROBLEM_PDF;
// Minimal synthetic PDF, no external text or binary fixture required.
function syntheticPDF(stream) {
 const objects = [
  '<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  '<< /Length ' + Buffer.byteLength(stream) + ' >>\nstream\n' + stream + 'endstream'
 ];
 let pdf = '%PDF-1.4\n'; const offsets = [0];
 for (const [i, object] of objects.entries()) {
  offsets.push(Buffer.byteLength(pdf)); pdf += (i + 1) + ' 0 obj\n' + object + '\nendobj\n';
 }
 const xref = Buffer.byteLength(pdf);
 pdf += 'xref\n0 ' + offsets.length + '\n0000000000 65535 f \n'
  + offsets.slice(1).map(n => String(n).padStart(10, '0') + ' 00000 n \n').join('')
  + 'trailer\n<< /Size ' + offsets.length + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
 return Buffer.from(pdf);
}
const punctuationFixture = syntheticPDF('BT /F1 38 Tf 125 550 Td (Alpha\\(word\\),next.) Tj ET\n');
const switchingFixture = syntheticPDF('BT /F1 28 Tf 125 590 Td (First selected highlight) Tj 0 -200 Td (Second separate highlight) Tj ET\n');

const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript',
 '.css': 'text/css', '.pdf': 'application/pdf', '.wasm': 'application/wasm' };

(async () => {
 const server = http.createServer((req, res) => {
  const name = new URL(req.url, 'http://localhost').pathname;
  if (name === '/punctuation.pdf') {
   res.setHeader('Content-Type', 'application/pdf'); res.end(punctuationFixture); return;
  }
  if (name === '/switching.pdf') {
   res.setHeader('Content-Type', 'application/pdf'); res.end(switchingFixture); return;
  }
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
 const state = () => page.evaluate(() => {
  const view = window._view._view, v = view._iframeWindow.PDFViewerApplication.pdfViewer;
  const p = v.getPageView(v.currentPageNumber - 1), c = v.container;
  return { page: v.currentPageNumber, scale: v.currentScale, mode: v.scrollMode,
   x: c.scrollLeft - p.div.offsetLeft - p.div.clientLeft,
   y: c.scrollTop - p.div.offsetTop - p.div.clientTop,
   overview: view._booxReader.isOverview(), reading: view._booxReader.readingScale };
 });
 try {
  // Both navigation directions and both scrolling layouts retain a manually
  // chosen horizontal crop. This reproduces the original page-turn failure.
  for (const pdf of problem ? ['/fixture.pdf', '/problem.pdf'] : ['/fixture.pdf']) {
   for (const mode of [0, 2]) {
    await open(pdf);
    await page.evaluate(mode => {
     const v = window._view._view._iframeWindow.PDFViewerApplication.pdfViewer;
     v.scrollMode = mode; v.currentScale = 1.5;
     const p = v.getPageView(0); v.container.scrollLeft = p.div.offsetLeft + p.div.clientLeft + 80;
    }, mode);
    await page.waitForTimeout(100);
    const before = await state();
    await page.evaluate(() => window.turnPageWithHardwareButton(true, 0));
    await page.waitForTimeout(150);
    let after = await state();
    assert.equal(after.page, 2); assert.ok(Math.abs(after.x - before.x) < 2, JSON.stringify({ before, after }));
    assert.equal(after.scale, before.scale);
    await page.evaluate(() => window.turnPageWithHardwareButton(false, 0));
    await page.waitForTimeout(150);
    after = await state();
    assert.equal(after.page, 1); assert.ok(Math.abs(after.x - before.x) < 2);
    console.log('PASS pan', pdf, mode, before.x, after.x);
   }
  }
  if (problem) {
   await open('/problem.pdf');
   await page.evaluate(async () => {
    const view = window._view._view, v = view._iframeWindow.PDFViewerApplication.pdfViewer;
    await view.navigate({ pageIndex: 249 });
    view.setContentFit({ margin: 0.01 }); await view.fitToContent({ margin: 0.01 });
   });
   const fitted = await state();
   await page.evaluate(() => window.turnPageWithHardwareButton(true, 0));
   await page.waitForTimeout(150);
   const next = await state();
   assert.equal(next.page, 251); assert.equal(next.scale, fitted.scale);
   assert.ok(Math.abs(next.x - fitted.x) < 2, JSON.stringify({ fitted, next }));
   await page.evaluate(() => window.turnPageWithHardwareButton(false, 0));
   await page.waitForTimeout(150);
   const previous = await state();
   assert.equal(previous.page, 250); assert.ok(Math.abs(previous.x - fitted.x) < 2);
   console.log('PASS Fit to Content pan in body pages of problem PDF', fitted.x, previous.x);
  }
  await open();
  await page.evaluate(() => {
   const v = window._view._view._iframeWindow.PDFViewerApplication.pdfViewer;
   v.currentScale = 1.5; v.container.scrollTop = 8;
  });
  const edge = await page.evaluate(async () => {
   const view = window._view._view, v = view._iframeWindow.PDFViewerApplication.pdfViewer, c = v.container;
   const oldTop = c.scrollTop, oldBottom = c.getBoundingClientRect().bottom;
   await window.turnPageWithHardwareButton(true, 2 / 3);
   const line = view._booxReader.edgeElement;
   return { expected: oldBottom - (c.scrollTop - oldTop), actual: line?.getBoundingClientRect().top,
    page: v.currentPageNumber, pointerEvents: line && getComputedStyle(line).pointerEvents,
    opacity: line && getComputedStyle(line).opacity };
  });
  assert.equal(edge.page, 1); assert.ok(Math.abs(edge.actual - edge.expected) < 4, JSON.stringify(edge));
  assert.equal(edge.pointerEvents, 'none');
  assert.equal(edge.opacity, '0.5');
  console.log('PASS reading edge', edge);
  assert.equal(await page.evaluate(()=>!!window._view._view._iframeWindow.document.querySelector('.motero-reading-position-cue')),false,'manual zoom without Fit to Width has no reading oval');
  await page.setViewportSize({ width: 600, height: 856 });
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => !!window._view._view._booxReader.edgeElement?.isConnected), true);
  await page.setViewportSize({ width: 600, height: 800 });
  await page.waitForTimeout(200);
  console.log('PASS reading edge survives native-bar height changes');
  const reverseEdge = await page.evaluate(async () => {
   const view = window._view._view, v = view._iframeWindow.PDFViewerApplication.pdfViewer, c = v.container;
   const oldTop = c.scrollTop, oldViewportTop = c.getBoundingClientRect().top;
   await window.turnPageWithHardwareButton(false, 1 / 3);
   return { expected: oldViewportTop + oldTop - c.scrollTop,
    actual: view._booxReader.edgeElement?.getBoundingClientRect().top };
  });
  assert.ok(Math.abs(reverseEdge.actual - reverseEdge.expected) < 4, JSON.stringify(reverseEdge));
  console.log('PASS reverse reading edge', reverseEdge);
  await page.evaluate(() => window.turnPageWithHardwareButton(true, 0));
  assert.equal(await page.evaluate(() => !!window._view._view._booxReader.edgeElement), false);
  await open();
  await page.evaluate(() => window._view._view._iframeWindow.PDFViewerApplication.pdfViewer.currentScale = 1.5);
  await touch('touchStart', [{ x: 300, y: 550 }]);
  for (let i = 1; i <= 8; i++) {
   await touch('touchMove', [{ x: 300, y: 550 - i * 20 }]);
   await page.waitForTimeout(35);
  }
  await touch('touchEnd', []); await page.waitForTimeout(500);
  assert.ok(await page.evaluate(() => !!window._view._view._booxReader.edgeElement));
  assert.equal(await page.evaluate(() => window._view._view._annotations.length), 0);
  console.log('PASS reading edge after free swipe without accidental annotation');

  // #61: exact caret at the edge of an adjacent word must not snap across
  // that word when a real touch handle drag is adjusting punctuation.
  await open('/punctuation.pdf');
  const seed = await page.evaluate(() => {
   const reader = window._view, v = reader._view, chars = v._pdfPages[0].chars;
   const all = chars.map(c => c.c).join(''), first = all.indexOf('Alpha(word),next.');
   if (first < 0) throw Error('Synthetic punctuation extraction failed: ' + all);
   const selected = chars.slice(first + 6, first + 10);
   const rect = [Math.min(...selected.map(c => c.inlineRect[0])),
    Math.min(...selected.map(c => c.inlineRect[1])), Math.max(...selected.map(c => c.inlineRect[2])),
    Math.max(...selected.map(c => c.inlineRect[3]))];
   const a = reader.addAnnotation({type:'highlight',color:'#5fb236',text:'word',comment:'keep',
    tags:[{name:'test'}],sortIndex:'00000|000006|00000',pageLabel:'1',position:{pageIndex:0,rects:[rect]}});
   reader.selectAnnotations([a.id]);
   return {id:a.id,first,color:a.color,comment:a.comment,tags:a.tags};
  });
  const savedAnnotation = () => page.evaluate(id => window._view._view._annotations.find(a => a.id === id), seed.id);
  async function dragPunctuation(side, index, fraction, expected) {
   const messagesBefore = await page.evaluate(() => window.testMessages.length);
   const points = await page.evaluate(({id,first,side,index,fraction}) => {
    const v=window._view._view, a=v._annotations.find(a=>a.id===id);
    const pv=v._iframeWindow.PDFViewerApplication.pdfViewer.getPageView(0);
    const p=pv.div.getBoundingClientRect(), f=v._iframe.getBoundingClientRect();
    const fromRect=a.position.rects[side==='start'?0:a.position.rects.length-1];
    const toRect=v._pdfPages[0].chars[first+index].rect;
    const point=(x,y)=>{const q=pv.viewport.convertToViewportPoint(x,y);return{x:f.left+p.left+q[0],y:f.top+p.top+q[1]};};
    const from=point(fromRect[side==='start'?0:2],(fromRect[1]+fromRect[3])/2);
    const to=point(toRect[0]+fraction*(toRect[2]-toRect[0]),(toRect[1]+toRect[3])/2);
    const pos=v.pointerEventToPosition({clientX:from.x-f.left,clientY:from.y-f.top});
    if(v.getSelectedAnnotationAction(a,pos)?.type!=='updateAnnotationRange')throw Error('Handle hit not detected');
    return {from,to};
   },{...seed,side,index,fraction});
   await touch('touchStart',[points.from]);
   for(let i=1;i<=5;i++){
    await touch('touchMove',[{x:points.from.x+(points.to.x-points.from.x)*i/5,
     y:points.from.y+(points.to.y-points.from.y)*i/5}]);await page.waitForTimeout(85);
   }
   await touch('touchEnd',[]);
   await page.waitForFunction(({id,expected})=>window._view._view._annotations.find(a=>a.id===id)?.text.replace(/\s/g,'')===expected,{id:seed.id,expected});
   const a=await savedAnnotation();
   assert.equal(a.color,seed.color);assert.equal(a.comment,seed.comment);assert.deepEqual(a.tags,seed.tags);
   await page.waitForFunction(({id,text,after})=>window.testMessages.slice(after).some(m=>m.message?.event==='onSaveAnnotations'
    &&m.message.params.annotations.some(a=>a.id===id&&a.text===text)),{id:seed.id,text:a.text,after:messagesBefore});
  }
  await dragPunctuation('end',12,.2,'word),');
  await dragPunctuation('start',4,.8,'(word),');
  // Approach the same punctuation boundaries from an expanded range.
  // Shortening must not snap back across the punctuation into the adjacent
  // word, and the save callback must describe the new edit, not an older one.
  await dragPunctuation('end',14,.8,'(word),next');
  const expandedRight=await savedAnnotation();
  await dragPunctuation('end',10,.2,'(word');
  assert.notDeepEqual((await savedAnnotation()).position,expandedRight.position,'end handle must actually shorten the range');
  await dragPunctuation('start',2,.2,'Alpha(word');
  const expandedLeft=await savedAnnotation();
  await dragPunctuation('start',6,.2,'word');
  assert.notDeepEqual((await savedAnnotation()).position,expandedLeft.position,'start handle must actually shorten the range');
  // Restore the punctuation-inclusive range and reopen from the latest save.
  await dragPunctuation('end',12,.2,'word),');
  await dragPunctuation('start',4,.8,'(word),');
  const punctuationSaved=await savedAnnotation();
  await open('/punctuation.pdf',{annotations:[punctuationSaved]});
  assert.deepEqual((await savedAnnotation()).position,punctuationSaved.position);
  assert.equal((await savedAnnotation()).text,punctuationSaved.text);
  console.log('PASS PDF touch handles preserve punctuation before adjacent words and survive reopen');

  // One completed hold/drag creates one annotation; the palette changes its
  // existing ID instead of creating a duplicate.
  await open();
  const points = await page.evaluate(() => {
   const view = window._view._view, p = view._iframeWindow.PDFViewerApplication.pdfViewer.getPageView(0);
   const r = p.div.getBoundingClientRect(), outer = view._iframe.getBoundingClientRect();
   function at(i) { const rect = view._pdfPages[0].chars[i].rect;
    const xy = p.viewport.convertToViewportPoint((rect[0] + rect[2]) / 2, (rect[1] + rect[3]) / 2);
    return { x: r.left + outer.left + xy[0], y: r.top + outer.top + xy[1] }; }
   return [at(1), at(25)];
  });
  await touch('touchStart', [points[0]]); await page.waitForTimeout(600);
  for (let i = 1; i <= 8; i++) await touch('touchMove', [{
   x: points[0].x + (points[1].x - points[0].x) * i / 8, y: points[0].y }]);
  await touch('touchEnd', []); await page.waitForTimeout(200);
  const first = await page.evaluate(() => window._view._view._annotations.map(x => ({ id: x.id, color: x.color })));
  assert.equal(first.length, 1);
  const palette = page.frameLocator('iframe').locator('.boox-highlight-palette');
  await palette.waitFor({ state: 'visible' });
  await palette.locator('button[data-color="#2ea8e5"]').click();
  const recolored = await page.evaluate(() => window._view._view._annotations.map(x => ({ id: x.id, color: x.color })));
  assert.deepEqual(recolored, [{ id: first[0].id, color: '#2ea8e5' }]);
  assert.equal(await palette.count(), 0);
  console.log('PASS immediate palette, same annotation ID');
  // A deliberate outside tap must dismiss both the palette and its selection.
  const beforeDismiss = await page.evaluate(() => {
   const reader = window._view, v = reader._view, a = v._annotations[0];
   reader.selectAnnotations([a.id]); v._booxReader.showPalette([a]);
   return JSON.parse(JSON.stringify(v._annotations));
  });
  const blank = await page.evaluate(() => {
   const v = window._view._view, f = v._iframe.getBoundingClientRect();
   for (let y = Math.floor(f.height * .55); y < f.height * .8; y += 15) {
    for (let x = Math.floor(f.width * .3); x < f.width * .7; x += 15) {
     const event = { clientX: x, clientY: y };
     const pos = v.pointerEventToPosition(event);
     const target = v._iframeWindow.document.elementFromPoint(x, y);
     if (pos && target && !target.closest('.boox-highlight-palette')
       && !v.getSelectableAnnotations(pos)?.length
       && !v.getSelectedAnnotationAction(v.getSelectedAnnotations()[0], pos)) {
      return { x: f.left + x, y: f.top + y };
     }
    }
   }
   throw Error('No unselected PDF page point outside palette');
  });

  // Model an interrupted physical contact with real PDF handler events.
  // Measure callbacks only after interruption, not those caused by reset itself.
  const interrupted = await page.evaluate(({blank,id})=>{
   const v=window._view._view,w=v._iframeWindow,f=v._iframe.getBoundingClientRect();
   const x=blank.x-f.left,y=blank.y-f.top,target=w.document.elementFromPoint(x,y);
   const dispatch=(type,pointerId=91)=>target.dispatchEvent(new w.PointerEvent(type,{
    bubbles:true,cancelable:true,composed:true,pointerType:'touch',pointerId,
    isPrimary:true,button:0,buttons:type==='pointerdown'?1:0,clientX:x,clientY:y
   }));
   const results=[];
   for(const mode of ['blur','resetAndroidInput']){
    window._view.selectAnnotations([id]);v._booxReader.showPalette([v._annotations.find(a=>a.id===id)]);
    dispatch('pointerdown');
    if(v._paletteDismissPointer!==91 || !v._paletteAnnotationTap)throw Error('no pending PDF dismissal');
    if(mode==='blur')w.dispatchEvent(new w.Event('blur'));
    else v.resetAndroidInput();
    const calls=[],select=v._onSelectAnnotations,popup=v._onSetAnnotationPopup;
    v._onSelectAnnotations=(...args)=>{calls.push('select');return select(...args);};
    v._onSetAnnotationPopup=(...args)=>{calls.push('popup');return popup(...args);};
    try {
     const drained=!dispatch('pointerup');
     results.push({mode,calls,drained,pending:v._paletteDismissPointer??null});
    }finally{v._onSelectAnnotations=select;v._onSetAnnotationPopup=popup;}
   }
   window._view.selectAnnotations([id]);v._booxReader.showPalette([v._annotations.find(a=>a.id===id)]);
   return results;
  },{blank,id:first[0].id});
  for(const result of interrupted){
   assert.deepEqual(result.calls,[],result.mode+': abandoned PDF contact must not select or open a popup');
   assert.equal(result.drained,true,'abandoned release must be consumed');
   assert.equal(result.pending,null,'abandoned release must clear pointer ownership');
  }
  const dismissStart = await page.evaluate(() => window.testMessages.length);
  await tap(blank);
  assert.equal(await palette.count(), 0);
  assert.deepEqual(await page.evaluate(() => window._view.getSelectedAnnotationIDs()), []);
  await page.waitForFunction(start => window.testMessages.slice(start).some(m =>
   m.message?.event === 'onSelectAnnotations' && m.message.params.ids.length === 0), dismissStart);
  assert.deepEqual(await page.evaluate(() => JSON.parse(JSON.stringify(window._view._view._annotations))), beforeDismiss);
  console.log('PASS one outside tap deselects PDF annotation without modifying it');
  const beforeFirstTap = await page.evaluate(() => window.testMessages.length);
  await tap(points[0]);
  assert.deepEqual(await page.evaluate(() => window._view.getSelectedAnnotationIDs()), [first[0].id]);
  assert.ok(await page.evaluate(({ start, id }) => window.testMessages.slice(start).some(x =>
   x.message?.event === 'onSetAnnotationPopup' && x.message.params?.annotation?.id === id),
   { start: beforeFirstTap, id: first[0].id }));
  console.log('PASS first tap after palette color opens annotation popup');
  // Exercise an actual touch on the palette as well as the mouse-compatible
  // click above. Palette input must leave the page's pointer state idle.
  await page.evaluate(() => {
   window._view.selectAnnotations([]);
   const view = window._view._view;
   view._booxReader.showPalette(view._annotations);
  });
  const touchColor = await palette.locator('button[data-color="#ff6666"]').boundingBox();
  await tap({ x: touchColor.x + touchColor.width / 2, y: touchColor.y + touchColor.height / 2 });
  assert.equal(await palette.count(), 0);
  assert.equal(await page.evaluate(() => !!window._view._view._pointerDownTriggered), false);
  const beforeTouchReopen = await page.evaluate(() => window.testMessages.length);
  await tap(points[0]);
  assert.deepEqual(await page.evaluate(() => window._view.getSelectedAnnotationIDs()), [first[0].id]);
  assert.ok(await page.evaluate(({ start, id }) => window.testMessages.slice(start).some(x =>
   x.message?.event === 'onSetAnnotationPopup' && x.message.params?.annotation?.id === id),
   { start: beforeTouchReopen, id: first[0].id }));
  console.log('PASS first tap after touch palette selection opens annotation popup');
  // Native Done now calls the same selection-clear bridge before re-opening.
  await page.evaluate(() => window._view.selectAnnotations([]));
  assert.deepEqual(await page.evaluate(() => window._view._view._selectedAnnotationIDs), []);
  const beforeReopen = await page.evaluate(() => window.testMessages.filter(x => x.message?.event === 'onSelectAnnotations').length);
  await tap(points[0]);
  assert.deepEqual(await page.evaluate(() => window._view._view._selectedAnnotationIDs), [first[0].id]);
  assert.ok(await page.evaluate(() => window.testMessages.filter(x => x.message?.event === 'onSelectAnnotations').length) > beforeReopen);
  console.log('PASS annotation reopens after selection-clear bridge');

  // #62: use two distinct saved highlights and real touch input. A successful
  // single tap must switch both the selected ID and the native-popup bridge,
  // without altering either annotation. Exercise both directions.
  await open('/switching.pdf');
  const pair = await page.evaluate(() => {
   const reader=window._view,v=reader._view,chars=v._pdfPages[0].chars;
   const text=chars.map(c=>c.c).join('');
   function seed(word,color,order){
    const start=text.indexOf(word);
    if(start<0)throw Error('Synthetic switching text missing: '+text);
    const selected=chars.slice(start,start+word.length);
    const rect=[Math.min(...selected.map(c=>c.inlineRect[0])),
     Math.min(...selected.map(c=>c.inlineRect[1])),Math.max(...selected.map(c=>c.inlineRect[2])),
     Math.max(...selected.map(c=>c.inlineRect[3]))];
    const a=reader.addAnnotation({type:'highlight',color,text:word,comment:'Keep '+word,
     tags:[{name:'switch-fixture'}],sortIndex:'00000|'+String(order).padStart(6,'0')+'|00000',
     pageLabel:'1',position:{pageIndex:0,rects:[rect]}});
    if(!a)throw Error('Could not seed '+word);
    return a.id;
   }
   return [seed('First selected highlight','#5fb236',1),seed('Second separate highlight','#ff6666',2)];
  });
  await page.waitForFunction(ids=>ids.every(id=>window._view._view._annotations.some(a=>a.id===id)),pair);
  await page.waitForFunction(()=>!window._view._view._scrolling);
  for(const [from,to] of [pair,[pair[1],pair[0]]]){
   const before=await page.evaluate(({from,to})=>{
    const reader=window._view,v=reader._view,f=v._iframe.getBoundingClientRect();
    const pv=v._iframeWindow.PDFViewerApplication.pdfViewer.getPageView(0),pr=pv.div.getBoundingClientRect();
    const a=v._annotations.find(a=>a.id===from),b=v._annotations.find(a=>a.id===to);
    reader.selectAnnotations([from]);v._booxReader.showPalette([a]);
    const rect=b.position.rects[0],q=pv.viewport.convertToViewportPoint((rect[0]+rect[2])/2,(rect[1]+rect[3])/2);
    const x=pr.left+q[0],y=pr.top+q[1],target=v._iframeWindow.document.elementFromPoint(x,y);
    const pos=v.pointerEventToPosition({clientX:x,clientY:y});
    if(!target||target.closest('.boox-highlight-palette')||!pos
     ||!v.getSelectableAnnotations(pos)?.some(a=>a.id===to)
     ||v.getSelectableAnnotations(pos)?.some(a=>a.id===from)
     ||v.getSelectedAnnotationAction(a,pos))throw Error('Target highlight must be visible and unambiguous');
    return {point:{x:f.left+x,y:f.top+y},ids:reader.getSelectedAnnotationIDs(),
     start:window.testMessages.length,annotations:JSON.parse(JSON.stringify(v._annotations))};
   },{from,to});
   assert.deepEqual(before.ids,[from]);
   await tap(before.point);
   await page.waitForFunction(({id,start})=>window.testMessages.slice(start).some(m=>
    m.message?.event==='onSetAnnotationPopup'&&m.message.params?.annotation?.id===id),{id:to,start:before.start});
   await page.waitForFunction(({id,start})=>window.testMessages.slice(start).some(m=>
    m.message?.event==='onSelectAnnotations'&&JSON.stringify(m.message.params.ids)===JSON.stringify([id])),
    {id:to,start:before.start});
   assert.deepEqual(await page.evaluate(()=>window._view.getSelectedAnnotationIDs()),[to]);
   assert.equal(await palette.count(),0);
   assert.deepEqual(await page.evaluate(()=>JSON.parse(JSON.stringify(window._view._view._annotations))),before.annotations,
    'switching preserves both annotations including color, tags, comment and position');
  }
  console.log('PASS PDF one-tap switching between two saved highlights in both directions');


  await open();
  await page.evaluate(()=>window._view._view._pageFitting.ensureModel());
  await tap({ x: 310, y: 65 });
  await page.waitForFunction(() => window._view._view._annotations.length === 1);
  let notes = await page.evaluate(() => window._view._view._annotations);
  assert.equal(notes.length, 1); assert.equal(notes[0].type, 'note'); assert.equal(notes[0].color, '#ffd400');
  assert.match(notes[0].comment, /^(Bookmark|Lesezeichen) · /);
  const fixedPosition = notes[0].position;
  const removedBookmarkID = notes[0].id;
  await tap({ x: 590, y: 40 });
  await page.waitForFunction(() => window._view._view._annotations.length === 0);
  await page.waitForFunction(id => window.testMessages.some(x => x.message?.event === 'onDeleteAnnotations' && x.message.params.ids.includes(id)), removedBookmarkID);
  await tap({ x: 590, y: 40 });
  await page.waitForFunction(() => window._view._view._annotations.length === 1);
  assert.equal(await page.evaluate(() => window._view._view._annotations.length), 1);
  assert.deepEqual(await page.evaluate(() => window._view._view._annotations[0].position), fixedPosition);
  assert.ok(await page.evaluate(() => window._view._view._selectedAnnotationIDs.length === 0));
  assert.ok(await page.evaluate(() => window.testMessages.some(x => x.message?.event === 'onSaveAnnotations')));
  await page.evaluate(() => window._view.selectAnnotations([]));
  await page.evaluate(() => window.turnPageWithHardwareButton(true, 0));
  await page.waitForTimeout(150);
  await tap({ x: 450, y: 45 });
  await page.waitForFunction(() => window._view._view._annotations.length === 2);
  notes = await page.evaluate(() => window._view._view._annotations);
  assert.equal(notes.length, 2); assert.notEqual(notes[0].position.pageIndex, notes[1].position.pageIndex);
  await open('/fixture.pdf', { annotations: notes });
  assert.equal(await page.evaluate(() => window._view._view._annotations.length), 2);
  await page.evaluate(id => window._view._annotationManager.deleteAnnotations([id]), notes[0].id);
  assert.equal(await page.evaluate(() => window._view._view._annotations.length), 1);
  console.log('PASS dated bookmarks, repeated tap, multiple pages, restoration and standard deletion');
  await open();
  await page.evaluate(() => window._view._view._iframeWindow.PDFViewerApplication.pdfViewer.currentScale = 1.6);
  await tap({ x: 580, y: 30 });
  await page.waitForFunction(() => window._view._view._annotations.length === 1);
  assert.deepEqual(await page.evaluate(() => window._view._view._annotations[0].position), fixedPosition);
  console.log('PASS fixed bookmark PDF position independent of tap and zoom');
  await open();
  await page.evaluate(() => {
   const v = window._view._view._iframeWindow.PDFViewerApplication.pdfViewer;
   v.scrollMode = 1; v.currentScaleValue = 'page-width';
  });
  // Changing layout can enqueue a later scroll event, after the setter returns.
  await page.waitForTimeout(250);
  await page.waitForFunction(() => !window._view._view._scrolling);
  await tap({ x: 590, y: 45 });
  await page.waitForFunction(() => window._view._view._annotations.length === 1);
  assert.equal((await state()).page, 1);
  assert.equal(await page.evaluate(() => window._view._view._annotations.length), 1);
  await tap({ x: 590, y: 150 });
  assert.equal((await state()).page, 2);
  assert.equal(await page.evaluate(() => window._view._view._annotations.length), 1);
  console.log('PASS upper right edge bookmarks; lower right edge still turns pages');
  await open();
  await page.evaluate(() => {
   const v = window._view._view._iframeWindow.PDFViewerApplication.pdfViewer;
   v.pagesRotation = 90; v.currentScaleValue = 'page-width';
  });
  await page.waitForTimeout(250);
  await page.waitForFunction(() => !window._view._view._scrolling);
  await tap({ x: 580, y: 35 });
  await page.waitForFunction(() => window._view._view._annotations.length === 1);
  const rotated = await page.evaluate(async () => {
   const view = window._view._view, p = view._iframeWindow.PDFViewerApplication.pdfViewer.getPageView(0);
   const viewport = p.pdfPage.getViewport({ scale: 1, rotation: p.viewport.rotation });
   const rect = viewport.convertToViewportRectangle(view._annotations[0].position.rects[0]);
   let b = await view._pageFitting.boundsFor(0);
   return { top: Math.min(rect[1], rect[3]) - b[1] * viewport.height, right: b[2] * viewport.width - Math.max(rect[0], rect[2]) };
  });
  assert.ok(Math.abs(rotated.top - 4) <= 1.1, JSON.stringify(rotated));
  assert.ok(Math.abs(rotated.right - 8) < 0.1, JSON.stringify(rotated));
  console.log('PASS rotated page bookmark remains at visual upper right', rotated);

  for (const restoreMode of ['manual', 'content', 'width', 'manual-with-content-setting']) {
   await open('/fixture.pdf', { pageWidthFit: restoreMode === 'width' });
   await page.evaluate(async mode => {
    const view = window._view._view, v = view._iframeWindow.PDFViewerApplication.pdfViewer;
    if (mode === 'content' || mode === 'manual-with-content-setting') {
     view.setContentFit({ margin: 0.01 }); await view.fitToContent({ margin: 0.01 });
    }
    if (mode === 'manual' || mode === 'manual-with-content-setting') v.currentScale = 1.6;
    window.expectedReadingScale = v.currentScale;
    for (let i = 0; i < 6; i++) { const p = v.getPageView(i); if (!p.pdfPage) p.setPdfPage(await v.pdfDocument.getPage(i + 1)); }
    v.currentScale = 0.28;
   }, restoreMode);
   await page.waitForTimeout(300);
   console.log('Overview before', restoreMode, await state());
   const target = await page.evaluate(() => {
    const view = window._view._view, v = view._iframeWindow.PDFViewerApplication.pdfViewer;
    const r = v.getPageView(3).div.getBoundingClientRect(), outer = view._iframe.getBoundingClientRect();
    return { x: outer.left + r.left + r.width / 2, y: outer.top + r.top + r.height / 2 };
   });
   assert.ok(target.y < 800, JSON.stringify(target));
   await tap(target);
   await page.waitForFunction(() => {
    const v = window._view._view._iframeWindow.PDFViewerApplication.pdfViewer;
    return v.currentPageNumber === 4 && v.currentScale > 0.6;
   });
   const after = await state(), expected = await page.evaluate(() => window.expectedReadingScale);
   assert.equal(after.mode, 2); assert.ok(Math.abs(after.scale - expected) < 0.02, JSON.stringify({ after, expected }));
   console.log('PASS overview selection', restoreMode, after);
  }
  assert.deepEqual(errors, []);
  console.log('PASS: all new Reader features');
 } finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
})().catch(error => { console.error(error); process.exitCode = 1; });
