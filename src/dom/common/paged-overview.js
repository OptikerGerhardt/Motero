// Render only visible sheets. Separate, script-disabled documents preserve
// viewport units and book CSS without adding duplicate IDs to the live reader.
function preview(view, index, sheet, scale) {
    const source = view._iframeDocument;
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-same-origin');
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    frame.style.cssText = 'pointer-events:none;position:absolute;inset:0;border:none;transform-origin:top left';
    Object.assign(frame.style, { width: source.defaultView.innerWidth + 'px',
        height: source.defaultView.innerHeight + 'px', transform: 'scale(' + scale + ')' });
    sheet.append(frame);
    const doc = frame.contentDocument;
    const root = doc.importNode(source.documentElement, false);
    const head = root.appendChild(doc.createElement('head'));
    for (const style of source.head.querySelectorAll('style,link[rel=stylesheet]')) {
        head.append(doc.importNode(style, true));
    }
    const body = root.appendChild(doc.importNode(source.body, false));
    if (view.androidReading) {
        body.append(doc.importNode(view.androidReading.content, true));
    }
    else {
        const section = view._screenLayout?.preview?.(index);
        if (!section) return;
        body.append(doc.importNode(section, true));
    }
    root.querySelectorAll('script,iframe,object,embed').forEach(el => el.remove());
    doc.replaceChild(root, doc.documentElement);
    if (view.androidReading) {
        const extent = doc.createElement('div');
        extent.style.cssText = 'position:absolute;left:0;top:0;height:1px;width:' + (index + 1) * 100 + 'vw';
        body.append(extent);
        frame.contentWindow.scrollTo(index * source.defaultView.innerWidth, 0);
    }
}

export function pagedPinch(view, ratio) {
    if (view._options.platform !== 'android' || !(view.androidReading?.paged || view.flowMode === 'paginated')) return false;
    const layout = view.androidReading || view._screenLayout;
    if (!layout?.count || !Number.isFinite(ratio)) return true;
    const active = view._overview;
    if (active) {
        active.zoom(ratio);
        return true;
    }
    if (ratio > .91) return true;
    const rect = view._iframe.getBoundingClientRect();
    const vertical = !!window.moteroVertical;
    const grid = document.createElement('div');
    grid.className = 'motero-page-overview';
    grid.style.cssText = 'position:fixed;pointer-events:auto;z-index:9999;display:grid;box-sizing:border-box;gap:8px;padding:8px;overscroll-behavior:contain;background:#888;align-content:start;justify-content:start';
    Object.assign(grid.style, { left:rect.x+'px', top:rect.y+'px', width:rect.width+'px', height:rect.height+'px',
        overflowX: vertical ? 'hidden' : 'auto', overflowY: vertical ? 'auto' : 'hidden',
        gridAutoFlow: vertical ? 'row' : 'column' });
    document.body.append(grid);
    let scale, observer;
    const close = () => {
        observer?.disconnect();
        grid.remove();
        view._overview = null;
        view._iframeWindow.removeEventListener('resize', close);
    };
    view._iframeWindow.addEventListener('resize', close);
    const initial = view.androidReading ? layout.current : layout.current();
    const render = value => {
        if (value > .93) return close();
        const next = Math.max(.32, Math.round(value * 10) / 10);
        if (next === scale) return;
        scale = next;
        observer?.disconnect();
        grid.replaceChildren();
        const width = Math.floor(rect.width * scale), height = Math.floor(rect.height * scale);
        const lanes = Math.max(1, Math.floor(vertical ? (rect.width-8)/(width+8) : (rect.height-8)/(height+8)));
        grid.style[vertical ? 'gridTemplateColumns' : 'gridTemplateRows'] =
            'repeat(' + lanes + ',' + (vertical ? width : height) + 'px)';
        observer = new IntersectionObserver(entries => {
            for (const entry of entries) {
                const el = entry.target;
                if (!el.isConnected) continue;
                if (!entry.isIntersecting) el.replaceChildren();
                else if (!el.firstChild) preview(view, Number(el.dataset.page), el, scale);
            }
        }, {root:grid});
        for (let i=0; i<layout.count; i++) {
            const sheet = document.createElement('button');
            sheet.dataset.page = i;
            sheet.setAttribute('aria-label', String(i+1));
            sheet.style.cssText = 'position:relative;overflow:hidden;padding:0;border:1px solid #666;background:white;box-shadow:0 2px 4px #0005';
            sheet.style.width = width+'px';
            sheet.style.height = height+'px';
            if (i === initial) sheet.style.outline = '2px solid #1675cf';
            sheet.onclick = () => { close(); view.navigateScreenPage(i); };
            grid.append(sheet);
            observer.observe(sheet);
        }
        grid.children[initial]?.scrollIntoView({block:'center', inline:'center'});
    };
    let base;
    const distance = ([a,b]) => Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY);
    grid.ontouchstart = e => {
        if (e.touches.length === 2) base = distance(e.touches) / scale;
    };
    grid.addEventListener('touchmove', e => {
        if (e.touches.length !== 2 || !base) return;
        e.preventDefault();
        render(distance(e.touches) / base);
    }, {passive:false});
    view._overview = { zoom:render, close };
    render(ratio);
    return true;
}
