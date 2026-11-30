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
   await page.evaluate(o=>window.createView(btoa(JSON.stringify(o))),{type:'epub',url:origin+'/navigation.epub',annotations:[],directHighlight:true,viewState:{flowMode:flow,spreadMode:0,appearance:{lineHeight:1.2,wordSpacing:0,letterSpacing:0,pageWidth:0,margins:8,fontFamily:'serif'}}});
   await page.waitForFunction(()=>window._view?._view?.initialized&&window._view._view.flow?.startRange);
  }
  const point=()=>page.evaluate(()=>{
   const v=window._view._view,d=v._iframeDocument,f=v._iframe.getBoundingClientRect();
   const p=Array.from(d.querySelectorAll('p')).find(p=>{const r=p.getBoundingClientRect();return r.top>100&&r.top<400&&r.left>=0&&r.left<300;});
   const range=d.createRange();range.setStart(p.firstChild,0);range.setEnd(p.firstChild,7);const r=range.getBoundingClientRect();
   return{x:f.left+r.left+15,y:f.top+(r.top+r.bottom)/2};
  });
  for(const flow of ['paginated','scrolled']){
   await open(flow);
   await page.evaluate(()=>window.setReaderHighlightColor('#c44eff'));
   const p=await point();
   await touch('touchStart',[p]);
   await page.waitForFunction(()=>window._view._view._previewAnnotation?.color==='#c44eff');
   await page.evaluate(()=>window.setReaderHighlightColor('#5fb236'));
   await touch('touchMove',[{x:p.x+60,y:p.y+25}]);
   await touch('touchMove',[{x:p.x+130,y:p.y+25}]);
   await touch('touchEnd',[]);
   await page.waitForFunction(()=>window._view._annotationManager._annotations.some(a=>a.type==='highlight'));
   const created=await page.evaluate(()=>{const v=window._view._view,a=window._view._annotationManager._annotations;return{count:a.length,text:a[0].text,palette:!!v._iframeDocument.querySelector('.boox-highlight-palette'),preview:!!v._previewAnnotation,selection:v._iframeWindow.getSelection().toString()};});
   assert.equal(created.count,1);assert.ok(created.text.includes('Chapter'));assert.equal(created.palette,true);assert.equal(created.preview,false);assert.equal(created.selection,'');
   assert.equal(await page.evaluate(()=>window._view._annotationManager._annotations[0].color),'#c44eff',
    'EPUB preview and saved annotation use the same color throughout a drag');
   console.log('PASS '+flow+': real touch hold/drag creates a CFI highlight with the shared PDF palette, without Android selection');
   const original=await page.evaluate(()=>{const v=window._view._view,a=window._view._annotationManager._annotations[0];v._directHighlight.closePalette();return{id:a.id,position:JSON.stringify(a.position),text:a.text};});
   await hold(p);
   const endHandle=await page.evaluate(()=>{const v=window._view._view;const h=v._annotationShadowRoot.querySelectorAll('.resizer');if(h.length!==2)throw Error('Missing EPUB selection handles');const r=h[1].getBoundingClientRect(),f=v._iframe.getBoundingClientRect();if(parseFloat(getComputedStyle(h[1]).strokeWidth)<44)throw Error('Touch endpoint target is too narrow');return{x:f.left+r.left+r.width/2+18,y:f.top+r.top+r.height/2+14};});
   await touch('touchStart',[endHandle]);assert.equal(await page.evaluate(()=>!!window._view._view._directHighlight.host.palette),false,'EPUB palette hides during resize');for(let i=1;i<=5;i++){await touch('touchMove',[{x:endHandle.x+50*i/5,y:endHandle.y}]);await page.waitForTimeout(25);}
   await page.waitForFunction(()=>!!window._view._view._iframeDocument.querySelector('.boox-selection-magnifier'));
   await touch('touchEnd',[]);await page.waitForTimeout(100);
   assert.equal(await page.evaluate(()=>!!window._view._view._iframeDocument.querySelector('.boox-selection-magnifier')),false);
   assert.equal(await page.evaluate(()=>!!window._view._view._directHighlight.host.palette),true,'EPUB palette returns after resize');
   const resized=await page.evaluate(id=>window._view._annotationManager._annotations.find(a=>a.id===id),original.id);
   assert.ok(resized);assert.notEqual(JSON.stringify(resized.position),original.position,flow+': real EPUB handle drag must change the CFI range');
   assert.notEqual(resized.text,original.text,flow+': the quotation follows the new EPUB range');
   await page.waitForFunction(a=>window.messages.some(m=>m.message?.event==='onSaveAnnotations'
    && m.message.params.annotations.some(saved=>saved.id===a.id && saved.text===a.text)),resized);
   await page.evaluate(()=>window._view.undo());assert.equal(await page.evaluate(id=>JSON.stringify(window._view._annotationManager._annotations.find(a=>a.id===id).position),original.id),original.position);
   const selectedPoint=await page.evaluate(()=>{
    const v=window._view._view,a=window._view._annotationManager._annotations[0];
    const rect=[...v.toDisplayedRange(a.position).getClientRects()].filter(r=>r.left>=0 && r.left<v._iframe.clientWidth && r.bottom>0 && r.top<v._iframe.clientHeight).sort((a,b)=>b.width-a.width)[0];
    const frame=v._iframe.getBoundingClientRect();
    v._directHighlight.closePalette(); window._view.selectAnnotations([]); window.messages=[];
    return {x:frame.left+(rect.left+rect.right)/2,y:frame.top+(rect.top+rect.bottom)/2};
   });
   await hold(selectedPoint);
   assert.equal(await page.evaluate(()=>!!window._view._view._directHighlight.host.palette),true);
   const beforeDismiss=await page.evaluate(()=>JSON.parse(JSON.stringify(window._view._annotationManager._annotations)));
   const blank=await page.evaluate(()=>{
    const v=window._view._view,f=v._iframe.getBoundingClientRect();
    for(let y=Math.floor(f.height*.55);y<f.height*.8;y+=15){
     for(let x=Math.floor(f.width*.3);x<f.width*.7;x+=15){
      const target=v._iframeDocument.elementFromPoint(x,y);
      const hits=v._annotationShadowRoot.elementsFromPoint(x,y);
      if(target&&!target.closest('.boox-highlight-palette')&&!v._getAnnotationsAtPoint(x,y).length
         &&!hits.some(el=>el.closest('.resizer')))return{x:f.left+x,y:f.top+y};
     }
    }
    throw Error('No unselected EPUB point outside palette');
   });
   // A reset must disarm a pending palette-dismissal tap, while draining
   // its eventual pointerup/click. Use deterministic DOM events to model
   // a focus interruption even when the OS still delivers the release.
   const abandoned=await page.evaluate(({blank,id})=>{
    const v=window._view._view,d=v._directHighlight,w=v._iframeWindow,f=v._iframe.getBoundingClientRect();
    const x=blank.x-f.left,y=blank.y-f.top,target=v._iframeDocument.elementFromPoint(x,y);
    const dispatch=(type,pointerId=91,node=target,isPrimary=true)=>{
     const e=new w.PointerEvent(type,{bubbles:true,cancelable:true,composed:true,
      pointerId,pointerType:'touch',isPrimary,button:0,buttons:type==='pointerdown'?1:0,clientX:x,clientY:y});
     node.dispatchEvent(e);return e.defaultPrevented;
    };
    const annotation=v._annotationsByID.get(id);
    const results=[];
    for(const interrupt of ['reset','control']){
     window._view.selectAnnotations([id]);d.host.showPalette([annotation]);
     dispatch('pointerdown');
     if(!d.dismissTap)throw Error('Expected pending dismissal before '+interrupt);
     if(interrupt==='reset')d.reset();
     else {
      const input=v._iframeDocument.createElement('input');v._iframeDocument.body.append(input);
      try{dispatch('pointerdown',92,input,false);}finally{input.remove();}
     }
     const calls=[],select=v._options.onSelectAnnotations,popup=v._options.onSetAnnotationPopup;
     v._options.onSelectAnnotations=(...args)=>{calls.push('select');return select(...args);};
     v._options.onSetAnnotationPopup=(...args)=>{calls.push('popup');return popup(...args);};
     try{
      const prevented=dispatch('pointerup');
      const click=new w.MouseEvent('click',{bubbles:true,cancelable:true,clientX:x,clientY:y});
      target.dispatchEvent(click);
      results.push({interrupt,calls,prevented,clickPrevented:click.defaultPrevented});
     }finally{v._options.onSelectAnnotations=select;v._options.onSetAnnotationPopup=popup;}
    }
    window._view.selectAnnotations([id]);d.host.showPalette([annotation]);
    return results;
   },{blank,id:original.id});
   for(const result of abandoned){
    assert.deepEqual(result.calls,[],flow+': abandoned '+result.interrupt+' must not select or open a popup');
    assert.equal(result.prevented,true,'abandoned pointerup must not reach normal reader handling');
    assert.equal(result.clickPrevented,true,'abandoned compatibility click must be suppressed');
   }
   const dismissStart=await page.evaluate(()=>window.messages.length);
   await tap(blank);
   assert.equal(await page.evaluate(()=>!!window._view._view._directHighlight.host.palette),false);
   assert.deepEqual(await page.evaluate(()=>window._view.getSelectedAnnotationIDs()),[]);
   await page.waitForFunction(()=>!window._view._view._annotationShadowRoot.querySelector('.resizer'));
   await page.waitForFunction(start=>window.messages.slice(start).some(m=>m.message?.event==='onSelectAnnotations'&&m.message.params.ids.length===0),dismissStart);
   assert.deepEqual(await page.evaluate(()=>JSON.parse(JSON.stringify(window._view._annotationManager._annotations))),beforeDismiss);
   await hold(selectedPoint);
   assert.equal(await page.evaluate(()=>!!window._view._view._directHighlight.host.palette),true);
   await tap(selectedPoint);
   await page.waitForFunction(id=>window.messages.some(m=>m.message?.event==='onSetAnnotationPopup'
    &&m.message.params?.annotation?.id===id),original.id);
   await page.evaluate(()=>{const v=window._view._view;v._directHighlight.host.showPalette([window._view._annotationManager._annotations[0]]);});
   console.log('PASS '+flow+': long-press exposes EPUB endpoints; touch resize preserves ID and Undo restores its CFI');
   // #62: one real tap on B must switch the selection and open its popup.
   const second=await page.evaluate(id=>{
    const reader=window._view,v=reader._view,d=v._directHighlight;
    const frame=v._iframe.getBoundingClientRect(),a=v._annotationsByID.get(id);
    const oldRects=[...v.toDisplayedRange(a.position).getClientRects()];
    const overlaps=(r,s)=>r.left<s.right&&r.right>s.left&&r.top<s.bottom&&r.bottom>s.top;
    reader.selectAnnotations([id]);d.host.showPalette([a]);
    const palette=d.host.palette.getBoundingClientRect();
    // Resolve a real visible word away from A, its palette and its handles.
    for(let y=100;y<Math.min(frame.height-90,700);y+=8){
     for(let x=60;x<frame.width-60;x+=8){
      if(v._getAnnotationsAtPoint(x,y).length)continue;
      if(x>=palette.left-12&&x<=palette.right+12&&y>=palette.top-12&&y<=palette.bottom+12)continue;
      if(v._annotationShadowRoot.elementsFromPoint(x,y).some(el=>el.closest('.resizer')))continue;
      const range=d.wordAt({clientX:x,clientY:y});
      if(!range||!range.toString().trim())continue;
      const rects=[...range.getClientRects()];
      if(rects.some(r=>oldRects.some(s=>overlaps(r,s))))continue;
      if(!rects.some(r=>x>r.left&&x<r.right&&y>r.top&&y<r.bottom))continue;
      const annotation=v._finalizeAnnotation(v.getAnnotationFromRange(range,'highlight','#ff6666'));
      if(!annotation)continue;
      const saved=reader.addAnnotation(annotation);
      if(!saved)throw Error('Could not seed second highlight');
      return {id:saved.id,x:frame.left+x,y:frame.top+y};
     }
    }
    throw Error('No visible nonoverlapping second word');
   },original.id);
   await page.waitForFunction(({id,x,y})=>{
    const v=window._view._view,f=v._iframe.getBoundingClientRect();
    return v._directHighlight.annotationAt({clientX:x-f.left,clientY:y-f.top})?.id===id;
   },second);
   const switchBefore=await page.evaluate(({first,second})=>{
    const reader=window._view,v=reader._view,d=v._directHighlight,f=v._iframe.getBoundingClientRect();
    reader.selectAnnotations([first]);d.host.showPalette([v._annotationsByID.get(first)]);
    const x=second.x-f.left,y=second.y-f.top,target=v._iframeDocument.elementFromPoint(x,y);
    if(!target||target.closest('.boox-highlight-palette')
      ||v._annotationShadowRoot.elementsFromPoint(x,y).some(el=>el.closest('.resizer')))
     throw Error('Second highlight is occluded by first palette or handle');
    if(d.annotationAt({clientX:x,clientY:y})?.id!==second.id)
     throw Error('Second highlight hit test did not identify intended annotation');
    return {ids:reader.getSelectedAnnotationIDs(),start:window.messages.length,
     annotations:JSON.parse(JSON.stringify(reader._annotationManager._annotations))};
   },{first:original.id,second});
   assert.deepEqual(switchBefore.ids,[original.id]);
   await tap({x:second.x,y:second.y});
   await page.waitForFunction(({id,start})=>window.messages.slice(start).some(m=>
    m.message?.event==='onSetAnnotationPopup'&&m.message.params?.annotation?.id===id),{id:second.id,start:switchBefore.start});
   await page.waitForFunction(({id,start})=>window.messages.slice(start).some(m=>
    m.message?.event==='onSelectAnnotations'&&JSON.stringify(m.message.params.ids)===JSON.stringify([id])),
    {id:second.id,start:switchBefore.start});
   assert.deepEqual(await page.evaluate(()=>window._view.getSelectedAnnotationIDs()),[second.id]);
   assert.equal(await page.evaluate(()=>!!window._view._view._directHighlight.host.palette),false);
   assert.deepEqual(await page.evaluate(()=>JSON.parse(JSON.stringify(window._view._annotationManager._annotations))),switchBefore.annotations,
    'switching annotations must not edit, recolor, delete or duplicate either highlight');
   // Restore the original one-annotation fixture for the existing delete case.
   await page.evaluate(({first,second})=>{
    const reader=window._view,v=reader._view;
    reader.selectAnnotations([]);reader.deleteAnnotations([second]);
    v._options.onSetAnnotationPopup(null);
    reader.selectAnnotations([first]);v._directHighlight.host.showPalette([v._annotationsByID.get(first)]);
   },{first:original.id,second:second.id});
   assert.deepEqual(await page.evaluate(()=>window._view._annotationManager._annotations.map(a=>a.id)),[original.id]);
   console.log('PASS '+flow+': one tap switches between two existing highlights without changing either');


   const deletePoint=await page.evaluate(()=>{const v=window._view._view,r=v._directHighlight.host.palette.querySelector('[data-type="delete"]').getBoundingClientRect(),f=v._iframe.getBoundingClientRect();return{x:f.left+r.left+r.width/2,y:f.top+r.top+r.height/2};}); await tap(deletePoint);
   await page.waitForFunction(()=>!window._view._annotationManager._annotations.length);
   const note=await page.evaluate(p=>{const v=window._view._view,f=v._iframe.getBoundingClientRect(),range=v._directHighlight.wordAt({clientX:p.x-f.left,clientY:p.y-f.top});const a=v._options.onAddAnnotation(v._finalizeAnnotation(v.getAnnotationFromRange(range,'note','#ffd400')));return {id:a.id,position:JSON.stringify(a.position)};},p);
   const notePoint=await page.evaluate(id=>{const v=window._view._view,s=v._annotationShadowRoot.querySelector(`svg[data-annotation-id="${id}"]`),r=s.getBoundingClientRect(),f=v._iframe.getBoundingClientRect();return{x:f.left+r.left+r.width/2,y:f.top+r.top+r.height/2};},note.id);
   await hold(notePoint,{x:p.x+80,y:p.y+50});
   const movedNote=await page.evaluate(id=>window._view._annotationManager._annotations.find(a=>a.id===id),note.id);
   assert.notEqual(JSON.stringify(movedNote.position),note.position,flow+': hold/drag must re-anchor the existing note');
   await page.evaluate(()=>window._view.undo());assert.equal(await page.evaluate(id=>JSON.stringify(window._view._annotationManager._annotations.find(a=>a.id===id).position),note.id),note.position);
   await page.evaluate(id=>{window._view.selectAnnotations([]);window._view._annotationManager.deleteAnnotations([id]);},note.id);
   console.log('PASS '+flow+': real note hold/drag changes its CFI anchor, preserves ID and Undo restores it');
   // No-hover touch placement must use this press, not the stale hover preview.
   const target=await page.evaluate(()=>{
    const v=window._view._view,d=v._iframeDocument,f=v._iframe.getBoundingClientRect();
    const p=Array.from(d.querySelectorAll('p')).find(p=>{const r=p.getBoundingClientRect();return r.top>100&&r.top<400&&r.left>=0&&r.left<300;});
    const t=p.firstChild,r=d.createRange();r.setStart(t,Math.min(90,t.length-3));r.setEnd(t,Math.min(92,t.length-1));
    const b=r.getClientRects()[0];
    window._view.setTool({type:'note',color:'#ffd400'});
    const stale=d.createRange();stale.setStart(t,0);stale.setEnd(t,1);
    v._previewAnnotation=v.getAnnotationFromRange(stale,'note','#ffd400');
    return{x:f.left+(b.left+b.right)/2,y:f.top+(b.top+b.bottom)/2};
   });
   await tap(target);
   const placed=await page.evaluate(()=>{const v=window._view._view,a=window._view._annotationManager._annotations.find(a=>a.type==='note'),r=v.toDisplayedRange(a.position),b=r.getBoundingClientRect(),f=v._iframe.getBoundingClientRect();return{id:a.id,text:r.toString(),y:f.top+(b.top+b.bottom)/2};});
   assert.ok(Math.abs(placed.y-target.y)<3,JSON.stringify({flow,placed,target}));
   assert.ok(placed.text.length<=2,'a note anchors to the touched character, not the paragraph');
   await page.evaluate(()=>window._view.setAppearance({lineHeight:1.2,wordSpacing:0,letterSpacing:0,pageWidth:0,margins:12,fontFamily:'serif'}));
   assert.equal(await page.evaluate(id=>{const v=window._view._view,a=v._annotations.find(a=>a.id===id);return v.toDisplayedRange(a.position).toString();},placed.id),placed.text);
   await page.evaluate(id=>{window._view.setTool({type:'pointer'});window._view.selectAnnotations([]);window._view._annotationManager.deleteAnnotations([id]);window._view.setAppearance({lineHeight:1.2,wordSpacing:0,letterSpacing:0,pageWidth:0,margins:8,fontFamily:'serif'});},placed.id);
   console.log('PASS '+flow+': real note-tool tap overrides stale preview and keeps its character anchor through reflow');
   const before=await page.evaluate(()=>window._view._view.flow.startCFI.toString());
   const frame=await page.evaluate(()=>{const v=window._view._view,r=v._iframe.getBoundingClientRect();return{x:r.left+r.width-20,y:r.top+20,width:r.width};});
   await tap({x:frame.x,y:frame.y});await page.waitForFunction(()=>window._view._annotationManager._annotations.some(a=>a.type==='note'));
   const bookmark=await page.evaluate(()=>{const v=window._view._view,a=window._view._annotationManager._annotations[0],s=v._annotationShadowRoot.querySelector(`svg[data-annotation-id="${a.id}"]`);const r=s.getBoundingClientRect();return{color:a.color,opacity:s.getAttribute('opacity'),flag:s.querySelector('path')?.getAttribute('d'),x:r.left,width:v._iframeWindow.innerWidth};});
   assert.equal(bookmark.color,'#ffd400');assert.equal(bookmark.opacity,'100%');assert.equal(bookmark.flag,'M0 0h24v16l-12-4.4L0 16z');assert.ok(bookmark.x>=bookmark.width*.75,JSON.stringify(bookmark));
   await tap({x:frame.x,y:frame.y});await page.waitForFunction(()=>!window._view._annotationManager._annotations.length);
   console.log('PASS '+flow+': upper-right opaque yellow bookmark flag and repeated tap removal');
   for(const margins of [0,8,20]){
    await page.evaluate(m=>window._view.setAppearance({lineHeight:1.2,wordSpacing:0,letterSpacing:0,pageWidth:0,margins:m,fontFamily:'serif'}),margins);await page.waitForTimeout(150);
    const actual=await page.evaluate(()=>{const v=window._view._view,d=v._iframeDocument,p=d.querySelector('p'),r=p.getBoundingClientRect();return{width:r.width,margin:parseFloat(d.documentElement.style.getPropertyValue('--reader-side-margin')),position:v.flow.startCFI.toString()};});
    assert.equal(actual.margin,margins);assert.ok(Math.abs(actual.width-393*(1-2*margins/100))<3,JSON.stringify(actual));
   }
   const stable=await page.evaluate(()=>{const v=window._view._view;return{cfi:v.flow.startCFI.toString(),offset:v.flow.startCFIOffset,height:v._iframe.offsetHeight};});
   for(let i=0;i<3;i++){await tap({x:195,y:800});await page.evaluate(()=>{window.dispatchEvent(new Event('focus'));const v=window._view._view;v._iframeWindow.dispatchEvent(new Event('focus'));});await page.waitForTimeout(40);}
   const after=await page.evaluate(()=>{const v=window._view._view;return{cfi:v.flow.startCFI.toString(),offset:v.flow.startCFIOffset,height:v._iframe.offsetHeight,transform:v._iframe.style.transform,filter:getComputedStyle(v._iframe).filter};});
   assert.equal(after.cfi,stable.cfi);assert.equal(after.offset,stable.offset);assert.equal(after.height,stable.height);assert.equal(after.transform,'');assert.ok(after.filter==='none'||after.filter==='blur(0px)',JSON.stringify(after));
   console.log('PASS '+flow+': actual margin control and center/focus-return keep the CFI, offset and sharp layout');
   await open(flow);
   await page.evaluate(()=>{const v=window._view._view;v._options.deviceProfile={penOnly:false};v.setPenExclusive(false);v.setAppearance({lineHeight:1.8});});
   await page.waitForTimeout(120);
   for(const tool of ['pointer','highlight','underline']) {
    await page.evaluate(tool=>{const v=window._view._view;v._directHighlight.reset();v._options.onSelectAnnotations([]);v.setTool({type:tool,color:'#ffd400'});},tool);
    const target=await page.evaluate(()=>{
     const v=window._view._view,d=v._iframeDocument,offset=v._iframe.getBoundingClientRect();
     const nodes=d.createTreeWalker(d.body,NodeFilter.SHOW_TEXT);let n;
     while((n=nodes.nextNode())){if(!n.textContent.trim())continue;for(let i=0;i<n.length;i++){
      const r=d.createRange();r.setStart(n,i);r.setEnd(n,i+1);const b=r.getBoundingClientRect();
      if(/[a-z]/i.test(n.textContent[i])&&b.width>0&&b.top>260&&b.bottom<600&&b.left>60&&b.right<300){
       return {x:offset.left+b.left+b.width/2,y:offset.top+(b.top+b.bottom)/2,gap:offset.top+b.bottom+8,top:b.top};
      }
     }}throw Error('No lower EPUB text target');
    });
    await touch('touchStart',[target]);if(tool==='pointer')await page.waitForTimeout(560);
    for(const y of [target.y,target.gap,target.gap+3,target.y]){
     await touch('touchMove',[{x:target.x+40,y}]);await page.waitForTimeout(35);
     const geometry=await page.evaluate(()=>{const v=window._view._view,range=v._directHighlight.range||v.toDisplayedRange(v._previewAnnotation?.position);
      return range?{top:range.getBoundingClientRect().top,scroll:v._iframeWindow.scrollY}:null;});
     if(geometry)assert.ok(geometry.top>target.top-70,tool+': line gap must not jump to chapter start '+JSON.stringify(geometry));
    }
    await touch('touchEnd',[]);await page.waitForTimeout(80);
   }
   console.log('PASS '+flow+': drag and explicit highlight/underline tools retain a local anchor through white line gaps');

  }
  assert.deepEqual(errors,[]);
 }finally{await browser?.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});
