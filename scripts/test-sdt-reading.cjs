const {chromium}=require('playwright'),fs=require('fs'),path=require('path'),http=require('http'),assert=require('assert/strict');
// SDT pack generated from the repository's six-page fixture using Motero's bundled PDF worker.
const root=path.resolve(__dirname,'../build/android'),fixture=path.resolve(__dirname,'../test/fixtures/boox-pages.pdf');
(async()=>{
 const server=http.createServer((req,res)=>{let u=decodeURIComponent(new URL(req.url,'http://localhost').pathname),file=u==='/touch.pdf'?fixture:path.join(root,u);if(!fs.existsSync(file)){res.writeHead(404);res.end();return;}res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.pdf':'application/pdf'})[path.extname(file)]||'application/octet-stream');fs.createReadStream(file).pipe(res);});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));let origin='http://127.0.0.1:'+server.address().port,browser;
 try{
  browser=await chromium.launch({executablePath:process.env.BOOX_TEST_BROWSER,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
  let page=await browser.newPage({viewport:{width:600,height:800},isMobile:true,hasTouch:true});page.setDefaultTimeout(30000);const errors=[];page.on('pageerror',e=>errors.push(e.stack));
  page.on("pageerror", e=>console.error(e.message));
  const cdp=await page.context().newCDPSession(page);
  const touch=(type,points)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:points.map((p,i)=>({...p,id:i+1,radiusX:2,radiusY:2}))});
  async function open(options={}){
   await page.goto(origin+'/view.html');await page.evaluate(()=>{window.messages=[];let c=new MessageChannel();c.port1.onmessage=e=>window.messages.push(JSON.parse(e.data));window.postMessage('initPort','*',[c.port2]);});
   await page.waitForFunction(()=>window.messages.some(x=>x.message?.event==='onInitialized'));
   await page.evaluate(o=>window.createView(btoa(JSON.stringify(o))),{type:'pdf',url:origin+'/touch.pdf',annotations:[],directHighlight:true,viewState:{pageIndex:0,scale:'page-width',scrollMode:0,spreadMode:0},...options});
   await page.waitForFunction(()=>window._view?._view?._resolveInitializedPromise===null);await page.evaluate(()=>window._view._view._ensureBasicPageData(0));
  }
  async function openReader(){
  await open();
  await page.evaluate(async bytes=>{
    window.setSDTPack({bytes,packVersion:1,schemaMajorVersion:1});
    window.setAppearance({margins:7,topMargin:3,bottomMargin:4,fontFamily:'sans-serif',textScale:1.1,textAlignment:'start',fontBoldness:0.5,lineHeight:1.3,wordSpacing:0,letterSpacing:0});
    await window.setReadingModeEnabled({enabled:true,flow:'scrolled'});
    if (!window._view._sdtView) throw Error('SDT not loaded');
    window.sdt=window._view._sdtView;
  },fs.readFileSync(path.resolve(__dirname,'../test/fixtures/boox-pages.sdt.b64'),'utf8').trim());
  }
  await openReader();
  const go = pageIndex => page.evaluate(pageIndex => window.navigate({
    location:btoa(JSON.stringify({pageIndex}))
  }),pageIndex);
  const atPage = i => page.waitForFunction(i=>window.sdt._getVisiblePageIndex()===i,i);
  await atPage(0);
  assert.deepEqual(await page.evaluate(()=>{
    const v=window.sdt,w=v._iframeWindow,d=w.document;
    return [!!v._directHighlight,w.getComputedStyle(d.body).paddingLeft,
      w.getComputedStyle(d.querySelector('p')).textAlign,!!v._pageFitting];
  }),[true,'42px','start',false]);
  await page.touchscreen.tap(540,33);
  await page.waitForFunction(()=>!window.sdt.androidReading.flag.hidden);
  const mark = await page.evaluate(()=>window._view._view._booxReader.findBookmark(0).id);
  await touch('touchStart',[{x:540,y:33}]);
  await page.waitForFunction(()=>window.sdt.bookmarkColors.isOpen);
  await touch('touchEnd',[]);
  await page.evaluate(()=>window.dismissBookmarkColors());
  await page.waitForFunction(()=>!window.sdt.bookmarkColors.layer);
  await go(3);
  await atPage(3);
  assert.ok(await page.evaluate(()=>window.sdt.androidReading.flag.hidden));
  assert.ok(await page.evaluate(id=>window.focusReaderBookmark(id),mark));
  await atPage(0);
  await page.evaluate(()=>window.navigate({location:btoa(JSON.stringify({position:{pageIndex:3},pdfOutlineDestination:true}))}));
  await atPage(3);
  console.log('PASS page dots, outline and shared PDF bookmark');
  await page.evaluate(()=>window._view.setFlowMode('paginated'));
  const pagination = await page.evaluate(()=>{
    const r=window.sdt.androidReading,d=r.doc;
    const target=window.sdt._getPageStartElement(3);
    const landing=r.screenOf(target)===r.current;
    const original=r.count;
    const sourceStarts=Array.from({length:6},(_,i)=>window.sdt._getPageStartElement(i));
    const natural=sourceStarts.every(el=>r.win.getComputedStyle(el).breakBefore!=='column');
    // Simulate a heading in the last few lines of a column, followed by prose.
    const spacer=d.createElement('div'),heading=d.createElement('h2'),text=d.createElement('p');
    spacer.style.height=(r.content.clientHeight-85)+'px';
    heading.style.cssText='font-size:20px;line-height:25px;margin:0';
    heading.textContent='Chapter';
    text.style.cssText='font-size:16px;line-height:20px;margin:0';
    text.textContent='The following paragraph should stay with its heading. '.repeat(12);
    r.content.prepend(spacer,heading,text);
    r.updateExtent();
    const destination=[r.screenOf(heading),r.screenOf(text)];
    spacer.remove();heading.remove();text.remove();
    const extra=d.createElement('p');
    extra.id='test-long-text';
    extra.textContent='Reflow across several screens. '.repeat(400);
    r.content.append(extra);
    r.updateExtent();
    return {landing,original,natural,destination};
  });
  assert.ok(pagination.landing && pagination.natural,JSON.stringify(pagination));
  assert.deepEqual(pagination.destination,[1,1]);
  console.log('PASS natural PDF boundaries and heading kept with first lines',pagination.original);
  const stats = await page.evaluate(()=>window.sdt.androidReading.stats());
  assert.equal(stats.epubProgressMarkers.find(m=>m.id===mark).pageIndex,0);
  assert.ok(stats.epubScreenPageCount>pagination.original);
  const profile=await page.evaluate(()=>{
    const r=window.sdt.androidReading,v=r.pdf.view,original=v._annotations;
    const marks=Array.from({length:80},(_,i)=>({...original[0],id:'benchmark-'+i}));
    const target=r.bookmarkTarget;
    let lookups=0;
    r.bookmarkTarget=function(m){lookups++;return target.call(this,m);};
    try {
      v._annotations=marks;
      r.annotationsChanged();
      lookups=0;
      const start=performance.now();
      for(let i=0;i<30;i++){
        v._annotations=[...marks,{id:'highlight',type:'highlight',color:i%2?'#ff0000':'#ffaa00'}];
        r.annotationsChanged();
      }
      const elapsed=performance.now()-start, repeated=lookups;
      v._annotations=[{...marks[0],color:'#223344'},...marks.slice(1)];
      r.annotationsChanged();
      const color=r.stats().epubProgressMarkers.find(m=>m.id===marks[0].id)?.color;
      v._annotations=[{...marks[0],position:{...marks[0].position,pageIndex:3}}];
      r.annotationsChanged();
      const moved=r.stats().epubProgressMarkers.find(m=>m.id===marks[0].id)?.pageIndex;
      v._annotations=[];
      r.annotationsChanged();
      return {elapsed,repeated,color,moved,removed:!r.stats().epubProgressMarkers.some(m=>m.kind==='bookmark')};
    }
    finally {v._annotations=original;r.bookmarkTarget=target;r.annotationsChanged();}
  });
  console.log('SDT marker work for 30 highlight changes alongside 80 bookmarks',profile);
  assert.equal(profile.color,'#223344');
  assert.ok(profile.moved>0 && profile.removed);
  assert.equal(profile.repeated,0);
  assert.ok(await page.evaluate(()=>window.navigateEpubScreenPage(1)));
  await page.waitForFunction(()=>window.sdt._iframeWindow.scrollX===600);
  await page.evaluate(()=>window.sdt._iframeWindow.scrollTo(755,0));
  await page.waitForFunction(()=>window.sdt._iframeWindow.scrollX===600);
  await page.touchscreen.tap(585,380);
  await page.waitForFunction(()=>window.sdt._iframeWindow.scrollX===1200);
  await touch('touchStart',[{x:120,y:355},{x:480,y:355}]);
  await touch('touchMove',[{x:220,y:355},{x:380,y:355}]);
  await touch('touchEnd',[]);
  await page.waitForSelector('.motero-page-overview iframe');
  await page.waitForFunction(()=>document.querySelector(".motero-page-overview iframe")?.contentDocument?.querySelector("#sdt-content")?.textContent.length > 10);
  const retained = await page.evaluate(async () => {
    const grid = document.querySelector('.motero-page-overview');
    const flag = grid.querySelector('[data-page="0"] span');
    const sheet = grid.querySelector('[data-page="2"]');
    const frame = sheet.querySelector('iframe');
    const left = grid.scrollLeft;
    const settle = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    grid.scrollLeft += sheet.offsetWidth + 12;
    await settle();
    const outside = sheet.getBoundingClientRect().right < grid.getBoundingClientRect().left;
    grid.scrollLeft = left;
    await settle();
    return [window.sdt.androidReading.flag.style.height,flag?.style.top,
        !!frame && frame === sheet.querySelector('iframe'),outside];
  });
  assert.deepEqual(retained,['38px','0px',true,true]);
  for (const [ratio,level] of [[.7,2],[.35,3],[.24,4],[.44,2]]) {
    const grid=await page.evaluate(ratio=>{
      window.sdt._overview.zoom(ratio);
      const grid=document.querySelector('.motero-page-overview'),b=grid.getBoundingClientRect();
      const whole=[...grid.children].filter(el=>{
        const r=el.getBoundingClientRect();
        return r.left>=b.left && r.right<=b.right && r.top>=b.top && r.bottom<=b.bottom;
      });
      const level=Number(grid.dataset.level),active=grid.querySelector('[aria-current=page]'),r=active.getBoundingClientRect();
      return [Number(grid.dataset.level),active.dataset.page,whole.includes(active),
        Math.floor(level*(r.left+r.width/2-b.left)/b.width),Math.floor(level*(r.top+r.height/2-b.top)/b.height),
        getComputedStyle(grid).gap];
    },ratio);
    assert.deepEqual(grid,[level,'2',true,Math.floor((level-1)/2),Math.floor(level/2),'5px 4px']);
  }
  await page.locator('.motero-page-overview [data-page="1"]').click();
  await page.waitForFunction(()=>window.sdt._iframeWindow.scrollX===600);
  console.log('PASS screen marker, snap, edge tap and paginated overview');
  for (const vertical of [false,true]) {
   await page.evaluate(v=>{window.moteroVertical=v;window.navigateEpubScreenPage(1);},vertical);
   await touch('touchStart',[{x:350,y:400}]);
   await touch('touchMove',[vertical?{x:350,y:280}:{x:230,y:400}]);
   await touch('touchEnd',[]);
   await page.waitForFunction(()=>window.sdt._iframeWindow.scrollX===1200);
  }
  await page.evaluate(()=>{window.moteroVertical=false;});
  console.log('PASS horizontal and vertical single-screen swipes');
  const x = await page.evaluate(()=>window.sdt._iframeWindow.scrollX);
  assert.equal(await page.evaluate(()=>window.turnPageWithHardwareButton(true)),'page');
  assert.equal(await page.evaluate(()=>window.sdt._iframeWindow.scrollX),x+600);
  const split = await page.evaluate(()=>{
    const r=window.sdt.androidReading;
    const block=r.blocks[0];
    const extra=document.createElement('span');
    extra.textContent='Multiple reflow screens. '.repeat(320);
    block.append(extra);
    const outline=window.sdt._structure.catalog.outline;
    window.sdt._structure.catalog.outline=[{title:'Chapter',ref:[parseInt(r.blocks.at(-1).dataset.refPath)]}];
    r.updateExtent();
    const snapshot=r.stats();
    const chapter=snapshot.epubProgressMarkers.find(m=>m.kind==='chapter');
    window.navigateEpubProgressMarker(chapter);
    const result=[snapshot.epubScreenPageCount,chapter.pageIndex,r.current,r.blocks.at(-1).getClientRects()[0].left];
    extra.remove();
    window.sdt._structure.catalog.outline=outline;
    r.updateExtent();
    r.navigate(1);
    return result;
  });
  assert.ok(split[0]>stats.epubScreenPageCount && split[1]===split[2] && split[3]>=0 && split[3]<600,JSON.stringify(split));
  console.log('PASS changed pagination places a chapter on its actual screen');
  await page.evaluate(()=>{window.sdt._iframeDocument.getElementById('test-long-text').remove();window._view.setSpreadMode(1);});
  assert.equal(await page.evaluate(()=>window.sdt._iframeWindow.getComputedStyle(window.sdt.androidReading.content).columnCount),'2');
  await page.evaluate(()=>{window._view.setSpreadMode(0);window._view.setFlowMode('scrolled');});
  await go(0);
  await atPage(0);
  await page.evaluate(()=>window.turnPageWithHardwareButton(true,0.55));
  assert.ok(await page.evaluate(()=>window.sdt._iframeDocument.querySelector('.motero-reading-position-cue > div')!==null));
  await go(0);
  await atPage(0);
  console.log('PASS pagination, spreads, return to continuous');
  await page.evaluate(()=>window.setTool({type:'ink',color:'#2ea8e5',size:3}));
  assert.equal(await page.evaluate(()=>window._view._activeView===window._view._view),true);
  await page.evaluate(()=>window.setPenEraser(true));
  assert.equal(await page.evaluate(()=>window._view._activeView._tool.type),'eraser');
  await page.evaluate(()=>{window.setPenEraser(false);window.clearTool()});
  assert.equal(await page.evaluate(()=>window._view._activeView===window.sdt),true);
  await atPage(0);
  console.log('PASS ink and eraser use the original PDF and return to the same SDT');
  await page.evaluate(()=>{window.setAnnotationToolbarOpen(true);window.setPenEraser(true)});
  const [a,b]=await page.evaluate(()=>{
    const doc=window.sdt._iframeDocument, span=doc.querySelector('#sdt-content [data-text-index]');
    const text=span.firstChild;
    return [2,17].map(i=>{const r=doc.createRange();r.setStart(text,i);r.setEnd(text,i+1);
      const box=r.getBoundingClientRect();return [box.x+box.width/2,box.y+box.height/2];});
  });
  const pen=(type,[x,y],buttons=1)=>cdp.send('Input.dispatchMouseEvent',{type,x,y,button:type==='mouseMoved'?'none':'left',buttons,pointerType:'pen',clickCount:type==='mouseMoved'?0:1,force:.5});
  await page.evaluate(()=>{
    const v=window.sdt, original=v.getAnnotationFromRange.bind(v);
    window.dragMaps=0;
    v.getAnnotationFromRange=(...args)=>{window.dragMaps++;return original(...args);};
  });
  await pen('mousePressed',a);await pen('mouseMoved',b);
  await page.waitForFunction(()=>window.sdt._directHighlight.livePreview?.range?.toString().length>0);
  assert.equal(await page.evaluate(()=>window.dragMaps),0);
  await page.evaluate(()=>window.setPenEraser(false));
  await pen('mouseReleased',b,0);
  await page.waitForFunction(()=>window._view._view._annotations.some(a=>a.type==='highlight'&&a.position.pageIndex===0));
  assert.equal(await page.evaluate(()=>window.dragMaps),1);
  assert.ok(await page.evaluate(()=>!window.sdt._iframeWindow.CSS.highlights?.has('motero-selection')));
  await page.setViewportSize({width:393,height:820});
  await page.waitForFunction(()=>window.sdt._iframeWindow.innerWidth===393);
  const alignment = await page.evaluate(()=>{
    const r=window.sdt.androidReading,w=r.win;
    window._view.setFlowMode('paginated');
    r.applyAppearance({...r.view.appearance, textAlignment:'original', margins:7, textScale:4});
    const p=r.doc.createElement('p');
    p.textContent='Multiple reflow screens. This paragraph should line up with adjacent columns. '.repeat(180);
    r.content.append(p);
    r.updateExtent();
    const last=p.getClientRects().length-2;
    const index=r.screenOf(p)+last;
    r.navigate(index);
    const rect=p.getClientRects()[last];
    const result=[r.view.scale, w.getComputedStyle(p).textAlign,rect.left,w.innerWidth-rect.right,index];
    p.remove();
    r.applyAppearance({...r.view.appearance,textAlignment:'end',textScale:1});
    result.push(w.getComputedStyle(r.content.querySelector('p')).textAlign);
    return result;
  });
  assert.deepEqual(alignment.slice(0,4),[4,'start',28,28]);
  assert.ok(alignment[4]>60 && alignment[5]==='end',JSON.stringify(alignment));
  console.log('PASS phone margins at a late column, 400% and explicit alignment');
  await page.setViewportSize({width:600,height:800});
  await page.evaluate(()=>window.setReadingModeEnabled({enabled:false}));
  assert.equal(await page.evaluate(()=>window._view._view._annotations.length),2);
  console.log('PASS barrel highlights persist in the original PDF');
  await open({pageNavigation:'continuous',pageFitting:{mode:'width',reference:'page',margin:0}});
  await page.waitForFunction(()=>window._view._view._pageFitting?.applied);
  await page.evaluate(async()=>{
    const v=window._view._view,f=v._pageFitting,viewer=f.viewer,c=viewer.container;
    const second=viewer.getPageView(1);
    await v._ensureBasicPageData(1,await viewer.pdfDocument.getPage(2));
    c.scrollTop+=second.div.getBoundingClientRect().top-c.getBoundingClientRect().top-c.clientHeight+150;
    viewer.update();
  });
  await page.waitForFunction(()=>{
    const v=window._view._view,b=v._booxReader;
    return !v._scrolling && b.viewer.currentPageNumber===1 && b.captureEdge(true)?.pageIndex===1;
  });
  await page.evaluate(()=>{
    window.started=performance.now();
    window.turnPageWithHardwareButton(true,0.55,true);
  });
  await page.waitForFunction(()=>window._view._view._iframeWindow.document.querySelector('.motero-reading-position-cue'));
  const [line,word]=await page.evaluate(()=>{
    const d=window._view._view._iframeWindow.document;
    return ['.boox-reading-edge','.motero-reading-position-cue'].map(selector=>d.querySelector(selector)?.getBoundingClientRect().top);
  });
  assert.ok(line>340 && line<380 && word>=line-35,JSON.stringify({line,word}));
  await page.waitForFunction(()=>window.messages.some(m=>m.message?.event==='onPageKeyRefreshReady'));
  assert.ok(await page.evaluate(()=>performance.now()-window.started>=420));
  await page.waitForTimeout(600);
  assert.equal(await page.evaluate(()=>window.messages.filter(m=>m.message?.event==='onPageKeyRefreshReady').length),1);
  console.log('PASS continuous reading edge on following page and one delayed refresh');
  await page.evaluate(()=>{
    const b=window._view._view._booxReader,v=b.viewer,c=v.container;
    const top=c.getBoundingClientRect().top+c.clientTop;
    const start=v.getPageView(1).div.getBoundingClientRect().top;
    // Simulate the captured viewport ending just before the second sheet.
    b.showEdge({scale:v.currentScale,next:true,offset:c.scrollTop+start-top-1});
  });
  await page.waitForFunction(()=>{
    const b=window._view._view._booxReader;
    return b.edge?.pageIndex===1 && b.edgeElement?.isConnected && b.readingCue.element?.isConnected;
  });
  await page.evaluate(()=>window.setDeviceProfile({readingAssist:false}));
  assert.equal(await page.evaluate(()=>!!window._view._view._booxReader.edgeElement),false);
  console.log('PASS reading edge in a page gap follows the next sheet and clears with the global switch');
  // The actual Chromium rendering scale is required. Playwright's emulated
  // deviceScaleFactor alone leaves layout in whole CSS pixels.
  await browser.close();
  browser=await chromium.launch({executablePath:process.env.BOOX_TEST_BROWSER,headless:true,
    args:['--no-sandbox','--disable-dev-shm-usage','--force-device-scale-factor=2.625']});
  page=await browser.newPage({viewport:{width:393,height:900},deviceScaleFactor:0});
  page.on('pageerror',e=>errors.push(e.stack));
  await openReader();
  await page.evaluate(()=>window._view.setFlowMode('paginated'));
  await page.waitForFunction(()=>window.sdt.androidReading.paged);
  const late=await page.evaluate(()=>{
    const r=window.sdt.androidReading,p=r.doc.createElement('p');
    p.textContent='Multiple reflow screens. This paragraph should line up with adjacent columns. '.repeat(1600);
    r.content.append(p);
    r.updateExtent();
    const index=r.screenOf(p)+100;
    r.navigate(index);
    const rect=p.getClientRects()[100];
    return {index,current:r.current,left:rect.left,right:r.win.innerWidth-rect.right,stride:r.stride};
  });
  assert.equal(late.current,late.index);
  assert.ok(Math.abs(late.left-late.right)<1.5,JSON.stringify(late));
  console.log('PASS fractional display scale past 100 screens',late);
  assert.deepEqual(errors,[]);
 }finally{if(browser)await browser.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});
