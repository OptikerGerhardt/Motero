const {chromium}=require('playwright');
const fs=require('fs'),path=require('path'),http=require('http'),assert=require('assert/strict');
const root=path.resolve(__dirname,'../build/android'),fixture=path.resolve(__dirname,'../test/fixtures/boox-fitting.pdf');
(async()=>{
 const server=http.createServer((req,res)=>{const u=new URL(req.url,'http://localhost').pathname,file=u==='/fixture.pdf'?fixture:path.join(root,u);if(!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);return res.end();}res.setHeader('Content-Type',({'.mjs':'text/javascript','.js':'text/javascript','.html':'text/html','.css':'text/css','.pdf':'application/pdf','.wasm':'application/wasm'})[path.extname(file)]||'application/octet-stream');fs.createReadStream(file).pipe(res);});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
 try{
  browser=await chromium.launch({executablePath:process.env.BOOX_TEST_BROWSER,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await browser.newPage({viewport:{width:900,height:750},isMobile:true,hasTouch:true});page.setDefaultTimeout(30000);
  const errors=[];page.on('pageerror',e=>errors.push(e.stack));const origin='http://127.0.0.1:'+server.address().port;
  const cdp=await page.context().newCDPSession(page);
  const touch=(type,points=[])=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:points.map((p,i)=>({...p,id:i+1,radiusX:2,radiusY:2}))});
  const drag=async(p,q)=>{await touch('touchStart',[p]);for(let i=1;i<=8;i++){await touch('touchMove',[{x:p.x+(q.x-p.x)*i/8,y:p.y+(q.y-p.y)*i/8}]);await page.waitForTimeout(12);}await touch('touchEnd');await page.waitForTimeout(180);};
  async function open({spreadMode=0,scrollMode=0,pageIndex=5,mode='content',crop=[.1,.3,.9,.6],navigation='jumped'}={}){
   await page.goto(origin+'/view.html');await page.evaluate(()=>{window.messages=[];const c=new MessageChannel();c.port1.onmessage=e=>window.messages.push(JSON.parse(e.data));window.postMessage('initPort','*',[c.port2]);});
   await page.waitForFunction(()=>window.messages.some(m=>m.message?.event==='onInitialized'));
   await page.evaluate(o=>window.createView(btoa(JSON.stringify(o))),{type:'pdf',url:origin+'/fixture.pdf',annotations:[],directHighlight:true,pageNavigation:navigation,indicatorInsets:{top:32,right:0},viewState:{pageIndex,scale:'page-width',scrollMode,spreadMode},pageFitting:{mode,reference:'cropped-content',margin:0,cropMode:'manual',manualCrop:{all:crop}}});
   try {await page.waitForFunction(()=>{const v=window._view?._view,f=v?._pageFitting;return f?.applied&&!f.pendingPage&&!f.applying&&!v._scrolling;});} catch(e) {console.error('OPEN STATE',errors,await page.evaluate(()=>{const v=window._view?._view,f=v?._pageFitting;return{applied:f?.applied,pending:f?.pendingPage,applying:f?.applying,active:f?.active,scrolling:v?._scrolling,pages:f?.viewer.pagesCount,index:f?.viewer.currentPageNumber,options:f?.options};}));throw e;}
  }
  for (const [mode, axis, cross] of [[0,'top','left'], [1,'left','top'], [2,'top','left']]) {
   await open({pageIndex:0, scrollMode:mode, navigation:'continuous', mode:'width', crop:[0,0,1,1]});
   await page.evaluate(async () => {
    const view = window._view._view;
    const fitting = view._pageFitting;
    await window.setPageFitting({...fitting.options, mode:'none'});
    fitting.viewer.currentScale = .2;
    fitting.viewer.container.scrollTo(0,0);
   });
   await page.waitForFunction(({axis,cross}) => {
    const viewer = window._view._view._pageFitting.viewer;
    const first = viewer.getPageView(0).div.getBoundingClientRect();
    const second = viewer.getPageView(1).div.getBoundingClientRect();
    const later = viewer.getPageView(10).div.getBoundingClientRect();
    const lane = rect => rect[axis] + (axis === 'top' ? rect.height / 2 : 0);
    return Math.abs(lane(first) - lane(second)) < 2 && second[cross] > first[cross] + 35
      && later[axis] > first[axis] + 35;
   }, {axis,cross});
   assert.equal(await page.evaluate(() => window._view._view._pageFitting.viewer.scrollMode), mode === 2 ? 0 : mode);
  }
  console.log('PASS uncropped native PDF wraps by scroll direction and migrates legacy Wrapped to Vertical');
  for(const spreadMode of [1,2]){
   const first=spreadMode===1?4:5;await open({spreadMode,pageIndex:first,navigation:'continuous',mode:'width',crop:[0,0,1,1]});
   await page.evaluate(async i=>{
    const v=window._view._view;
    const viewer=v._pageFitting.viewer;
    for(const index of [i,i+1]) {
     const leaf=viewer.getPageView(index);
     if(!leaf.pdfPage) leaf.setPdfPage(await viewer.pdfDocument.getPage(index+1));
     await v._ensureBasicPageData(index);
    }
    for(const [n,color,tags] of [[i,'#000000',[]],[i+1,'#2ea8e5',[{name:'Bookmark'}]]]){
     v._onAddAnnotation({type:'note',color,tags,pageLabel:String(n+1),
      sortIndex:String(n).padStart(5,'0')+'|00001',comment:'Bookmark · fixture',
      position:{pageIndex:n,rects:[[10,10,32,32]]}});
    }
    v._render();
   },first);
   for (const top of [70,40,20,0,-12,-30,20,40,70]) {
    const results = await page.evaluate(async ({index, top}) => {
      const reader = window._view._view._booxReader, {viewer, indicators} = reader;
      const frame = viewer.getPageView(index).div.getBoundingClientRect();
      viewer.container.scrollTop += frame.top - top;
      viewer.update();
      for(let attempt=0;attempt<30;attempt++){
        await new Promise(resolve => requestAnimationFrame(resolve));
        if([index,index+1].every(i=>viewer.getPageView(i).div.querySelector('[data-reader-bookmark]')))break;
      }
      indicators.update();
      const bounds = viewer.container.getBoundingClientRect();
      return [index,index+1].map(i => {
        const page = viewer.getPageView(i);
        const physical = page.div.querySelector('[data-reader-bookmark]');
        const actual = physical?.getBoundingClientRect();
        const anchor = indicators.anchor(i);
        const fallback = indicators.flags.get(i);
        const sheet = page.div.getBoundingClientRect();
        return {exists:!!actual, fallback:!!fallback, anchorTop:anchor?.top, top:actual?.top,
          shape:actual?.width / actual?.height, offset:sheet.right - actual?.right,
          pageTop:sheet.top, viewportTop:bounds.top, width:anchor?.width, height:anchor?.height, suppressed:physical?.hasAttribute('data-reader-bookmark-suppressed'),
          hit:anchor && indicators.pageAtFlag(anchor.left + anchor.width / 2, anchor.top + 5), index:i};
      });
    }, {index:first, top});
    for (const flag of results) {
      assert.ok(flag.exists, JSON.stringify(flag));
      assert.ok(flag.offset > 0 && Math.abs(flag.top - flag.pageTop) < 1, JSON.stringify(flag));
      assert.ok(Math.abs(flag.shape - 14 / 20) < .02, JSON.stringify(flag));
      const aboveViewport = flag.pageTop < flag.viewportTop - 1;
      assert.equal(flag.fallback, aboveViewport, JSON.stringify(flag));
      assert.equal(flag.suppressed, aboveViewport, JSON.stringify(flag));
      assert.ok(Math.abs(flag.anchorTop - Math.max(flag.viewportTop, flag.pageTop)) < 1, JSON.stringify(flag));
      if (aboveViewport) {
        assert.equal(flag.width, 44);
        assert.ok(Math.abs(flag.width / flag.height - 14 / 20) < .02, JSON.stringify(flag));
      }
      assert.equal(flag.hit, flag.index);
    }
   }
   await page.evaluate(() => window._view._view._navigateToPage({pageIndex:11}));
   await page.waitForFunction(index => {
     const {indicators} = window._view._view._booxReader;
     return !indicators.anchor(index) && !indicators.anchor(index+1) && indicators.flags.size === 0;
   }, first);
   console.log('PASS stable per-leaf bookmark flags in spread '+spreadMode);
  }
  for (const [pageIndex,scrollMode,width,height] of [[5,0,600,850],[1,1,930,550],[10,1,930,550]]) {
   await page.setViewportSize({width,height});
   await open({pageIndex, scrollMode, navigation:'continuous', mode:'width', crop:[.1,0,.8,1]});
   const originIndex = await page.evaluate(()=>window._view._view._pageFitting.viewer.currentPageNumber - 1);
   await touch('touchStart',[{x:350,y:370},{x:550,y:370}]);
   for (const scale of [.52,.34,.22]) {
    await page.evaluate(scale=>{window._view._view._pageFitting.viewer.currentScale=scale;},scale);
    await page.waitForFunction(index=>{
     const f=window._view._view._pageFitting, c=f.viewer.container, viewport=f.viewportFrame();
     const [frame]=f.pageFrames([index]);
     const covered = frame.right>viewport.left && frame.left<viewport.right &&
       frame.bottom>viewport.top && frame.top<viewport.bottom;
     const axis = (actual, min, max, offset) => Math.abs(actual - Math.min(max,Math.max(min,actual+offset))) < 3;
     return f.overviewZoomIndex===index && covered &&
       axis(c.scrollLeft,0,c.scrollWidth-c.clientWidth,(frame.left+frame.right-viewport.left-viewport.right)/2) &&
       axis(c.scrollTop,0,c.scrollHeight-c.clientHeight,(frame.top+frame.bottom-viewport.top-viewport.bottom)/2);
    },originIndex);
   }
   await touch('touchEnd');
   await page.waitForFunction(()=>window._view._view._pageFitting.overviewZoomIndex == null);
  }
  await page.setViewportSize({width:900,height:750});
  console.log('PASS the original PDF page stays centered through multiple zoom reflows');
  await open({pageIndex:5, navigation:'continuous', mode:'width', crop:[.1,0,.8,1]});
  const cropped = await page.evaluate(async () => {
    const view = window._view._view;
    const reader = view._booxReader, {viewer, indicators} = reader;
    const index = 5, paper = viewer.getPageView(index).div;
    await reader.addBookmark(index);
    const bounds = viewer.container.getBoundingClientRect();
    viewer.container.scrollTop += paper.getBoundingClientRect().top - bounds.top - 45;
    viewer.update();
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    indicators.update();
    const flag = indicators.flags.get(index)?.getBoundingClientRect();
    return { top: flag?.top, paperTop: paper.getBoundingClientRect().top, viewportTop: bounds.top,
      right: flag?.right, cropRight: view._pageFitting.layout.frames.get(index).getBoundingClientRect().right };
  });
  assert.ok(cropped.paperTop > cropped.viewportTop + 10, JSON.stringify(cropped));
  assert.ok(Math.abs(cropped.top - cropped.paperTop) < 1, JSON.stringify(cropped));
  assert.ok(cropped.right <= cropped.cropRight + 1, JSON.stringify(cropped));
  console.log('PASS horizontal cropping keeps the ribbon on the visible paper top');
  for(const scrollMode of [0,1,2])for(const mode of ['content','height']){
   await open({scrollMode,mode});
   for(const pageIndex of [0,5,11]){
    await page.evaluate(i=>window._view._view._navigateToPage({pageIndex:i}),pageIndex);
    const center=await page.evaluate(()=>{const f=window._view._view._pageFitting,v=f.viewer,c=v.container,b=f.layout.boxes[v.currentPageNumber-1];return{x:b.x+b.width/2-c.scrollLeft-c.clientWidth/2,y:b.y+b.height/2-c.scrollTop-c.clientHeight/2};});
    assert.ok(Math.abs(center.x)<3&&Math.abs(center.y)<3,JSON.stringify({scrollMode,mode,pageIndex,center}));
   }
  }
  console.log('PASS first/middle/last single-page Content/Height fitting centers in all three scroll modes');
  await page.setViewportSize({width:900,height:450});
  for(const horizontal of [false,true]){
   await open(horizontal?{scrollMode:1,mode:'height',crop:[.05,.4,.95,.6]}:{mode:'width',crop:[0,0,1,1]});
   const snapshot=()=>page.evaluate(()=>{const v=window._view._view._pageFitting.viewer;return{x:v.container.scrollLeft,y:v.container.scrollTop,page:v.currentPageNumber};});
   const before=await snapshot();await drag({x:500,y:300},horizontal?{x:350,y:250}:{x:450,y:150});const after=await snapshot();
   assert.equal(after.page,before.page,'panning an oversized page cannot turn it');
   assert.ok((horizontal?after.x-before.x:after.y-before.y)>10,JSON.stringify({horizontal,before,after}));
   assert.ok(Math.abs(horizontal?after.y-before.y:after.x-before.x)<=1,'cross-axis drift is locked');
  }
  console.log('PASS one-finger Jumped panning follows the selected axis without cross-axis drift');
  await open({mode:'width',crop:[0,0,1,1]});
  await page.evaluate(()=>window.turnPageWithHardwareButton(true,.35));
  await page.waitForFunction(()=>!!window._view._view._iframeWindow.document.querySelector('.motero-reading-position-cue'));
  const cue=await page.evaluate(()=>{const v=window._view._view,e=v._iframeWindow.document.querySelector('.motero-reading-position-cue'),ring=e.querySelector('ellipse');return{stroke:ring.getAttribute('stroke'),path:ring.getAttribute('pathLength'),passive:v._iframeWindow.getComputedStyle(e).pointerEvents,frames:ring.getAnimations()[0]?.effect.getKeyframes().map(f=>f.strokeDashoffset)};});
  assert.equal(cue.stroke,'#000');assert.equal(cue.path,'1');assert.equal(cue.passive,'none');assert.ok(cue.frames?.includes('1'));
  await page.evaluate(()=>window.turnPageWithHardwareButton(true,0));
  await page.waitForFunction(()=>!!window._view._view._iframeWindow.document.querySelector('.motero-reading-position-cue'));
  assert.equal(await page.evaluate(()=>window._view._view._pageFitting.viewer.currentPageNumber),7);
  await page.evaluate(()=>window.setDeviceProfile({readingAssist:false}));assert.equal(await page.evaluate(()=>!!window._view._view._iframeWindow.document.querySelector('.motero-reading-position-cue')),false);
  await page.evaluate(()=>window.turnPageWithHardwareButton(true,.2));await page.waitForTimeout(250);assert.equal(await page.evaluate(()=>!!window._view._view._iframeWindow.document.querySelector('.motero-reading-position-cue')),false);
  console.log('PASS black contour drawing, partial-width eligibility and live global Reading Assist switch');
  const paragraphs = Array.from({length: 24}, (_, i) =>
    `<p id="paragraph-${i}">${'The visible paragraph should stay at the top after reflow. '.repeat(22)}</p>`).join('');
  await page.route('**/snapshot.html', route => route.fulfill({
    contentType: 'text/html',
    body: `<!doctype html><meta charset="utf-8"><style>html { overflow-anchor: none; }</style>
      <p style="position: fixed; top: -12px">Fixed toolbar</p><article>${paragraphs}</article>`,
  }));
  await page.setViewportSize({width: 390, height: 750});
  await page.goto(origin+'/view.html');
  await page.evaluate(() => {
    window.messages = [];
    const channel = new MessageChannel();
    channel.port1.onmessage = event => window.messages.push(JSON.parse(event.data));
    window.postMessage('initPort', '*', [channel.port2]);
  });
  await page.waitForFunction(() => window.messages.some(m => m.message?.event === 'onInitialized'));
  await page.evaluate(url => window.createView(btoa(JSON.stringify({type: 'snapshot', url, annotations: []}))), origin+'/snapshot.html');
  await page.waitForFunction(() => window.messages.some(m => m.message?.event === 'onViewContentInitialized'));
  await page.evaluate(() => {
    const view = window._view._view;
    const rect = view._iframeDocument.getElementById('paragraph-12').getBoundingClientRect();
    view._iframeWindow.scrollBy({top: rect.top + rect.height / 3, behavior: 'instant'});
  });
  const anchor = async () => page.evaluate(() => {
    const rect = window._view._view._iframeDocument.getElementById('paragraph-12').getBoundingClientRect();
    return -rect.top / rect.height;
  });
  const initialAnchor = await anchor();
  assert.ok(Math.abs(initialAnchor - 1 / 3) < 0.02);
  await page.setViewportSize({width: 850, height: 450});
  await page.waitForFunction(() => window._view._view._iframeWindow.innerWidth === 850);
  assert.ok(Math.abs(await anchor() - initialAnchor) < 0.02, 'snapshot resize keeps the reading position');
  await page.evaluate(() => window._view._view.zoomBy(.3));
  assert.ok(Math.abs(await anchor() - initialAnchor) < 0.02, 'snapshot zoom keeps the reading position');
  console.log('PASS snapshot resize and zoom keep the visible paragraph anchored');
  assert.deepEqual(errors,[]);
 }finally{await browser?.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});
