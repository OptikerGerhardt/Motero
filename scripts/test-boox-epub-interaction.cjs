const {chromium}=require('playwright');
const fs=require('fs'),http=require('http'),path=require('path'),assert=require('assert/strict');
const root=path.resolve(__dirname,'../build/android');
(async()=>{

 // Stored ZIP EPUB, generated from readable synthetic sources so the CFIs
 // refer to an unmodified publication, including the inline emphasis nodes.
 const fixtureFiles=[
  ['mimetype','application/epub+zip'],
  ['META-INF/container.xml','<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'],
  ['book.opf','<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">motero-punctuation-test</dc:identifier><dc:title>Punctuation fixture</dc:title><dc:language>en</dc:language><meta property="dcterms:modified">2026-01-01T00:00:00Z</meta></metadata><manifest><item id="chapter" href="chapter.xhtml" media-type="application/xhtml+xml"/><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/></manifest><spine><itemref idref="chapter"/></spine></package>'],
  ['nav.xhtml','<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Contents</title></head><body><nav epub:type="toc"><ol><li><a href="chapter.xhtml">Chapter</a></li></ol></nav></body></html>'],
  ['chapter.xhtml','<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Chapter</title><style>#punctuation{font-size:30px;letter-spacing:1px;white-space:nowrap} #punctuation em{font-style:normal}</style></head><body><p id="punctuation">(Au<em>tono</em>mie<em>,&quot;</em>Danach</p><p>Further text for reading.</p></body></html>']
 ];
 const crc32=bytes=>{let c=0xffffffff;for(const b of bytes){c^=b;for(let j=0;j<8;j++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;};
 const entries=[],directory=[];let offset=0;
 for(const [filename,contents] of fixtureFiles){
  const name=Buffer.from(filename),data=Buffer.from(contents),crc=crc32(data);
  const local=Buffer.alloc(30);local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(20,4);local.writeUInt32LE(crc,14);local.writeUInt32LE(data.length,18);local.writeUInt32LE(data.length,22);local.writeUInt16LE(name.length,26);
  const central=Buffer.alloc(46);central.writeUInt32LE(0x02014b50,0);central.writeUInt16LE(20,4);central.writeUInt16LE(20,6);central.writeUInt32LE(crc,16);central.writeUInt32LE(data.length,20);central.writeUInt32LE(data.length,24);central.writeUInt16LE(name.length,28);central.writeUInt32LE(offset,42);
  entries.push(local,name,data);directory.push(central,name);offset+=local.length+name.length+data.length;
 }
 const centralDirectory=Buffer.concat(directory),end=Buffer.alloc(22);
 end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(fixtureFiles.length,8);end.writeUInt16LE(fixtureFiles.length,10);end.writeUInt32LE(centralDirectory.length,12);end.writeUInt32LE(offset,16);
 const punctuationEpub=Buffer.concat([...entries,centralDirectory,end]);
 const server=http.createServer((req,res)=>{
  const u=new URL(req.url,'http://localhost').pathname;
  if(u==='/punctuation.epub'){res.setHeader('Content-Type','application/epub+zip');return res.end(punctuationEpub);}
  // Exercise the exact production word-range helper in a real browser DOM.
  // A separate page avoids mutating the EPUB fixture or its CFI structure.
  if(u==='/word-range-fixture.html'){
   res.setHeader('Content-Type','text/html; charset=utf-8');
   return res.end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>p{font:20px serif;white-space:nowrap;margin:20px 8px}</style><p id="inline">Au<em>tono</em>mie<em>,”</em>Danach</p><p>Alpha<em>…</em>Beta</p><p>Alpha<em>—</em>Beta</p><p>Alpha<em>?!</em>Beta</p><p>Alpha<em>。</em>Beta</p>');
  }
  const file=u==='/test-mobile-word-range.mjs'?path.resolve(__dirname,'../src/dom/common/mobile-word-range.mjs')
   :u==='/navigation.epub'?process.env.BOOX_NAVIGATION_EPUB:path.join(root,u);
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
  async function open(flow, book='/navigation.epub', annotations=[]){
   await page.goto(origin+'/view.html');await page.evaluate(()=>{window.messages=[];const c=new MessageChannel();c.port1.onmessage=e=>window.messages.push(JSON.parse(e.data));window.postMessage('initPort','*',[c.port2]);});
   await page.waitForFunction(()=>window.messages.some(x=>x.message?.event==='onInitialized'));
   await page.evaluate(o=>window.createView(btoa(JSON.stringify(o))),{type:'epub',url:origin+book,annotations,directHighlight:true,quickTags:[{name:'Review',color:'#a28ae5'}],viewState:{flowMode:flow,spreadMode:0,appearance:{lineHeight:1.2,wordSpacing:0,letterSpacing:0,pageWidth:0,margins:8,fontFamily:'serif'}}});
   await page.waitForFunction(()=>window._view?._view?.initialized&&window._view._view.flow?.startRange);
  }
  const point=()=>page.evaluate(()=>{
   const v=window._view._view,d=v._iframeDocument,f=v._iframe.getBoundingClientRect();
   const p=Array.from(d.querySelectorAll('p')).find(p=>{const r=p.getBoundingClientRect();return r.top>100&&r.top<400&&r.left>=0&&r.left<300;});
   const range=d.createRange();range.setStart(p.firstChild,0);range.setEnd(p.firstChild,7);const r=range.getBoundingClientRect();
   return{x:f.left+r.left+15,y:f.top+(r.top+r.bottom)/2};
  });

  // Actual Chromium Range, TreeWalker, rendered glyphs and caret hit-testing;
  // unlike the Node test double these preserve real DOM boundary semantics.
  await page.goto(origin+'/word-range-fixture.html');
  const wordCases=await page.evaluate(async()=>{
   const {wordRange}=await import('/test-mobile-word-range.mjs');
   const options={interiorOnly:true,trailingPunctuation:false};
   function check(condition,message){if(!condition)throw Error(message);}
   function caret(node,offset){const r=document.createRange();r.setStart(node,offset);r.collapse(true);return r;}
   function nodes(p){const w=document.createTreeWalker(p,NodeFilter.SHOW_TEXT),out=[];while(w.nextNode())out.push(w.currentNode);return out;}
   function offsetIn(p,r){const prefix=document.createRange();prefix.selectNodeContents(p);prefix.setEnd(r.startContainer,r.startOffset);return prefix.toString().length;}
   const p=document.querySelector('#inline'),n=nodes(p);
   for(const [i,j] of [[0,1],[0,2],[1,0],[1,2],[2,0],[2,1]]){
    const r=wordRange(caret(n[i],j),options);
    check(r?.toString()==='Autonomie','word split by inline emphasis '+i+':'+j);
    check([...r.getClientRects()].some(b=>b.width>0&&b.height>0),'rendered word has geometry');
   }
   for(const [i,j] of [[2,3],[3,0],[3,1],[3,2],[4,0]]){
    const c=caret(n[i],j);
    check(wordRange(c,options)===null,'punctuation seam must remain unsnapped '+i+':'+j);
    const r=document.createRange();r.setStart(n[0],0);r.setEnd(c.startContainer,c.startOffset);
    check(r.toString()===p.textContent.slice(0,offsetIn(p,c)),'real DOM range preserves the precise end');
   }
   check(wordRange(caret(n[1],2))?.toString()==='Autonomie,”','initial word selection includes trailing punctuation');
   check(wordRange(caret(n[4],2),options)?.toString()==='Danach','neighboring word remains selectable');
   let glyphs=0;
   for(const paragraph of document.querySelectorAll('p')){
    const chunks=nodes(paragraph),punct=paragraph.querySelector('em:last-of-type').firstChild;
    const start=offsetIn(paragraph,caret(punct,0)),end=start+punct.length;
    for(let i=0;i<punct.length;i++){
     const r=document.createRange();r.setStart(punct,i);r.setEnd(punct,i+1);
     const b=r.getBoundingClientRect();
     check(b.width>0&&b.height>0,'visible punctuation glyph '+punct.data[i]);
     for(const fraction of [.25,.75]){
      const hit=document.caretRangeFromPoint(b.left+b.width*fraction,(b.top+b.bottom)/2);
      check(hit&&paragraph.contains(hit.startContainer),'caret hits the rendered paragraph');
      const offset=offsetIn(paragraph,hit);
      check(offset>=start&&offset<=end,'hit remains at punctuation boundary: '+paragraph.textContent+' @ '+offset);
      check(wordRange(hit,options)===null,'rendered punctuation hit must not absorb adjacent word: '+paragraph.textContent+' @ '+offset);
      glyphs++;
     }
    }
    // Both representations of a text-node seam give the same unsnapped caret.
    const index=chunks.indexOf(punct);
    for(const c of [caret(chunks[index-1],chunks[index-1].length),caret(punct,0),
      caret(punct,punct.length),caret(chunks[index+1],0)]){
     check(wordRange(c,options)===null,'adjacent text-node boundary must remain exact');
    }
   }
   // Supplementary letters are one Unicode code point but two DOM units.
   // Check both text-node seam representations and real rendered caret hits.
   const astral=document.createElement('p');
   astral.style.cssText='font-size:32px;line-height:1.5';
   astral.innerHTML='𐐀<em>𐐁</em>,<em>𐐂</em>𐐃';
   document.body.append(astral);
   const an=nodes(astral);
   for(const c of [caret(an[0],2),caret(an[1],0)]) {
    const r=wordRange(c,options);
    check(r?.toString()==='𐐀𐐁','supplementary first word seam');
    check(r.getClientRects().length>0,'supplementary word geometry');
   }
   for(const c of [caret(an[3],2),caret(an[4],0)])
    check(wordRange(c,options)?.toString()==='𐐂𐐃','supplementary second word seam');
   for(const c of [caret(an[1],2),caret(an[2],0),caret(an[2],1),caret(an[3],0)])
    check(wordRange(c,options)===null,'supplementary comma boundary');
   check(wordRange(caret(an[0],0))?.toString()==='𐐀𐐁,','supplementary initial selection');
   let interiorHits=0;
   for(const node of [an[0],an[1],an[3],an[4]]) {
    const range=document.createRange();range.setStart(node,0);range.setEnd(node,node.length);
    const rect=range.getBoundingClientRect();
    check(rect.width>0&&rect.height>0,'supplementary glyph geometry');
    for(const fraction of [.2,.8]) {
     const hit=document.caretRangeFromPoint(rect.left+rect.width*fraction,(rect.top+rect.bottom)/2);
     check(hit&&astral.contains(hit.startContainer),'supplementary actual glyph hit');
     const offset=offsetIn(astral,hit);
     check([0,2,4,5,7,9].includes(offset),'valid UTF-16 glyph boundary '+offset);
     if(offset===2||offset===7) {
      check(wordRange(hit,options)?.toString()===(offset===2?'𐐀𐐁':'𐐂𐐃'),'supplementary actual word interior hit');
      interiorHits++;
     } else check(wordRange(hit,options)===null,'supplementary actual word edge hit');
    }
   }
   check(interiorHits>=2,'supplementary interior caret hits');
   astral.remove();
   return {paragraphs:document.querySelectorAll('p').length,glyphs};
  });
  assert.deepEqual(wordCases,{paragraphs:5,glyphs:14});
  console.log('PASS Chromium DOM punctuation carets and inline word ranges');
  // Exercise bundled selection handles and saved CFIs, not wordRange directly.
  for(const flow of ['paginated','scrolled']){
   await open(flow,'/punctuation.epub');
   const seed=await page.evaluate(()=>{
    const reader=window._view,v=reader._view,d=v._iframeDocument,p=d.querySelector('#punctuation');
    if(!p||p.textContent!=='(Autonomie,"Danach')throw Error('Unexpected EPUB fixture');
    const walker=d.createTreeWalker(p,4),nodes=[];while(walker.nextNode())nodes.push(walker.currentNode);
    const range=d.createRange();range.setStart(nodes[0],1);range.setEnd(nodes[2],3);
    if(range.toString()!=='Autonomie')throw Error('Incorrect initial range');
    const a=v._options.onAddAnnotation(v._finalizeAnnotation(v.getAnnotationFromRange(range,'highlight','#5fb236')));
    reader.selectAnnotations([a.id]);
    return {id:a.id,color:a.color,position:JSON.stringify(a.position)};
   });
   async function resize(side,expected,startOffset,endOffset){
    await page.waitForFunction(()=>window._view._view._annotationShadowRoot.querySelectorAll('.resizer').length===2);
    const points=await page.evaluate(({side,startOffset,endOffset})=>{
     const v=window._view._view,d=v._iframeDocument,f=v._iframe.getBoundingClientRect(),p=d.querySelector('#punctuation');
     const h=v._annotationShadowRoot.querySelectorAll('.resizer')[side==='start'?0:1],r=h.getBoundingClientRect();
     const wanted=side==='start'?startOffset:endOffset;
     const walker=d.createTreeWalker(p,4),nodes=[];while(walker.nextNode())nodes.push(walker.currentNode);
     let target=null,base=0;
     const probes=[];
     d.body.classList.add('reading-caret-position');
     // Find a real caret hit at the exact requested flattened DOM offset.
     // Probe glyph interiors rather than assuming font metrics or rounding.
     for(const node of nodes){
      for(let i=0;i<node.length;i++){
       if(Math.abs(base+i-wanted)>1)continue;
       const q=d.createRange();q.setStart(node,i);q.setEnd(node,i+1);
       const b=q.getBoundingClientRect();
       for(const k of [.05,.15,.3,.5,.7,.85,.95]){
        const x=b.left+b.width*k,y=b.top+b.height*.25,hit=d.caretPositionFromPoint(x,y);
        probes.push([base+i, x, y, hit?.offsetNode.nodeName,hit?.offsetNode.textContent?.slice(0,22),hit?.offset]);
        if(!hit||!p.contains(hit.offsetNode))continue;
        const prefix=d.createRange();prefix.selectNodeContents(p);prefix.setEnd(hit.offsetNode,hit.offset);
        if(prefix.toString().length===wanted)target={x:f.left+x,y:f.top+y};
       }
      }
      base+=node.length;
     }
     d.body.classList.remove('reading-caret-position');
     if(!target)throw Error('No rendered caret for offset '+wanted+' '+JSON.stringify(probes));
     return {from:{x:f.left+r.left+r.width/2,y:f.top+r.top+r.height/2},target,start:window.messages.length};
    },{side,startOffset,endOffset});
    await touch('touchStart',[points.from]);
    await touch('touchMove',[{x:points.target.x+16,y:points.target.y+8}]);
    // Repeat the final target to accommodate asynchronous pointer capture.
    for(let i=0;i<3;i++){await touch('touchMove',[points.target]);await page.waitForTimeout(40);}
    await page.waitForFunction(()=>!!window._view._view._iframeDocument.querySelector('.boox-selection-magnifier'));
    await touch('touchEnd',[]);
    await page.waitForFunction(({id,expected,start})=>window.messages.slice(start).some(m=>
     m.message?.event==='onSaveAnnotations'&&m.message.params.annotations.some(a=>a.id===id&&a.text===expected)),{id:seed.id,expected,start:points.start});
    const a=await page.evaluate(id=>{
     const reader=window._view,v=reader._view,a=reader._annotationManager._annotations.find(a=>a.id===id);
     return {annotation:JSON.parse(JSON.stringify(a)),text:v.toDisplayedRange(a.position).toString(),count:reader._annotationManager._annotations.length};
    },seed.id);
    assert.equal(a.count,1);assert.equal(a.annotation.id,seed.id);assert.equal(a.annotation.color,seed.color);
    assert.equal(a.annotation.text,expected);assert.equal(a.text,expected);
    await page.evaluate(id=>window._view.selectAnnotations([id]),seed.id);
    return a.annotation;
   }
   await resize('end','Autonomie,',1,11);
   await resize('end','Autonomie,"',1,12);
   await resize('end','Autonomie,',1,11);
   const saved=await resize('start','(Autonomie,',0,11);
   assert.notEqual(JSON.stringify(saved.position),seed.position);
   await open(flow,'/punctuation.epub',[saved]);
   const restored=await page.evaluate(id=>{const reader=window._view,v=reader._view,a=reader._annotationManager._annotations.find(a=>a.id===id);
    return {position:a.position,text:v.toDisplayedRange(a.position).toString(),color:a.color};},seed.id);
   assert.deepEqual(restored,{position:saved.position,text:'(Autonomie,',color:seed.color});
   console.log('PASS '+flow+': real EPUB endpoint punctuation inclusion, shortening and CFI reopen');
  }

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
   const quickTag = page.frameLocator('#view iframe').getByRole('button',{name:'Review',exact:true});
   await quickTag.tap();
   assert.equal(await quickTag.getAttribute('aria-pressed'),'true');
   await page.waitForFunction(()=>window.messages.some(m=>m.message?.event==='onSaveAnnotations'
     && m.message.params.annotations.some(a=>a.tags?.some(tag=>tag.name==='Review'))));
   await quickTag.tap();
   assert.equal(await quickTag.getAttribute('aria-pressed'),'false');
   await page.waitForFunction(()=>!window._view._view._annotations[0].tags.some(tag=>tag.name==='Review'));
   await page.evaluate(() => {
    const reader=window._view, annotation=reader._view._annotations[0];
    reader.setAnnotations([{...annotation,tags:[{name:'Review',color:'#a28ae5'}]}]);
   });
   assert.equal(await quickTag.getAttribute('aria-pressed'),'true','an incoming annotation updates the open toolbar');
   await quickTag.tap();
   assert.equal(await quickTag.getAttribute('aria-pressed'),'false');
   assert.equal(await quickTag.isVisible(),true,'the toolbar stays open after changing the tag');
   await page.waitForFunction(()=>!window._view._view._annotations[0].tags.some(tag=>tag.name==='Review'));
   const original=await page.evaluate(()=>{const v=window._view._view,a=window._view._annotationManager._annotations[0];v._directHighlight.closePalette();return{id:a.id,position:JSON.stringify(a.position),text:a.text};});
   await hold(p);
   const endHandle=await page.evaluate(()=>{const v=window._view._view;const h=v._annotationShadowRoot.querySelectorAll('.resizer');if(h.length!==2)throw Error('Missing EPUB selection handles');const r=h[1].getBoundingClientRect(),f=v._iframe.getBoundingClientRect();if(parseFloat(getComputedStyle(h[1]).strokeWidth)<44)throw Error('Touch endpoint target is too narrow');return{x:f.left+r.left+r.width/2+18,y:f.top+r.top+r.height/2+14};});
   const neighboring = await page.evaluate(() => {
    const reader = window._view, view = reader._view;
    const existing = reader._annotationManager._annotations[0];
    const proto = view._iframeWindow.CanvasRenderingContext2D.prototype;
    const fill = proto.fill;
    window.loupeColors = [];
    proto.fill = function(...args) {
     if (this.canvas.classList.contains('boox-selection-magnifier')) window.loupeColors.push(this.fillStyle);
     return fill.apply(this,args);
    };
    window.restoreLoupeFill = () => { proto.fill = fill; };
    const {id, ...draft} = existing;
    return reader._annotationManager.addAnnotation({...draft, color:'#a28ae5'}).id;
   });
   await touch('touchStart',[endHandle]);assert.equal(await page.evaluate(()=>!!window._view._view._directHighlight.host.palette),false,'EPUB palette hides during resize');for(let i=1;i<=5;i++){await touch('touchMove',[{x:endHandle.x+50*i/5,y:endHandle.y}]);await page.waitForTimeout(25);}
   await page.waitForFunction(()=>!!window._view._view._iframeDocument.querySelector('.boox-selection-magnifier'));
   await touch('touchEnd',[]);await page.waitForTimeout(100);
   assert.equal(await page.evaluate(()=>!!window._view._view._iframeDocument.querySelector('.boox-selection-magnifier')),false);
   assert.equal(await page.evaluate(()=>!!window._view._view._directHighlight.host.palette),true,'EPUB palette returns after resize');
   assert.ok(await page.evaluate(()=>window.loupeColors.includes('#a28ae5')), 'the EPUB lens paints the neighboring saved highlight');
   await page.evaluate(()=>window.restoreLoupeFill());
   const resized=await page.evaluate(id=>window._view._annotationManager._annotations.find(a=>a.id===id),original.id);
   assert.ok(resized);assert.notEqual(JSON.stringify(resized.position),original.position,flow+': real EPUB handle drag must change the CFI range');
   assert.notEqual(resized.text,original.text,flow+': the quotation follows the new EPUB range');
   await page.waitForFunction(a=>window.messages.some(m=>m.message?.event==='onSaveAnnotations'
    && m.message.params.annotations.some(saved=>saved.id===a.id && saved.text===a.text)),resized);
   await page.evaluate(()=>window._view.undo());assert.equal(await page.evaluate(id=>JSON.stringify(window._view._annotationManager._annotations.find(a=>a.id===id).position),original.id),original.position);
   await page.evaluate(id=>window._view.deleteAnnotations([id]),neighboring);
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
   await page.evaluate(id=>{
    const reader=window._view, view=reader._view;
    window.setAnnotationToolbarOpen(true);
    reader.selectAnnotations([id]);
    view._directHighlight.host.showPalette([view._annotationsByID.get(id)]);
   },original.id);
   for(const type of ['mousePressed','mouseReleased']){
    await cdp.send('Input.dispatchMouseEvent',{type,...blank,button:'left',pointerType:'pen',clickCount:1,
     buttons:type==='mousePressed'?1:0,force:type==='mousePressed'?.5:0});
   }
   await page.waitForFunction(()=>!window._view._view._directHighlight.host.palette
    && !window._view.getSelectedAnnotationIDs().length);
   assert.deepEqual(await page.evaluate(()=>JSON.parse(JSON.stringify(window._view._annotationManager._annotations))),beforeDismiss);
   await page.evaluate(id=>window._view.selectAnnotations([id]), original.id);
   await page.waitForFunction(()=>!!window._view._view._annotationShadowRoot.querySelector('.resizer'));
   assert.equal(await page.evaluate(()=>!!window._view._view._directHighlight.host.palette),false);
   for(const type of ['mousePressed','mouseReleased']){
    await cdp.send('Input.dispatchMouseEvent',{type,...blank,button:'left',pointerType:'pen',clickCount:1,
     buttons:type==='mousePressed'?1:0,force:type==='mousePressed'?.5:0});
   }
   await page.waitForFunction(()=>!window._view.getSelectedAnnotationIDs().length
    && !window._view._view._annotationShadowRoot.querySelector('.resizer'));
   assert.deepEqual(await page.evaluate(()=>JSON.parse(JSON.stringify(window._view._annotationManager._annotations))),beforeDismiss);
   await page.evaluate(()=>window.setAnnotationToolbarOpen(false));
   await hold(selectedPoint);
   assert.equal(await page.evaluate(()=>!!window._view._view._directHighlight.host.palette),true);
   await tap(selectedPoint);
   await page.waitForFunction(id=>window.messages.some(m=>m.message?.event==='onSetAnnotationPopup'
    &&m.message.params?.annotation?.id===id),original.id);
   await page.evaluate(()=>{const v=window._view._view;v._directHighlight.host.showPalette([window._view._annotationManager._annotations[0]]);});
   console.log('PASS '+flow+': long-press exposes EPUB endpoints; touch resize preserves ID and Undo restores its CFI');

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
   const bookmarkPoint = await page.evaluate(() => {
    const v = window._view._view;
    const r = v._annotationShadowRoot.querySelector('svg[data-bookmark-flag]').getBoundingClientRect();
    const iframe = v._iframe.getBoundingClientRect();
    return {x:iframe.left+r.left+r.width/2,y:iframe.top+r.top+6,height:r.height};
   });
   assert.equal(bookmarkPoint.height, 38);
   const ribbon = page.frameLocator('#view iframe').locator('.motero-bookmark-ribbon');
   await hold(bookmarkPoint);
   const topPadding = await ribbon.locator('.motero-bookmark-ribbon-colors').evaluate(colors =>
    colors.firstElementChild.getBoundingClientRect().top - colors.getBoundingClientRect().top);
   assert.equal(topPadding, 4);
   await ribbon.locator('button[data-color="#2ea8e5"]').tap();
   await page.waitForFunction(() => window._view._view._annotations[0]?.color === '#2ea8e5');
   await ribbon.waitFor({state:'detached'});
   await hold(bookmarkPoint);
   const yellow = ribbon.locator('button[data-color="#ffd400"]');
   await yellow.tap();
   await page.waitForFunction(() => window._view._view._annotations[0]?.color === '#ffd400');
   await ribbon.waitFor({state:'detached'});
   await tap({x:frame.x,y:frame.y});await page.waitForFunction(()=>!window._view._annotationManager._annotations.length);
   console.log('PASS '+flow+': upper-right translucent yellow bookmark flag and repeated tap removal');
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
