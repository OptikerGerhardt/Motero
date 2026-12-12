const {chromium}=require('playwright'),fs=require('fs'),path=require('path'),http=require('http'),assert=require('assert/strict');
const root=path.resolve(__dirname,'../build/android'),fixture=path.resolve(__dirname,'../test/fixtures/boox-touch.pdf');
(async()=>{
 const server=http.createServer((req,res)=>{const u=decodeURIComponent(new URL(req.url,'http://localhost').pathname),file=u==='/touch.pdf'?fixture:path.join(root,u);if(!fs.existsSync(file)){res.writeHead(404);res.end();return;}res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.pdf':'application/pdf'})[path.extname(file)]||'application/octet-stream');fs.createReadStream(file).pipe(res);});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
 try {
  browser=await chromium.launch({executablePath:process.env.BOOX_TEST_BROWSER,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await browser.newPage({viewport:{width:600,height:900},isMobile:true,hasTouch:true});page.setDefaultTimeout(45000);
  const errors=[];page.on('pageerror',e=>errors.push(e.stack));const origin='http://127.0.0.1:'+server.address().port;
  await page.goto(origin+'/view.html');await page.evaluate(()=>{window.messages=[];const c=new MessageChannel();c.port1.onmessage=e=>window.messages.push(JSON.parse(e.data));window.postMessage('initPort','*',[c.port2]);});
  await page.waitForFunction(()=>window.messages.some(x=>x.message?.event==='onInitialized'));
  await page.evaluate(o=>window.createView(btoa(JSON.stringify(o))),{type:'pdf',url:origin+'/touch.pdf',annotations:[],directHighlight:true,deviceProfile:{penOnly:true,eReader:true,eraserButtonMode:'hold'},viewState:{pageIndex:0,scale:'page-width',scrollMode:0}});
  await page.waitForFunction(()=>window._view?._view?._resolveInitializedPromise===null);
  await page.evaluate(()=>{window._view._view._tool={type:'pointer'};window.setTool({type:'ink',color:'#000000',size:2});});
  const cdp=await page.context().newCDPSession(page);
  const pen=(type,x,y,buttons=1)=>cdp.send('Input.dispatchMouseEvent',{type,x,y,button:type==='mouseMoved'?'none':'left',buttons,pointerType:'pen',clickCount:type==='mouseMoved'?0:1,force:buttons?.5:0});
  await pen('mousePressed',220,260);await pen('mouseMoved',245,285);
  const owned=await page.evaluate(()=>window._view._view._pointerDownTap?.pointerType);assert.equal(owned,'pen');
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{id:4,x:580,y:30,radiusX:20,radiusY:20}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{id:4,x:550,y:100,radiusX:20,radiusY:20}]});
  assert.equal(await page.evaluate(()=>window._view._view._pointerDownTap?.pointerType),'pen');
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await pen('mouseMoved',265,300);await pen('mouseReleased',270,310,0);
  await page.waitForFunction(()=>window._view._annotationManager._annotations.some(a=>a.type==='ink'));
  const ink=await page.evaluate(()=>window._view._annotationManager._annotations);
  assert.equal(ink.length,1);assert.equal(ink[0].type,'ink');assert.ok(ink[0].position.paths[0].length>=4);
  assert.equal(await page.evaluate(()=>!!window._view._view._pageFitting.zooming),false);
  assert.equal(await page.evaluate(()=>window._view._view._iframeWindow.document.documentElement.hasAttribute('data-e-reader')),true);
  console.log('PASS real Chromium pen stroke survives a palm at the bookmark corner without pinch/bookmark side effects');
  await page.waitForTimeout(330);
  await page.evaluate(()=>{window.setPenEraser(true);window.setPenEraser(false);});
  assert.equal(await page.evaluate(()=>window._view._tool.type),'ink');
  await page.evaluate(()=>window.setDeviceProfile({penOnly:false,eReader:false}));
  assert.equal(await page.evaluate(()=>window._view._view._iframeWindow.document.documentElement.hasAttribute('data-e-reader')),false);
  assert.equal(await page.evaluate(()=>window._view._view._isPenInUse()),false);
  await page.evaluate(()=>window.setDeviceProfile({penOnly:true,eReader:false,eraserButtonMode:'hold'}));
  await cdp.send('Input.dispatchMouseEvent',{type:'mousePressed',x:245,y:285,button:'right',buttons:2,pointerType:'pen',force:.5});
  await cdp.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:250,y:290,button:'none',buttons:2,pointerType:'pen',force:.5});
  await cdp.send('Input.dispatchMouseEvent',{type:'mouseReleased',x:250,y:290,button:'right',buttons:0,pointerType:'pen'});
  await page.waitForFunction(()=>window._view._annotationManager._annotations.length===0);
  await page.evaluate(()=>window.undoReaderAnnotation());
  await page.waitForFunction(()=>window._view._annotationManager._annotations.length===1);
  assert.equal(await page.evaluate(()=>window._view._tool.type),'ink');
  const id=await page.evaluate(()=>window._view._annotationManager._annotations[0].id);
  console.log('PASS pen barrel-button erases through right-button events, undo restores ink and the base tool survives');
  await page.evaluate(id=>window.editAnnotation({annotation:btoa(JSON.stringify({id,color:'#ff0000'}))}),id);
  assert.equal(await page.evaluate(()=>window._view._annotationManager._annotations[0].color),'#ff0000');
  await page.evaluate(()=>window.undoReaderAnnotation());
  assert.equal(await page.evaluate(()=>window._view._annotationManager._annotations[0].color),'#000000');
  await page.evaluate(()=>window.redoReaderAnnotation());
  assert.equal(await page.evaluate(()=>window._view._annotationManager._annotations[0].color),'#ff0000');
  const before=await page.evaluate(()=>window._view._annotationManager._annotations.reduce((n,a)=>n+(a.position.paths?.length||0),0));
  await pen('mousePressed',330,340);await pen('mouseMoved',350,360);
  await page.evaluate(()=>{const w=window._view._view._iframeWindow;w.dispatchEvent(new w.Event('blur'));});
  const after=await page.evaluate(()=>window._view._annotationManager._annotations.reduce((n,a)=>n+(a.position.paths?.length||0),0));
  assert.equal(after,before+1,'focus loss retains the collected stroke exactly once');
  await pen('mouseReleased',350,360,0);
  assert.equal(await page.evaluate(()=>window._view._annotationManager._annotations.reduce((n,a)=>n+(a.position.paths?.length||0),0)),after);
  console.log('PASS losing focus during a stroke commits collected samples exactly once');
  await page.evaluate(()=>{const v=window._view._view;window.setTool({type:'pointer'});window._view.selectAnnotations([v._annotations[0].id]);v._booxReader.showPalette([v._annotations[0]]);});
  const colorPoint=await page.evaluate(()=>{const v=window._view._view,b=v._booxReader.palette.querySelector('[data-color="#5fb236"]'),r=b.getBoundingClientRect(),f=v._iframe.getBoundingClientRect();return{x:f.left+r.left+r.width/2,y:f.top+r.top+r.height/2};});
  await pen('mousePressed',colorPoint.x,colorPoint.y);
  assert.equal(await page.evaluate(()=>!!window._view._view._booxReader.palette?.isConnected),true,'pen down on color keeps the quickbar alive');
  await pen('mouseReleased',colorPoint.x,colorPoint.y,0);
  await page.waitForFunction(()=>window._view._view._annotations[0].color==='#5fb236');
  await page.waitForFunction(()=>window._view.getSelectedAnnotationIDs().length===0);
  console.log('PASS pen color choice clears selection');
  await page.evaluate(async()=>{window.clearTool();window.setReaderChromeVisible(true);await window._view._view._ensureBasicPageData(0);});
  const wordPoints=indices=>page.evaluate(indices=>{const v=window._view._view,p=v._pageFitting.viewer.getPageView(0),r=p.div.getBoundingClientRect(),f=v._iframe.getBoundingClientRect();const chars=v._pdfPages[0].chars;const points=indices.map(i=>{const c=chars[i],xy=p.viewport.convertToViewportPoint((c.rect[0]+c.rect[2])/2,(c.rect[1]+c.rect[3])/2);return{x:r.left+f.left+xy[0],y:r.top+f.top+xy[1]};});return points;},indices);
  const word=await wordPoints([70,84]);
  await pen('mousePressed',word[0].x,word[0].y);await page.waitForTimeout(260);
  assert.equal(await page.evaluate(()=>window._view._view._directHighlight.gesture.active),true,'pen hold highlights while chrome is visible');
  await pen('mouseMoved',word[1].x,word[1].y);await pen('mouseReleased',word[1].x,word[1].y,0);
  await page.waitForFunction(()=>window._view._annotationManager._annotations.some(a=>a.type==='highlight'));
  assert.equal(await page.evaluate(()=>window._view._view._readerChromeVisible),true);
  console.log('PASS stylus drag highlighting remains available with open chrome and no selected drawing tool');

  await page.evaluate(()=>{
    window.setTool({type:'eraser',size:12,eraserMode:'area'});
    window.setPenEraser(true);
  });
  assert.equal(await page.evaluate(()=>window._view._tool.type),'ink');
  await page.evaluate(()=>window.setPenEraser(false));
  assert.equal(await page.evaluate(()=>window._view._tool.type),'eraser');
  await page.evaluate(()=>{window.clearTool();window.setAnnotationToolbarOpen(true);window.setReaderHighlightColor('#5fb236');window.setDirectHighlight(false);});
  const neutral = await page.evaluate(()=>({
    count:window._view._annotationManager._annotations.length,
    taps:window.messages.filter(m=>m.message?.event==='onBackdropTap').length
  }));
  await pen('mousePressed',word[0].x,word[0].y);
  await pen('mouseMoved',word[1].x,word[1].y);
  await pen('mouseReleased',word[1].x,word[1].y,0);
  assert.deepEqual(await page.evaluate(()=>({
    count:window._view._annotationManager._annotations.length,
    taps:window.messages.filter(m=>m.message?.event==='onBackdropTap').length
  })),neutral);
  // An eraser latched in Toggle mode must not arm the neutral highlighter.
  await page.evaluate(()=>window.setPenEraser(true, 'key', false));
  await pen('mousePressed',word[0].x,word[0].y);
  await pen('mouseMoved',word[1].x,word[1].y);
  await pen('mouseReleased',word[1].x,word[1].y,0);
  assert.equal(await page.evaluate(()=>window._view._annotationManager._annotations.length),neutral.count);
  await page.evaluate(()=>window.setPenEraser(true, 'native', true));
  const nativeSelect = await page.evaluate(() => {
    const v = window._view._view, doc = v._iframeWindow.document, w = doc.defaultView;
    const layer = doc.querySelector('.textLayer');
    const key = new w.KeyboardEvent('keydown', {key:'a', ctrlKey:true, bubbles:true, cancelable:true});
    layer.dispatchEvent(key);
    const menu = new w.MouseEvent('contextmenu', {button:2, bubbles:true, cancelable:true});
    layer.dispatchEvent(menu);
    const selected = w.getSelection();
    selected.selectAllChildren(layer);
    doc.dispatchEvent(new w.Event('selectionchange'));
    return {shortcutBlocked:key.defaultPrevented, menuBlocked:menu.defaultPrevented, collapsed:selected.isCollapsed};
  });
  assert.deepEqual(nativeSelect,{shortcutBlocked:true,menuBlocked:true,collapsed:true});
  assert.equal(await page.evaluate(()=>window._view._annotationManager._annotations.length),neutral.count);
  assert.equal(await page.evaluate(()=>window._view._tool.type),'pointer');
  const tapWord = (await wordPoints([101]))[0];
  await pen('mousePressed',tapWord.x,tapWord.y);
  await page.waitForFunction(()=>window._view._view._directHighlight.gesture.active);
  await pen('mouseReleased',tapWord.x,tapWord.y,0);
  assert.equal(await page.evaluate(()=>!!window._view._view._booxReader.palette),false,
    'a stationary barrel tap on unmarked text does not open a palette');
  assert.equal(await page.evaluate(()=>window._view._annotationManager._annotations.length),neutral.count);
  const nextWord=await wordPoints([118,132]);
  await pen('mousePressed',nextWord[0].x,nextWord[0].y);
  await page.waitForFunction(()=>window._view._view._directHighlight.gesture.active);
  await pen('mouseMoved',nextWord[1].x,nextWord[1].y);
  await pen('mouseReleased',nextWord[1].x,nextWord[1].y,0);
  await page.evaluate(()=>{window.setPenEraser(false);window.setPenEraser(false, 'native');});
  await page.waitForFunction(n=>window._view._annotationManager._annotations.length===n+1,neutral.count);
  assert.equal(await page.evaluate(()=>window._view._annotationManager._annotations.some(a=>a.type==='highlight' && a.color==='#5fb236')),true);
  await page.evaluate(() => {
    window._view._view._booxReader.closePalette();
    window.setReaderHighlightColor('#e56eee');
  });
  await page.waitForTimeout(330);
  const midContactWord=await wordPoints([166,180]);
  await pen('mousePressed',midContactWord[0].x-12,midContactWord[0].y);
  await page.evaluate(()=>window.setPenEraser(true, 'native', true));
  await pen('mouseMoved',midContactWord[0].x,midContactWord[0].y);
  await page.waitForFunction(()=>window._view._view._directHighlight.gesture.active);
  await pen('mouseMoved',midContactWord[1].x,midContactWord[1].y);
  const selectionText = () => page.evaluate(() => window._view._view._selectionRanges.map(range=>range.text).join('\n'));
  const beforeRelease = await selectionText();
  await page.evaluate(()=>window.setPenEraser(false, 'native', false));
  await pen('mouseMoved',midContactWord[1].x,midContactWord[1].y+60);
  assert.equal(await page.evaluate(()=>window._view._view._directHighlight.gesture.active),true);
  assert.equal(await page.evaluate(()=>window._view._annotationManager._annotations.some(a=>a.color==='#e56eee')),false);
  const beforeLift = await selectionText();
  assert.ok(beforeLift.length > beforeRelease.length,'pen movement after button release extends the selection');
  await pen('mouseReleased',midContactWord[1].x,midContactWord[1].y+60,0);
  await page.waitForFunction(()=>window._view._annotationManager._annotations.some(a=>a.type==='highlight' && a.color==='#e56eee'));
  const saved = await page.evaluate(()=>window._view._annotationManager._annotations.filter(a=>a.type==='highlight' && a.color==='#e56eee'));
  assert.equal(saved.length,1);
  assert.equal(saved[0].text,beforeLift);
  console.log('PASS barrel highlighting continues after releasing the button and saves on pen lift');
  console.log('PASS eraser inversion and neutral pen behavior, including selected-color highlights with touch highlighting disabled');
  await page.waitForFunction(()=>!!window._view._view._booxReader.palette);
  const countBeforeDismiss=await page.evaluate(()=>window._view._annotationManager._annotations.length);
  const blank=await page.evaluate(()=>{
    const view=window._view._view, rect=view._iframe.getBoundingClientRect();
    return {x:rect.left+rect.width/2,y:rect.bottom-30};
  });
  await pen('mousePressed',blank.x,blank.y);
  await pen('mouseReleased',blank.x,blank.y,0);
  await page.waitForFunction(()=>!window._view._view._booxReader.palette
    && window._view._view.getSelectedAnnotations().length===0);
  assert.equal(await page.evaluate(()=>window._view._annotationManager._annotations.length),countBeforeDismiss);
  console.log('PASS a pen tap outside dismisses the quick palette after barrel highlighting');

  const resize = await page.evaluate(id => {
    const reader = window._view, view = reader._view;
    reader.selectAnnotations([id]);
    const annotation = view.getSelectedAnnotations()[0];
    const page = view._pageFitting.viewer.getPageView(annotation.position.pageIndex);
    const [,,right,top] = annotation.position.rects.at(-1), bottom = annotation.position.rects.at(-1)[1];
    const [x,y] = page.viewport.convertToViewportPoint(right, (top+bottom)/2);
    const iframe = view._iframe.getBoundingClientRect(), rect = page.div.getBoundingClientRect();
    window.setPenEraser(true, 'native', true);
    return {x:iframe.left+rect.left+x,y:iframe.top+rect.top+y, text:annotation.text};
  }, saved[0].id);
  await pen('mousePressed',resize.x,resize.y);
  assert.equal(await page.evaluate(()=>window._view._view.action?.type),'updateAnnotationRange');
  const [shorterEnd] = await wordPoints([190]);
  for (let step=1;step<=5;step++) {
    await pen('mouseMoved',resize.x+(shorterEnd.x-resize.x)*step/5,resize.y+(shorterEnd.y-resize.y)*step/5);
    await page.waitForTimeout(30);
  }
  await page.waitForFunction(text=>{
    const action = window._view._view.action;
    return action?.triggered && action.annotation.text!==text;
  },resize.text);
  await pen('mouseReleased',shorterEnd.x,shorterEnd.y,0);
  await page.evaluate(()=>window.setPenEraser(false, 'native', false));
  const edited = await page.evaluate(id=>window._view._annotationManager._annotations.find(a=>a.id===id), saved[0].id);
  assert.notEqual(edited.text,resize.text);
  assert.deepEqual(await page.evaluate(()=>window._view.getSelectedAnnotationIDs()),[edited.id]);
  assert.equal(await page.evaluate(()=>!!window._view._view._booxReader.palette),false);
  for (const held of [false,true]) {
    await page.evaluate(({id,held})=>{
      window._view.selectAnnotations([id]);
      window.setPenEraser(held, 'native', held);
    },{id:edited.id,held});
    await pen('mousePressed',blank.x,blank.y);
    await pen('mouseReleased',blank.x,blank.y,0);
    await page.waitForFunction(()=>window._view.getSelectedAnnotationIDs().length===0);
    assert.deepEqual(await page.evaluate(id=>window._view._annotationManager._annotations.find(a=>a.id===id),edited.id),edited);
  }
  await page.evaluate(()=>window.setPenEraser(false, 'native', false));
  console.log('PASS a pen tap outside clears a PDF highlight after a barrel-button resize');

  await page.evaluate(() => {
    window._view._view._booxReader.closePalette();
    window.setReaderChromeVisible(false);
    window.setAnnotationToolbarOpen(false);
    window.clearTool();
  });
  const grayCount = await page.evaluate(()=>window._view._annotationManager._annotations.length);
  const backdropCount = await page.evaluate(()=>window.messages.filter(m=>m.message?.event==='onBackdropTap').length);
  await pen('mousePressed',300,170);
  await pen('mouseReleased',300,170,0);
  assert.equal(await page.evaluate(()=>window._view._tool.type),'pointer');
  assert.equal(await page.evaluate(()=>window._view._annotationManager._annotations.length),grayCount);
  assert.equal(await page.evaluate(()=>window.messages.filter(m=>m.message?.event==='onBackdropTap').length),backdropCount);
  await page.evaluate(()=>{window.setReaderHighlightColor('#a28ae5');window.setPenEraser(true,'native',true);});
  const grayWord=await wordPoints([350,364]);
  await pen('mousePressed',grayWord[0].x,grayWord[0].y);
  await page.waitForFunction(()=>window._view._view._directHighlight.gesture.active);
  await pen('mouseMoved',grayWord[1].x,grayWord[1].y);
  await pen('mouseReleased',grayWord[1].x,grayWord[1].y,0);
  await page.evaluate(()=>window.setPenEraser(false,'native',false));
  await page.waitForFunction(n=>window._view._annotationManager._annotations.length===n+1,grayCount);
  assert.ok(await page.evaluate(()=>window._view._annotationManager._annotations.some(a=>a.type==='highlight' && a.color==='#a28ae5')));
  console.log('PASS gray pen is a pointer and a native barrel drag highlights without opening the toolbar');
  await page.evaluate(()=>{window._view._view._booxReader.closePalette();window.setPenEraser(true,'native',true);});
  const sinceTap = await page.evaluate(()=>window.messages.length);
  await pen('mousePressed',word[0].x+3,word[0].y);
  await pen('mouseReleased',word[0].x+3,word[0].y,0);
  await page.waitForFunction(begin=>window.messages.slice(begin).some(m=>
    m.message?.event==='onSetAnnotationPopup' && m.message.params?.annotation?.type==='highlight'), sinceTap);
  assert.equal(await page.evaluate(()=>window._view._annotationManager._annotations.length),grayCount+1);
  await page.evaluate(async()=>{
    window.setPenEraser(false,'native',false);
    window.dismissReaderSelection();
    const reader=window._view._view._booxReader;
    await reader.addBookmark(reader.bookmarkPageIndex());
  });
  const flag = page.frameLocator('#view iframe').locator('.motero-bookmark-indicator:visible, [data-reader-bookmark]:not([data-reader-bookmark-suppressed]):visible');
  await flag.waitFor({state:'visible'});
  const bounds = await flag.boundingBox();
  await page.evaluate(()=>window.setPenEraser(true,'native',true));
  await pen('mousePressed',bounds.x+bounds.width/2,bounds.y+8);
  await pen('mouseReleased',bounds.x+bounds.width/2,bounds.y+8,0);
  const swatch = page.frameLocator('#view iframe').locator('.motero-bookmark-ribbon button[data-color="#5fb236"]');
  await swatch.waitFor({state:'visible'});
  await page.waitForFunction(() => {
    const doc = window._view._view._iframeWindow.document;
    const button = doc.querySelector('.motero-bookmark-ribbon button[data-color="#5fb236"]');
    if (!button) return false;
    const rect = button.getBoundingClientRect();
    return button.contains(doc.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2));
  });
  await page.evaluate(()=>window.setPenEraser(false,'native',false));
  const colorBox = await swatch.boundingBox();
  await pen('mousePressed',colorBox.x+colorBox.width/2,colorBox.y+colorBox.height/2);
  await pen('mouseReleased',colorBox.x+colorBox.width/2,colorBox.y+colorBox.height/2,0);
  await page.waitForFunction(()=>window._view._annotationManager._annotations.some(a=>a.type==='note' && a.color==='#5fb236'));
  console.log('PASS barrel tap opens the existing PDF highlight or bookmark; plain pen tap selects a swatch');

  const pdfTool = () => page.evaluate(()=>window._view._view.action?.type);
  for (const [base, swapped] of [['ink','erase'],['eraser','ink']]) {
    const restored = base==='eraser' ? 'erase' : 'ink';
    await page.evaluate(tool=>{
      window._view._view._booxReader.closePalette();
      window.setTool({type:tool,color:'#000000',size:2});
      window.setPenEraser(true,'native',true);
    },base);
    await pen('mousePressed',400,370);
    assert.equal(await pdfTool(),swapped,base+' uses the opposite tool on the first contact sample');
    await pen('mouseReleased',400,370,0);
    await page.evaluate(()=>window.setPenEraser(false,'native',false));
    assert.equal(await page.evaluate(()=>window._view._tool.type),base);
    await pen('mousePressed',420,395);
    assert.equal(await pdfTool(),restored);
    await page.evaluate(()=>window.setPenEraser(true,'native',true));
    await pen('mouseMoved',430,405);
    assert.equal(await pdfTool(),swapped,base+' can still switch during contact');
    await page.evaluate(()=>window.setPenEraser(false,'native',false));
    await pen('mouseMoved',445,420);
    assert.equal(await pdfTool(),restored);
    await pen('mouseReleased',445,420,0);
  }
  console.log('PASS explicit PDF ink and eraser invert before and during contact, then restore on release');
  assert.deepEqual(errors,[]);
  console.log('PASS hardware eraser restores the base tool; native edits use undo/redo; disabling the profile removes its presentation');
 } finally {if(browser)await browser.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});
