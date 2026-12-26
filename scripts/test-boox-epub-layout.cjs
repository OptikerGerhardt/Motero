const {chromium}=require('playwright');
const fs=require('fs'),http=require('http'),path=require('path'),assert=require('assert/strict');
const root=path.resolve(__dirname,'../build/android');
(async()=>{
 const server=http.createServer((req,res)=>{
  const u=new URL(req.url,'http://localhost').pathname,file=u==='/navigation.epub'?process.env.BOOX_NAVIGATION_EPUB:path.join(root,u);
  if(!file||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);return res.end();}
  res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.epub':'application/epub+zip','.wasm':'application/wasm'})[path.extname(file)]||'application/octet-stream');fs.createReadStream(file).pipe(res);
 });await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
 try{
  browser=await chromium.launch({executablePath:process.env.BOOX_TEST_BROWSER,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await browser.newPage({viewport:{width:393,height:900},isMobile:true,hasTouch:true});page.setDefaultTimeout(30000);
  const errors=[];page.on('pageerror',e=>{errors.push(e.stack);console.error(e.stack);});
  const origin='http://127.0.0.1:'+server.address().port,cdp=await page.context().newCDPSession(page);
  const touch=(type,points)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:points.map((p,i)=>({...p,id:i+1,radiusX:2,radiusY:2}))});
  const tap=async p=>{await touch('touchStart',[p]);await touch('touchEnd',[]);await page.waitForTimeout(100);};
  const hold=async(p,end=p)=>{await touch('touchStart',[p]);await page.waitForTimeout(560);if(end!==p){for(let i=1;i<=5;i++){await touch('touchMove',[{x:p.x+(end.x-p.x)*i/5,y:p.y+(end.y-p.y)*i/5}]);await page.waitForTimeout(25);}}await touch('touchEnd',[]);await page.waitForTimeout(100);};
  async function open(flow){
   await page.goto(origin+'/view.html');await page.evaluate(()=>{window.messages=[];const c=new MessageChannel();c.port1.onmessage=e=>window.messages.push(JSON.parse(e.data));window.postMessage('initPort','*',[c.port2]);});
   await page.waitForFunction(()=>window.messages.some(x=>x.message?.event==='onInitialized'));
   await page.evaluate(o=>window.createView(btoa(JSON.stringify(o))),{type:'epub',url:origin+'/navigation.epub',annotations:[],directHighlight:true,viewportInset:64,viewState:{flowMode:flow,spreadMode:0,appearance:{lineHeight:1.2,wordSpacing:0,letterSpacing:0,pageWidth:0,margins:8,fontFamily:'serif'}}});
   await page.waitForFunction(()=>window._view?._view?.initialized&&window._view._view.flow?.startRange);
  }
  const point=()=>page.evaluate(()=>{
   const v=window._view._view,d=v._iframeDocument,f=v._iframe.getBoundingClientRect();
   const p=Array.from(d.querySelectorAll('p')).find(p=>{const r=p.getBoundingClientRect();return r.top>100&&r.top<400&&r.left>=0&&r.left<300;});
   const range=d.createRange();range.setStart(p.firstChild,0);range.setEnd(p.firstChild,7);const r=range.getBoundingClientRect();
   return{x:f.left+r.left+15,y:f.top+(r.top+r.bottom)/2};
  });
  await open('paginated');
  const before=await page.evaluate(()=>window._view._view.flow.startCFI.toString());
  const p=await point(); p.x+=140;
  await touch('touchStart',[p]);
  for(let i=1;i<=6;i++){await touch('touchMove',[{x:p.x-130*i/6,y:p.y}]);await page.waitForTimeout(20);}
  await touch('touchEnd',[]);await page.waitForTimeout(200);
  const after=await page.evaluate(()=>({cfi:window._view._view.flow.startCFI.toString(),annotations:window._view._annotationManager._annotations.length,backdrops:window.messages.filter(m=>m.message?.event==='onBackdropTap').length}));
  assert.notEqual(after.cfi,before,'ordinary horizontal swipe starting on text must turn the EPUB page');
  assert.equal(after.annotations,0);assert.equal(after.backdrops,0);
  console.log('PASS word-start swipe turns EPUB page without annotation or toolbar toggle');
  await touch('touchStart',[{x:180,y:300}]);
  for(let i=1;i<=6;i++){await touch('touchMove',[{x:180+130*i/6,y:300}]);await page.waitForTimeout(20);}
  await touch('touchEnd',[]);await page.waitForTimeout(120);
  assert.equal(await page.evaluate(()=>window._view._view.flow.startCFI.toString()),before,'reverse swipe returns to the previous page');
  console.log('PASS reverse EPUB swipe returns to the previous page');
  await tap({x:385,y:300});
  assert.notEqual(await page.evaluate(()=>window._view._view.flow.startCFI.toString()),before,'right margin tap must turn the EPUB page');
  await tap({x:8,y:300});
  assert.equal(await page.evaluate(()=>window._view._view.flow.startCFI.toString()),before,'left margin tap must return to the previous page');
  console.log('PASS EPUB margin taps keep page-turn priority over pending holds');
  const highlight=await page.evaluate(p=>{const v=window._view._view,r=v._directHighlight.wordAt({clientX:p.x,clientY:p.y});return v._options.onAddAnnotation(v._finalizeAnnotation(v.getAnnotationFromRange(r,'highlight','#ffd400')));},p);
  await touch('touchStart',[p]);
  for(let i=1;i<=6;i++){await touch('touchMove',[{x:p.x-130*i/6,y:p.y}]);await page.waitForTimeout(20);}
  await touch('touchEnd',[]);await page.waitForTimeout(120);
  assert.notEqual(await page.evaluate(()=>window._view._view.flow.startCFI.toString()),before,'swiping over an existing highlight must also turn the page');
  assert.deepEqual(await page.evaluate(()=>window._view.getSelectedAnnotationIDs()),[],'a page swipe must not open the annotation');
  console.log('PASS swiping from an existing annotation keeps page-turn priority');


  for(const flow of ['paginated','scrolled']){
   await open(flow);
   for(const margins of [-20,-5,0,5,12]){
    await page.evaluate(m=>window._view.setAppearance({lineHeight:1.2,wordSpacing:0,letterSpacing:0,pageWidth:0,margins:8,verticalMargins:m,fontFamily:'serif'}),margins);
    await page.waitForTimeout(120);
    const spacing=await page.evaluate(()=>{const v=window._view._view,b=v._iframeDocument.body,sections=b.querySelector('.sections');return{margin:parseFloat(v._iframeDocument.documentElement.style.getPropertyValue('--reader-block-top')),top:parseFloat(getComputedStyle(b).marginTop),bottom:parseFloat(getComputedStyle(b).marginBottom),padding:parseFloat(getComputedStyle(sections).paddingTop),height:v._iframeWindow.innerHeight,balance:parseFloat(v._iframeDocument.documentElement.style.getPropertyValue('--reader-line-balance'))||0};});
    assert.equal(spacing.margin,margins);
    if(flow==='paginated'){assert.ok(Math.abs(spacing.top-Math.max(0,64+spacing.height*margins/100)-spacing.balance)<2,JSON.stringify(spacing));assert.equal(spacing.top,spacing.bottom);}
    else assert.ok(Math.abs(spacing.padding-Math.max(0,64+spacing.height*margins/100))<2,JSON.stringify(spacing));
   }
   console.log('PASS '+flow+': legacy shared margin applies to both sides of the layout');
   await page.evaluate(()=>{window.setReaderViewportInsets({top:24,bottom:80});window._view.setAppearance({verticalMargins:0});});
   await page.waitForTimeout(150);
   const insets=await page.evaluate(()=>{const v=window._view._view,b=v._iframeDocument.body,s=b.querySelector('.sections'),a=getComputedStyle(b),c=getComputedStyle(s);return{top:parseFloat(a.marginTop),bottom:parseFloat(a.marginBottom),start:parseFloat(c.paddingTop),end:parseFloat(c.paddingBottom)};});
   if(flow==='paginated') {assert.ok(Math.abs(insets.bottom-insets.top-56)<1,JSON.stringify(insets));assert.ok(insets.top>=24&&insets.bottom>=80);}
   else {assert.equal(insets.start,24);assert.equal(insets.end,80);}
   await page.evaluate(()=>window.setReaderViewportInset(64));
   console.log('PASS '+flow+': unequal status/navigation insets preserve the actual readable-area center');

  }
  await open('paginated');
  await page.evaluate(()=>window._view.setAppearance({lineHeight:1.2,wordSpacing:0,letterSpacing:0,pageWidth:0,margins:8,verticalMargins:12,fontFamily:'serif'}));
  await tap({x:385,y:22});
  await page.waitForFunction(()=>window._view._annotationManager._annotations.some(a=>a.comment?.startsWith('Bookmark')));
  const flag=await page.evaluate(()=>{const v=window._view._view,a=v._annotations.find(a=>a.comment?.startsWith('Bookmark'));
   const el=v._annotationShadowRoot.querySelector(`svg[data-annotation-id="${a.id}"]`),r=el.getBoundingClientRect();return{top:r.top,left:r.left,right:r.right,width:r.width,height:v._iframeWindow.innerHeight};});
  assert.ok(flag.width>=44&&Math.abs(flag.top)<1&&Math.abs(flag.right-(393-32))<1,JSON.stringify(flag));
  const fixedFlag = () => page.evaluate(()=>{
   const v=window._view._view, node=v._annotationShadowRoot.querySelector('svg[data-bookmark-flag]');
   const rect=node?.getBoundingClientRect();
   return rect && {top:rect.top,width:rect.width,height:rect.height};
  });
  const fixed = await fixedFlag();
  for (const verticalMargins of [0,4,12]) {
   await page.evaluate(verticalMargins=>window._view.setAppearance({verticalMargins}),verticalMargins);
   await page.waitForTimeout(160);
   assert.deepEqual(await fixedFlag(),fixed,'text margins do not move the flag vertically');
  }

  // Inspect rendered pixels, not just the SVG opacity attribute. A contrasting
  // backing in the note overlay models an underlying annotation's stripes.
  // Reversing that backing must not alter the flag's painted interior.
  const savedBeforeCompositing = await page.evaluate(()=>window._view._annotationManager._annotations);
  async function verifyTranslucentEpubFlag(color) {
   const bounds = await page.evaluate(()=>{
    const v=window._view._view, node=v._annotationShadowRoot.querySelector('svg[data-bookmark-flag]');
    const r=node.getBoundingClientRect(), f=v._iframe.getBoundingClientRect();
    return {x:Math.ceil(f.left+r.left),y:Math.ceil(f.top+r.top),
     width:Math.floor(r.width)-1,height:Math.floor(r.height)-1};
   });
   assert.ok(bounds.width>=40 && bounds.height>=30);
   async function sample(reverse) {
    await page.evaluate(reverse=>{
     const v=window._view._view, node=v._annotationShadowRoot.querySelector('svg[data-bookmark-flag]');
     let backing=v._annotationShadowRoot.querySelector('[data-test-flag-stripes]');
     if (!backing) {
      backing=v._iframeDocument.createElementNS('http://www.w3.org/2000/svg','svg');
      backing.setAttribute('data-test-flag-stripes','');
      backing.setAttribute('viewBox','0 0 24 16');
      backing.setAttribute('preserveAspectRatio','none');
      backing.style.pointerEvents='none';
      node.parentNode.insertBefore(backing,node);
     }
     for(const name of ['x','y','width','height']) backing.setAttribute(name,node.getAttribute(name));
     backing.replaceChildren();
     for(let i=0;i<6;i++){
      const rect=v._iframeDocument.createElementNS('http://www.w3.org/2000/svg','rect');
      rect.setAttribute('x',String(i*4));rect.setAttribute('width','4');rect.setAttribute('height','16');
      rect.setAttribute('fill',((i+Number(reverse))%2)?'#ffffff':'#000000');
      backing.append(rect);
     }
    },reverse);
    const png=await page.screenshot({clip:bounds,scale:'css'});
    return page.evaluate(async data=>{
     const img=new Image();img.src='data:image/png;base64,'+data;await img.decode();
     const canvas=document.createElement('canvas');canvas.width=img.width;canvas.height=img.height;
     const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0);
     const at=(x,y)=>Array.from(ctx.getImageData(Math.floor(canvas.width*x),Math.floor(canvas.height*y),1,1).data).slice(0,3);
     return {body:[at(.2,.25),at(.5,.25),at(.8,.25)],notch:at(.5,.94)};
    },png.toString('base64'));
   }
   try {
    const first=await sample(false), second=await sample(true);
    for (const [j, pixel] of first.body.entries()) {
     const opposite = second.body[j];
     for (const [i, channel] of color.entries()) {
      const values = [pixel[i], opposite[i]];
      assert.ok(Math.abs(Math.min(...values) - channel * .7) <= 2, '70% flag on black: ' + values);
      assert.ok(Math.abs(Math.max(...values) - (channel * .7 + 255 * .3)) <= 2, '70% flag on white: ' + values);
     }
    }
    assert.notDeepEqual(first.notch,second.notch,'flag notch remains transparent');
   } finally {
    await page.evaluate(()=>window._view._view._annotationShadowRoot.querySelector('[data-test-flag-stripes]')?.remove());
   }
  }
  await verifyTranslucentEpubFlag([255,212,0]);
  await page.evaluate(()=>window.setDeviceProfile({eReader:true,penOnly:false}));
  await verifyTranslucentEpubFlag([255,212,0]);
  await page.evaluate(()=>window.setDeviceProfile({eReader:false,penOnly:false}));
  assert.deepEqual(await page.evaluate(()=>window._view._annotationManager._annotations),savedBeforeCompositing);
  console.log('PASS translucent EPUB bookmark silhouette over contrasting stripes in regular and E-Ink modes');

  // A real selected highlight contributes a dashed border through the
  // widget portal. Force just its rendered border to overlap the saved
  // flag, so the test does not depend on the book's current text margins.
  // The hidden-flag control proves the border really paints in the sample.
  const overlapHighlight=await page.evaluate(p=>{
   const reader=window._view,v=reader._view,f=v._iframe.getBoundingClientRect();
   const range=v._directHighlight.wordAt({clientX:p.x-f.left,clientY:p.y-f.top});
   if(!range)throw Error('No word for selected-highlight stacking fixture');
   const a=v._options.onAddAnnotation(v._finalizeAnnotation(v.getAnnotationFromRange(range,'highlight','#5fb236')));
   reader.selectAnnotations([a.id]);return a;
  },await point());
  await page.waitForFunction(()=>window._view._view._annotationShadowRoot.querySelector('rect[stroke="#6d95e0"][stroke-dasharray="10 6"]'));
  const overlapClip=await page.evaluate(()=>{
   const v=window._view._view,root=v._annotationShadowRoot,f=v._iframe.getBoundingClientRect();
   const flag=root.querySelector('svg[data-bookmark-flag]'),r=flag.getBoundingClientRect();
   const border=root.querySelector('rect[stroke="#6d95e0"][stroke-dasharray="10 6"]');
   const inv=border.parentNode.getScreenCTM().inverse();
   const point=(x,y)=>new v._iframeWindow.DOMPoint(x,y).matrixTransform(inv);
   const a=point(r.left-5,r.top+10),b=point(r.right+5,r.top+22);
   for(const [key,value] of Object.entries({x:a.x,y:a.y,width:b.x-a.x,height:b.y-a.y}))border.setAttribute(key,value);
   return {x:Math.ceil(f.left+r.left+5),y:Math.floor(f.top+r.top+7),width:Math.floor(r.width)-10,height:7};
  });
  async function overlapPixels(borderVisible,flagVisible){
   await page.evaluate(({borderVisible,flagVisible})=>{
    const root=window._view._view._annotationShadowRoot;
    root.querySelector('rect[stroke="#6d95e0"][stroke-dasharray="10 6"]').style.visibility=borderVisible?'visible':'hidden';
    root.querySelector('svg[data-bookmark-flag]').style.visibility=flagVisible?'visible':'hidden';
   },{borderVisible,flagVisible});
   const png=await page.screenshot({clip:overlapClip,scale:'css'});
   return page.evaluate(async data=>{
    const img=new Image();img.src='data:image/png;base64,'+data;await img.decode();
    const canvas=document.createElement('canvas');canvas.width=img.width;canvas.height=img.height;
    const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0);
    return Array.from(ctx.getImageData(0,0,canvas.width,canvas.height).data);
   },png.toString('base64'));
  }
  try{
   const covered=await overlapPixels(false,true),overlaid=await overlapPixels(true,true);
   const withoutBorder=await overlapPixels(false,false),exposed=await overlapPixels(true,false);
   assert.notDeepEqual(exposed,withoutBorder,'control: selected border actually crosses sampled pixels');
   assert.ok(overlaid.every((value,i)=>Math.abs((value-covered[i])-.3*(exposed[i]-withoutBorder[i]))<=2),
    'only 30% of the underlying selection border should show through the flag');
   assert.deepEqual(await page.evaluate(id=>window._view._annotationManager._annotations.find(a=>a.id===id),overlapHighlight.id),overlapHighlight);
  }finally{
   await page.evaluate(id=>{
    const reader=window._view,v=reader._view;
    v._annotationShadowRoot.querySelector('svg[data-bookmark-flag]').style.removeProperty('visibility');
    reader.selectAnnotations([]);reader.deleteAnnotations([id]);
   },overlapHighlight.id);
  }
  assert.deepEqual(await page.evaluate(()=>window._view._annotationManager._annotations),savedBeforeCompositing);
  console.log('PASS selected-highlight portal border stays behind saved EPUB bookmark');

  const popupCount = () => page.evaluate(() => window.messages.filter(m =>
   ['onSetAnnotationPopup','onSetSelectionPopup'].includes(m.message?.event) && m.message.params?.annotation).length);
  const popupBefore = await popupCount();
  await hold({x:385,y:22});
  const ribbon=page.frameLocator('#view iframe').locator('.motero-bookmark-ribbon');
  assert.equal(await ribbon.locator('button[aria-pressed="true"]').getAttribute('data-color'),'#ffd400');
  await page.waitForTimeout(650);
  assert.equal(await popupCount(),popupBefore,'the opening hold does not open another popup');
  assert.equal(await page.evaluate(()=>window._view._annotationManager._annotations.length),1);
  await ribbon.locator('button[data-color="#5fb236"]').tap();
  await ribbon.waitFor({state:'detached'});
  await page.waitForFunction(()=>window._view._annotationManager._annotations[0]?.color==='#5fb236', undefined, {timeout:3000});
  await touch('touchStart',[{x:385,y:22}]);
  await ribbon.waitFor({state:'visible'});
  await page.evaluate(() => {
   const d=window._view._view._iframeDocument;
   d.elementFromPoint(385,22).dispatchEvent(new d.defaultView.MouseEvent('contextmenu',{
    bubbles:true,cancelable:true,clientX:385,clientY:22
   }));
  });
  await touch('touchCancel',[]);
  await page.waitForTimeout(650);
  assert.equal(await ribbon.isVisible(),true,'late native cancel keeps the recognized ribbon open');
  assert.equal(await popupCount(),popupBefore,'no delayed note or text selection popup');
  assert.deepEqual(await page.evaluate(()=>window._view._view._selectedAnnotationIDs),[]);
  await ribbon.locator('button[data-color="#5fb236"]').tap();
  await ribbon.waitFor({state:'detached'});
  await tap({x:385,y:22});
  assert.equal(await page.evaluate(()=>window._view._annotationManager._annotations.filter(a=>a.comment?.startsWith('Bookmark')).length),0);
  console.log('PASS viewport corner toggles a larger unclipped EPUB bookmark independently of content margins');
  for(const [theme,color] of [['snow','#ECEFF4'],['sepia','#F4ECD8'],['dark','#2E3440'],['black','#000000']]){
   await page.evaluate(t=>window._view.setPageBackground(t),theme);
   assert.equal(await page.evaluate(()=>window._view._view._iframeDocument.documentElement.style.getPropertyValue('--background-color')),color);
  }
  await page.evaluate(()=>window._view.setDeviceProfile({eReader:true,penOnly:false}));
  assert.equal(await page.evaluate(()=>window._view._view._iframeDocument.documentElement.style.getPropertyValue('--background-color')),'#ffffff');
  console.log('PASS all four desktop page backgrounds and E-Reader override');
  await open('paginated');
  const fast=await point();await touch('touchStart',[fast]);await page.waitForTimeout(230);
  assert.equal(await page.evaluate(()=>window._view._view._directHighlight.gesture.active),true,'a stationary word hold starts within 230 ms in a prepared EPUB');
  await touch('touchEnd',[]);
  console.log('PASS shorter word hold starts direct highlighting before the old hold threshold');
  // The footer is an overlay; hiding it cannot repaginate or move the book.
  const snapshot=()=>page.evaluate(()=>{const v=window._view._view,p=v._iframeDocument.querySelector('p'),r=p.getBoundingClientRect();return {cfi:v.flow.startCFI.toString(),top:r.top,height:r.height,margin:getComputedStyle(v._iframeDocument.body).marginTop};});
  const layout=await snapshot();
  for(const hidden of [false,true,false]){
   await page.evaluate(hidden=>window.setReaderProgress({visible:true,hidden,text:'Location 10 (5%)',bottomInset:24}),hidden);
   assert.deepEqual(await snapshot(),layout,'progress visibility preserves the exact text frame and CFI');
  }
  const pen = (type, x, y) => cdp.send('Input.dispatchMouseEvent', {
   type, x, y, button:type === 'mouseMoved' ? 'none' : 'left',
   pointerType:'pen', clickCount:type === 'mouseMoved' ? 0 : 1,
   buttons:type === 'mouseReleased' ? 0 : 1, force:type === 'mouseReleased' ? 0 : .5,
  });
  const penTap = async (x,y) => {
   await pen('mousePressed',x,y);
   await pen('mouseReleased',x,y);
  };
  const progressCycles = () => page.evaluate(() => window.messages.filter(m =>
    m.message?.event === 'onCycleEpubProgress').length);
  for (const toolbarOpen of [false, true]) {
   await page.evaluate(open => window.setAnnotationToolbarOpen(open), toolbarOpen);
   await penTap(385,870);
   assert.equal(await progressCycles(), 0, 'a pointer pen must leave the footer alone');
   assert.deepEqual(await snapshot(),layout);
  }
  await page.evaluate(() => window.setAnnotationToolbarOpen(false));
  await tap({x:385,y:870});
  await page.waitForFunction(()=>window.messages.filter(m=>m.message?.event==='onCycleEpubProgress').length===1);
  assert.deepEqual(await snapshot(),layout);
  // Force an overlap at the bottom to verify real browser hit testing, not just z-index values.
  await page.evaluate(()=>{const v=window._view._view,p=v._directHighlight.host.palette;p.style.top='auto';p.style.bottom='0px';p.style.left='0px';});
  await page.evaluate(()=>{const d=window._view._view._iframeDocument,e=d.createElement('div');e.id='test-overlapping-annotation';e.style.cssText='position:fixed;inset:0;background:#5fb236;z-index:2147483647;pointer-events:auto';d.body.append(e);});
  const overlap=await page.evaluate(()=>{const v=window._view._view,p=v._directHighlight.host.palette,b=p.querySelector('button'),r=b.getBoundingClientRect(),e=v._iframeDocument.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return e===b||b.contains(e);});
  assert.equal(overlap,true,'quick annotation palette wins even over a full-screen maximum-z annotation layer');
  console.log('PASS progress overlay preserves pagination, consumes edge taps and stays below the annotation palette');
  await page.evaluate(()=>window._view._view._iframeDocument.getElementById('test-overlapping-annotation').remove());
  const penColor=await page.evaluate(()=>{const v=window._view._view,b=v._directHighlight.host.palette.querySelector('[data-color="#a28ae5"]'),r=b.getBoundingClientRect(),f=v._iframe.getBoundingClientRect();return{x:f.left+r.left+r.width/2,y:f.top+r.top+r.height/2};});
  await cdp.send('Input.dispatchMouseEvent',{type:'mousePressed',...penColor,button:'left',buttons:1,pointerType:'pen',clickCount:1,force:.5});
  assert.equal(await page.evaluate(()=>!!window._view._view._directHighlight.host.palette?.isConnected),true);
  await cdp.send('Input.dispatchMouseEvent',{type:'mouseReleased',...penColor,button:'left',buttons:0,pointerType:'pen',clickCount:1});
  await page.waitForFunction(()=>window._view._annotationManager._annotations.some(a=>a.color==='#a28ae5'));
  console.log('PASS real EPUB pen tap operates the quick palette without losing its annotation');
  await page.evaluate(() => {
   const reader = window._view;
   reader._view._directHighlight.closePalette();
   reader.selectAnnotations([]);
   window.setAnnotationToolbarOpen(true);
   window.setReaderChromeVisible(false);
  });
  const grayPage = await page.evaluate(() => window._view._view.flow.startCFI.toString());
  await penTap(385,310);
  assert.equal(await page.evaluate(() => window._view._view.flow.startCFI.toString()),grayPage,'blue pointer does not turn a page');
  await page.evaluate(() => window.setAnnotationToolbarOpen(false));
  await penTap(385,310);
  assert.notEqual(await page.evaluate(() => window._view._view.flow.startCFI.toString()),grayPage,'gray pointer turns a page like a finger');
  await penTap(8,310);
  assert.equal(await page.evaluate(() => window._view._view.flow.startCFI.toString()),grayPage);
  const oldHighlight = await page.evaluate(() => {
   const view = window._view._view;
   const annotation = view._annotations.find(a => a.type === 'highlight' && a.color === '#a28ae5');
   const rect = view.toDisplayedRange(annotation.position).getBoundingClientRect();
   return {id:annotation.id, x:rect.left+3, y:rect.top+rect.height/2};
  });
  await page.evaluate(() => window.setPenEraser(true,'native',true));
  const beforePenTap = await page.evaluate(() => window.messages.length);
  await penTap(oldHighlight.x,oldHighlight.y);
  await page.waitForFunction(({begin,id}) => window.messages.slice(begin).some(m =>
   m.message?.event === 'onSetAnnotationPopup' && m.message.params?.annotation?.id === id),
   {begin:beforePenTap,id:oldHighlight.id});
  await page.evaluate(() => {
   window._view.selectAnnotations([]);
   window._view._view.addAndroidBookmark();
  });
  const savedFlag = await page.evaluate(() => {
   const view = window._view._view;
   const rect = view._annotationShadowRoot.querySelector('svg[data-bookmark-flag]').getBoundingClientRect();
   return {x:rect.left+rect.width/2,y:rect.top+8};
  });
  await penTap(savedFlag.x,savedFlag.y);
  const penSwatch = page.frameLocator('#view iframe').locator('.motero-bookmark-ribbon button[data-color="#5fb236"]');
  await penSwatch.waitFor({state:'visible'});
  await page.waitForFunction(() => {
    const doc = window._view._view._iframeWindow.document;
    const button = doc.querySelector('.motero-bookmark-ribbon button[data-color="#5fb236"]');
    if (!button) return false;
    const rect = button.getBoundingClientRect();
    return button.contains(doc.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2));
  });
  await page.evaluate(() => window.setPenEraser(false,'native',false));
  const swatchBox = await penSwatch.boundingBox();
  await penTap(swatchBox.x+swatchBox.width/2,swatchBox.y+swatchBox.height/2);
  await page.waitForFunction(() => window._view._view._annotations.some(a=>a.type==='note'&&a.color==='#5fb236'));
  console.log('PASS EPUB gray pointer turns, blue pointer stays passive, and held-barrel taps open highlights and flags');
  await page.evaluate(()=>window.setAppearance({lineHeight:1.25,margins:8,verticalMargins:3,fontFamily:'serif',textAlignment:'start',fontBoldness:.6}));
  const typography=await page.evaluate(()=>{const v=window._view._view,d=v._iframeDocument,p=d.querySelector('replaced-body p'),r=d.querySelector('.sections').getBoundingClientRect(),css=v._iframeWindow.getComputedStyle(p);return{alignment:css.textAlign,stroke:parseFloat(css.webkitTextStrokeWidth),top:r.top,bottom:v._iframeWindow.innerHeight-r.bottom,cfi:v.flow.startCFI.toString()};});
  assert.equal(typography.alignment,'start');assert.ok(typography.stroke>0);
  assert.ok(Math.abs(typography.top-typography.bottom)<1,'EPUB page frame stays vertically centered');
  await page.evaluate(()=>window.setAppearance({lineHeight:1.25,margins:8,verticalMargins:3,fontFamily:'serif',textAlignment:'justify',fontBoldness:0}));
  assert.equal(await page.evaluate(()=>{const v=window._view._view;return v._iframeWindow.getComputedStyle(v._iframeDocument.querySelector('replaced-body p')).textAlign;}),'justify');
  console.log('PASS EPUB alignment and stroke weight apply without replacing the font; page frame is centered');
  await open('paginated');
  const markerStat = () => page.evaluate(() => window.messages
    .filter(m => m.message?.event === 'onChangeViewStats' && m.message.params.stats.epubProgressMarkers)
    .at(-1)?.message.params.stats.epubProgressMarkers ?? []);
  await page.waitForFunction(()=>window.messages.some(m=>m.message?.params?.stats?.epubProgressMarkers?.some(marker=>marker.kind==='chapter')));
  const chapterMarkers = (await markerStat()).filter(marker => marker.kind === 'chapter');
  assert.ok(chapterMarkers.length > 1);
  assert.ok(chapterMarkers.every(marker => marker.fraction >= 0 && marker.fraction <= 1));
  await page.evaluate(()=>window._view._view.addAndroidBookmark());
  await page.waitForFunction(()=>window.messages.some(m=>m.message?.params?.stats?.epubProgressMarkers?.some(marker=>marker.kind==='bookmark')));
  const beforeResize = await markerStat();
  const measure = () => page.evaluate(() => {
    const v = window._view._view;
    const rect = v._iframeDocument.querySelector('.sections').getBoundingClientRect();
    return { width: v._iframeWindow.innerWidth, left: rect.left + v.flow._offsetLeft, size: rect.width };
  });
  await page.setViewportSize({width: 900, height: 393});
  await page.waitForFunction(()=>window._view._view._iframeWindow.innerWidth >= 890);
  let frame = await measure();
  assert.ok(Math.abs(frame.left - (frame.width - frame.left - frame.size)) < 2, 'landscape EPUB margins are symmetric');
  assert.deepEqual(await markerStat(), beforeResize, 'EPUB navigation anchors remain stable across rotation');
  await page.setViewportSize({width: 393, height: 900});
  await page.waitForFunction(()=>window._view._view._iframeWindow.innerWidth <= 400);
  frame = await measure();
  assert.ok(Math.abs(frame.left - (frame.width - frame.left - frame.size)) < 2, 'portrait EPUB margins remain symmetric');
  const exact = await page.evaluate(() => {
   const v = window._view._view, paragraphs = v.renderers[0].container.querySelectorAll('p');
   paragraphs[1].id = 'synthetic-first';
   paragraphs[2].id = 'synthetic-second';
   v._outline = [{title:'Same heading',location:{href:'one.xhtml#synthetic-first'},items:[
    {title:'Same heading',location:{href:'one.xhtml#synthetic-second'}},
    {title:'Invalid heading',location:{href:'one.xhtml#missing-reference'}},
   ]}];
   const marker = v._getProgressMarkers();
   const chapters = marker.filter(m => m.kind === 'chapter');
   const choose = m => window.navigateEpubProgressMarker(m);
   const positions = [];
   for (const chapter of [chapters[1], chapters[0]]) {
    if (!choose(chapter)) throw Error('Chapter could not be navigated');
    const selector = [...v._spotlights.values()].at(-1);
    const range = v.toDisplayedRange(selector);
    positions.push(range.cloneContents().querySelector('[id]')?.id || range.startContainer.parentElement.id);
   }
   const bookmark = marker.find(m => m.kind === 'bookmark');
   const invalid = choose({ ...chapters[1], locator:'one.xhtml#missing-reference' });
   const bookmarkOK = choose(bookmark);
   return { positions, count:chapters.length, depth:chapters[1].depth, parent:chapters[1].parentId,
    root:chapters[0].id, invalid, bookmarkOK, bookmarkLocator:bookmark.locator,
    destination:[...v._spotlights.values()].at(-1)?.value };
  });
  assert.deepEqual(exact.positions,['synthetic-second','synthetic-first']);
  assert.equal(exact.count,2);
  assert.equal(exact.depth,1);
  assert.equal(exact.parent,exact.root);
  assert.equal(exact.invalid,false);
  assert.equal(exact.bookmarkOK,true);
  assert.equal(exact.destination,exact.bookmarkLocator);
  console.log('PASS EPUB chapter/bookmark locators remain stable across rotation');

  // A spotlight is assigned even if scrolling fails. Check the actual reading
  // viewport separately, using the first text character of the exact heading
  // or the saved CFI range rather than the spotlight or a reported page index.
  const markerVisible = marker => {
   const v = window._view._view, d = v._iframeDocument;
   let range;
   if (marker.kind === 'chapter') {
    const target = v._getHrefTarget(marker.locator, true);
    if (!target?.isConnected) return false;
    const walker = d.createTreeWalker(target, 4);
    let node;
    while ((node = walker.nextNode())) {
     const offset = node.data.search(/\S/u);
     if (offset < 0) continue;
     range = d.createRange();
     range.setStart(node, offset);
     range.setEnd(node, offset + (node.data.codePointAt(offset) > 0xffff ? 2 : 1));
     break;
    }
   } else {
    const saved = v.getRange(marker.locator);
    if (!saved) return false;
    range = saved.toRange();
   }
   if (!range?.startContainer.isConnected) return false;
   return Array.from(range.getClientRects()).some(rect =>
    rect.width > 0 && rect.height > 0 &&
    rect.right > 0 && rect.left < v._iframeWindow.innerWidth &&
    rect.bottom > 0 && rect.top < v._iframeWindow.innerHeight);
  };
  const jumpToMarker = async marker => {
   assert.equal(await page.evaluate(m => window.navigateEpubProgressMarker(m), marker), true,
    'marker bridge accepts exact identity: '+marker.id);
   await page.waitForFunction(markerVisible, marker, {timeout:8000});
  };
  const assertOffscreen = async marker => {
   assert.equal(await page.evaluate(markerVisible, marker), false,
    'fixture must require real navigation to '+marker.id);
  };
  const saveVisibleBookmark = async () => {
   const id = await page.evaluate(() => window._view._view.addAndroidBookmark());
   assert.equal(typeof id, 'string', 'create a distinct bookmark at the current reading position');
   await page.waitForFunction(id => window.messages.some(m =>
    m.message?.params?.stats?.epubProgressMarkers?.some(marker => marker.kind==='bookmark' && marker.id===id)), id);
   const marker = (await markerStat()).find(marker => marker.kind==='bookmark' && marker.id===id);
   assert.ok(marker?.locator, 'saved bookmark has an exact CFI');
   await page.waitForFunction(markerVisible, marker, {timeout:8000});
   return marker;
  };
  for (const viewport of [{width:393,height:900},{width:900,height:393}]) {
   await page.setViewportSize(viewport);
   await open('paginated');
   await page.waitForFunction(() => window.messages.some(m =>
    m.message?.params?.stats?.epubProgressMarkers?.filter(marker => marker.kind==='chapter').length > 1));
   const chapters = (await markerStat()).filter(marker => marker.kind==='chapter').sort((a,b)=>a.fraction-b.fraction);
   const first = chapters[0], last = chapters.at(-1);
   assert.ok(first.fraction < last.fraction, 'fixture contains separated chapter anchors');
   await jumpToMarker(first);
   await assertOffscreen(last);
   // Mutation control: navigation may report success and set a spotlight, but
   // without a scroll the distant anchor must still be outside the viewport.
   const acceptedWithoutScroll = await page.evaluate(marker => {
    const flow = window._view._view.flow, original = flow.scrollIntoView;
    flow.scrollIntoView = () => {};
    try { return window.navigateEpubProgressMarker(marker); }
    finally { flow.scrollIntoView = original; }
   }, last);
   assert.equal(acceptedWithoutScroll, true);
   await assertOffscreen(last);
   const firstBookmark = await saveVisibleBookmark();
   await jumpToMarker(last);
   await assertOffscreen(first);
   const lastBookmark = await saveVisibleBookmark();
   assert.notEqual(firstBookmark.id,lastBookmark.id);
   assert.notEqual(firstBookmark.locator,lastBookmark.locator);
   await assertOffscreen(firstBookmark);
   await jumpToMarker(firstBookmark);
   await assertOffscreen(lastBookmark);
   await jumpToMarker(lastBookmark);
   // Reflow must not change the saved identity or turn exact navigation into
   // a nearest-page jump. Re-read the geometry after layout has settled.
   await page.evaluate(() => window._view.setAppearance({lineHeight:1.5,verticalMargins:4}));
   await jumpToMarker(first);
   await assertOffscreen(lastBookmark);
   await jumpToMarker(lastBookmark);
   await assertOffscreen(firstBookmark);
   await jumpToMarker(firstBookmark);
   await assertOffscreen(last);
   await jumpToMarker(last);
   console.log('PASS exact EPUB chapter and bookmark destinations in actual viewport '+viewport.width+'x'+viewport.height);
  }

  await page.setViewportSize({width:393,height:900});
  await open('scrolled');
  const scrolledMarker = await page.evaluate(() => {
   const v=window._view._view;
   window.setReaderViewportInsets({top:64,bottom:16});
   const target=v.renderers[0].container.querySelectorAll('p')[8];
   target.id='offset-destination';
   v._outline=[{title:'Exact offset',location:{href:'one.xhtml#offset-destination'}}];
   return v._getProgressMarkers()[0];
  });
  await assertOffscreen(scrolledMarker);
  await jumpToMarker(scrolledMarker);
  const aligned = await page.evaluate(() => {
   const v=window._view._view, target=v._getHrefTarget('one.xhtml#offset-destination',true);
   const start=v._chapterMarkerRange(target);
   return start.getBoundingClientRect().top;
  });
  assert.ok(Math.abs(aligned-64)<3,'scrolled chapter starts below the actual viewport inset, got '+aligned);
  console.log('PASS precise scrolled EPUB destination is visible below the system inset');
  const referenceFrame = page.frameLocator('#view iframe');
  for (const mode of ['paginated','scrolled']) {
   await open(mode);
   await page.waitForFunction(() => window._view._view._screenLayout?.count > 5);
   if (mode === 'paginated') {
    const scale = await page.evaluate(()=>{
      const view=window._view._view,sheet=new view._iframeWindow.CSSStyleSheet();
      sheet.replaceSync('.sections { --publisher-style: preserved; }');
      view._iframeDocument.adoptedStyleSheets.push(sheet);
      return view.scale;
    });
    await touch('touchStart',[{x:60,y:320},{x:330,y:320}]);
    await touch('touchMove',[{x:130,y:320},{x:260,y:320}]);
    await touch('touchEnd',[]);
    await page.waitForFunction(()=>document.querySelector('.motero-page-overview iframe')?.contentDocument?.querySelector('.sections')?.textContent.length > 10);
    assert.equal(await page.evaluate(()=>{
      const w=document.querySelector('.motero-page-overview iframe').contentWindow;
      return w.getComputedStyle(w.document.querySelector('.sections')).getPropertyValue('--publisher-style').trim();
    }),'preserved');
    const margins=await page.evaluate(()=>{
      const w=document.querySelector('.motero-page-overview iframe').contentWindow;
      const rect=Array.from(w.document.querySelectorAll('p')).flatMap(p=>Array.from(p.getClientRects()))
        .find(r=>r.left>=0 && r.width>w.innerWidth*.7 && r.right<=w.innerWidth);
      return rect && [rect.left,w.innerWidth-rect.right];
    });
    assert.ok(margins && margins[0]>10 && Math.abs(margins[0]-margins[1])<2,JSON.stringify(margins));
    await page.locator('.motero-page-overview [data-page="1"]').tap();
    await page.waitForFunction(()=>window._view._view._screenLayout.current()===1);
    assert.equal(await page.evaluate(()=>window._view._view.scale),scale);
    console.log('PASS EPUB overview preserves typography and selects the requested screen');
   }
   const target = await page.evaluate(() => {
    const v = window._view._view;
    const start = v._screenLayout.current();
    const target = start + 2;
    return window.navigateEpubScreenPage(target) ? target : null;
   });
   assert.equal(await page.evaluate(() => window._view._view._screenLayout.current()), target,
    mode + ' jumps to the exact selected screen');
   await page.evaluate(() => window.setReaderViewportInsets({top:64,bottom:16}));
   for (const [id, href] of [['local-reference','one.xhtml#local-note'], ['cross-reference','two.xhtml#bibliography']]) {
    await page.evaluate(() => window._view._view.navigate({href:'one.xhtml#reference-source'},{behavior:'instant',skipHistory:true}));
    const snapshot = () => page.evaluate(() => window._view._view._getHistoryLocation());
    const from = await snapshot();
    const before = await page.evaluate(() => window.messages.length);
    await referenceFrame.locator('#'+id).tap();
    await page.waitForFunction(n => window.messages.slice(n).some(m=>m.message?.params?.stats?.canNavigateBack), before);
    assert.notDeepEqual(await snapshot(), from);
    const destination = await page.evaluate(href => {
     const view=window._view._view;
     return view._getHrefTarget(href,true).getBoundingClientRect().top < view._iframeWindow.innerHeight;
    }, href);
    assert.equal(destination,true);
    await page.evaluate(() => window.navigateBack());
    await page.waitForFunction(from => {
     const v=window._view._view._getHistoryLocation();
     return v?.pageNumber === from.pageNumber &&
      Math.abs((v.cfiElementOffset ?? 0)-(from.cfiElementOffset ?? 0)) <= 1;
    }, from);
   }
   const beforeMargins = await page.evaluate(() => window._view._view.flow.startCFI.toString());
   await page.evaluate(() => window._view.setAppearance({margins:8,fontFamily:'serif',topMargin:7,bottomMargin:2}));
   await page.waitForFunction(() => window._view._view._screenLayout);
   const margins = await page.evaluate(() => {
    const v=window._view._view,r=v._iframeDocument.documentElement.style;
    return [r.getPropertyValue('--reader-block-top'),r.getPropertyValue('--reader-block-bottom'),v.flow.startCFI.toString()];
   });
   assert.deepEqual(margins,['7vh','2vh',beforeMargins]);
   console.log('PASS ' + mode + ' EPUB screen-page jump, margins, and exact return from local and cross-section references');
  }
  await page.setViewportSize({width: 390, height: 700});
  await open('paginated');
  await page.evaluate(() => {
    const view = window._view._view;
    const body = view.renderers[0].body;
    // At 8% margins 390px leaves a fractional column width. On a
    // late page an integer stride shifts real text across the margin.
    for (let i = 0; i < 180; i++) {
      const paragraph = body.ownerDocument.createElement('p');
      paragraph.dataset.marginFixture = '';
      paragraph.textContent = 'Ordinary text for testing the horizontal bounds of paginated reading. '.repeat(11);
      body.append(paragraph);
    }
    const text = body.lastElementChild.firstChild;
    const range = body.ownerDocument.createRange();
    range.setStart(text, 50);
    range.setEnd(text, 60);
    view.flow.scrollIntoView(range);
  });
  const actualMargins = () => page.evaluate(() => {
    const view = window._view._view;
    const viewport = view._iframeWindow;
    const rects = [...view.renderers[0].body.querySelectorAll('[data-margin-fixture]')]
      .flatMap(p => [...p.getClientRects()])
      .filter(rect => rect.left < viewport.innerWidth && rect.right > 0 && rect.height > 0);
    const range = view.flow.startRange?.cloneRange();
    range?.collapse(true);
    return {
      left: Math.min(...rects.map(rect => rect.left)),
      right: viewport.innerWidth - Math.max(...rects.map(rect => rect.right)),
      expected: viewport.innerWidth * .08,
      count: rects.length,
      anchored: !!range?.startContainer.parentElement?.closest('[data-margin-fixture]'),
    };
  });
  for (const viewport of [{width: 390, height: 700}, {width: 914, height: 390}, {width: 390, height: 700}]) {
    await page.setViewportSize(viewport);
    await page.waitForFunction(width => window._view._view._iframeWindow.innerWidth === width, viewport.width);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const margins = await actualMargins();
    assert.ok(margins.count > 0 && margins.anchored, JSON.stringify(margins));
    assert.ok(Math.abs(margins.left - margins.expected) < 1 && Math.abs(margins.right - margins.expected) < 1,
      'rendered text must keep both configured margins late in a chapter: ' + JSON.stringify(margins));
  }
  console.log('PASS fractional EPUB column widths stay centered late in a chapter across rotation');
  await page.setViewportSize({width: 914, height: 390});
  await page.waitForFunction(() => window._view._view._iframeWindow.innerWidth === 914);
  const spreadMargins = await page.evaluate(() => {
    const view = window._view._view;
    view.setSpreadMode(1);
    view.flow.navigateToFirstPage();
    const doc = view._iframeDocument;
    const textInMargin = () => [100, 135, 180, 220, 260, 300, 340].some(y =>
      doc.elementFromPoint(view._iframeWindow.innerWidth - 2, y)?.closest('replaced-body'));
    const clipped = !textInMargin();
    doc.documentElement.classList.remove('epub-spread-clip');
    return { clipped, wouldOverflow: textInMargin() };
  });
  assert.deepEqual(spreadMargins, {clipped: true, wouldOverflow: true},
    'the following spread must not paint in the right margin');
  console.log('PASS outer EPUB margins hide the adjoining spread');
  assert.deepEqual(errors,[]);
 }finally{await browser?.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});
