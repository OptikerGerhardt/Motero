// Regression for #89: run against the built Android Reader, with the same
// synthetic multi-section fixture used by test-boox-epub-layout.cjs.
const { chromium } = require('playwright');
const fs = require('fs'), http = require('http'), path = require('path');
const assert = require('assert/strict');
const root = path.resolve(__dirname, '../build/android');

(async () => {
    const server = http.createServer((req, res) => {
        const url = new URL(req.url, 'http://localhost').pathname;
        const file = url === '/navigation.epub' ? process.env.BOOX_NAVIGATION_EPUB : path.join(root, url);
        if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
            res.writeHead(404); return res.end();
        }
        res.setHeader('Content-Type', ({
            '.html':'text/html', '.js':'text/javascript', '.css':'text/css',
            '.epub':'application/epub+zip', '.wasm':'application/wasm',
        })[path.extname(file)] || 'application/octet-stream');
        fs.createReadStream(file).pipe(res);
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    let browser;
    try {
        browser = await chromium.launch({ executablePath:process.env.BOOX_TEST_BROWSER,
            headless:true, args:['--no-sandbox','--disable-dev-shm-usage'] });
        const page = await browser.newPage({ viewport:{width:393,height:900}, isMobile:true, hasTouch:true });
        page.setDefaultTimeout(15000);
        const errors = [];
        page.on('pageerror', error => errors.push(error.stack));
        const origin = 'http://127.0.0.1:' + server.address().port;
        async function open(flow) {
            await page.goto(origin+'/view.html');
            await page.evaluate(() => {
                window.messages = [];
                const channel = new MessageChannel();
                channel.port1.onmessage = event => window.messages.push(JSON.parse(event.data));
                window.postMessage('initPort','*',[channel.port2]);
            });
            await page.waitForFunction(() => window.messages.some(m => m.message?.event === 'onInitialized'));
            await page.evaluate(options => window.createView(btoa(JSON.stringify(options))), {
                type:'epub', url:origin+'/navigation.epub', annotations:[], directHighlight:true,
                viewportInset:64, viewState:{flowMode:flow,spreadMode:0,
                    appearance:{lineHeight:1.2,wordSpacing:0,letterSpacing:0,pageWidth:0,margins:8,fontFamily:'serif'}},
            });
            await page.waitForFunction(() => window._view?._view?.initialized && window._view._view.flow?.startRange);
        }

        // Test actual visible glyphs rather than a CFI string or a bridge
        // acknowledgment alone. In paginated mode the other section is detached.
        const visible = id => {
            const v=window._view._view;
            const target=v.renderers.flatMap(r=>Array.from(r.container.querySelectorAll('[id]')))
                .find(e=>e.id===id);
            if (!target?.isConnected) return false;
            const rect=target.getBoundingClientRect();
            return rect.width>0 && rect.height>0 && rect.right>0 && rect.left<v._iframeWindow.innerWidth
                && rect.bottom>64 && rect.top<v._iframeWindow.innerHeight-16;
        };
        for (const flow of ['paginated','scrolled']) {
            for (const cross of [false,true]) {
                await open(flow);
                const fixture = await page.evaluate(cross => {
                    const v=window._view._view,d=v._iframeDocument;
                    const first=v.renderers[0], dest=v.renderers[cross?1:0];
                    if (!dest) throw Error('Fixture needs two sections');
                    const p=[...first.container.querySelectorAll('p')].find(p=>{
                        const r=p.getBoundingClientRect();return r.top>90 && r.top<350 && r.left>=0 && r.left<300;
                    });
                    const target=dest.container.querySelectorAll('p')[cross?0:8];
                    if (!p || !target || p===target) throw Error('Fixture needs separated text anchors');
                    target.id='motero-history-destination';
                    const link=d.createElement('a');
                    link.id='motero-history-source';link.textContent='Reference';
                    link.setAttribute('href',(cross?dest.section.href:'')+'#'+target.id);
                    link.setAttributeNS('http://www.idpf.org/2007/ops','epub:type','noteref');
                    p.prepend(link);
                    const href=v._getInternalLinkHref(link);
                    if (v._getHrefTarget(href,true)!==target) throw Error('Broken test href: '+href);
                    const range=d.createRange();range.setStart(link.firstChild,0);range.setEnd(link.firstChild,1);
                    const source=v.getCFI(range).toString();
                    window.historyPreviewCount=0;
                    const original=v._options.onSetOverlayPopup;
                    v._options.onSetOverlayPopup=popup=>{
                        if(popup)window.historyPreviewCount++;
                        original(popup);
                    };
                    const f=v._iframe.getBoundingClientRect(),r=link.getBoundingClientRect();
                    const x=r.left+r.width/2,y=r.top+r.height/2;
                    if(!link.contains(d.elementFromPoint(x,y)))throw Error('Link is not a real hit target');
                    return {source,href,x:f.left+x,y:f.top+y};
                }, cross);
                assert.equal(await page.evaluate(visible,'motero-history-source'),true);
                assert.equal(await page.evaluate(visible,'motero-history-destination'),false);

                // A hover preview (the Android host currently uses a no-op
                // overlay callback) must not create a navigation-history entry.
                if (!cross) {
                    const before=await page.evaluate(()=>({
                        cfi:window._view._view.flow.startCFI.toString(),
                        back:window._view._view._history.canNavigateBack,
                    }));
                    await page.mouse.move(fixture.x,fixture.y);
                    await page.waitForFunction(()=>window.historyPreviewCount>0);
                    assert.deepEqual(await page.evaluate(()=>({
                        cfi:window._view._view.flow.startCFI.toString(),
                        back:window._view._view._history.canNavigateBack,
                    })),before);
                    await page.mouse.move(1,1);
                }

                const start=await page.evaluate(()=>window.messages.length);
                await page.touchscreen.tap(fixture.x,fixture.y);
                await page.waitForFunction(visible,'motero-history-destination');
                await page.waitForFunction(start=>window.messages.slice(start).some(m=>
                    m.message?.event==='onChangeViewStats' && m.message.params.stats.canNavigateBack),start);
                assert.equal(await page.evaluate(()=>window._view._view._history._backStack.at(-1)?.pageNumber),fixture.source,
                    'Return must use the exact clicked source, not a delayed viewport anchor');
                assert.equal(await page.evaluate(visible,'motero-history-source'),false);

                const backStart=await page.evaluate(()=>window.messages.length);
                await page.evaluate(()=>window.navigateBack());
                await page.waitForFunction(visible,'motero-history-source');
                await page.waitForFunction(start=>window.messages.slice(start).some(m=>
                    m.message?.event==='onChangeViewStats' && m.message.params.stats.canNavigateForward),backStart);
                assert.equal(await page.evaluate(visible,'motero-history-destination'),false);
                await page.evaluate(()=>window.navigateForward());
                await page.waitForFunction(visible,'motero-history-destination');
                assert.equal(await page.evaluate(visible,'motero-history-source'),false);
                console.log('PASS '+flow+' '+(cross?'cross-section':'same-section')+' link, bridge back and forward');
            }
        }
        assert.deepEqual(errors,[]);
    } finally {
        await browser?.close();
        await new Promise(resolve => server.close(resolve));
    }
})().catch(error => { console.error(error); process.exitCode=1; });
