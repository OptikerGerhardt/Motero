import { BOOKMARK_FLAG_WIDTH, EPUB_BOOKMARK_FLAG_HEIGHT } from '../../common/reader-bookmark.mjs';

// Keep only a small history of offscreen sheets. Separate, script-disabled documents preserve
// viewport units and book CSS without adding duplicate IDs to the live reader.
function preview(view, index, sheet, scale, rect, bookCSS) {
    const source = view._iframeDocument;
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-same-origin');
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    frame.style.cssText = 'pointer-events:none;position:absolute;left:50%;top:50%;border:none;transform-origin:center';
    Object.assign(frame.style, { width: rect.width + 'px',
        height: rect.height + 'px', transform: 'translate(-50%,-50%) scale(' + scale + ')' });
    sheet.append(frame);
    const doc = frame.contentDocument;
    const root = doc.importNode(source.documentElement, false);
    const head = root.appendChild(doc.createElement('head'));
    for (const style of source.head.querySelectorAll('style,link[rel=stylesheet]')) {
        head.append(doc.importNode(style, true));
    }
    // EPUB sanitization stores publisher styles in constructed stylesheets.
    // importNode cannot copy them across documents.
    if (bookCSS) head.appendChild(doc.createElement('style')).textContent = bookCSS;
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
        const stride = view.androidReading.stride;
        extent.style.cssText = 'position:absolute;left:0;top:0;height:1px;width:' + (index + 1) * stride + 'px';
        body.append(extent);
        frame.contentWindow.scrollTo(index * stride, 0);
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
    if (ratio > .91 || layout.count < 2) return true;
    const rect = view._iframe.getBoundingClientRect();
    const vertical = !!window.moteroVertical;
    const source = view._iframeDocument;
    const bookCSS = Array.from(source.adoptedStyleSheets || [],
        sheet => Array.from(sheet.cssRules, rule => rule.cssText).join('\n')).join('\n');
    const style = source.defaultView.getComputedStyle(source.documentElement);
    const paper = style.getPropertyValue('--background-color').trim() || style.backgroundColor;
    const insets = view._options.indicatorInsets || {};
    const top = Math.max(0, (insets.top || 0) - rect.top);
    const left = Math.max(0, (insets.left || 0) - rect.left);
    const right = Math.max(0, (insets.right || 0) - (innerWidth - rect.right));
    const history = new Set();
    const backdrop = document.createElement('div');
    backdrop.style.cssText = 'position:fixed;inset:0;z-index:9999;background:white';
    backdrop.style.backgroundColor = paper;
    document.body.append(backdrop);
    const gap = 4;
    const grid = document.createElement('div');
    grid.className = 'motero-page-overview';
    grid.style.cssText = 'position:fixed;pointer-events:auto;z-index:9999;display:grid;box-sizing:border-box;direction:ltr;overscroll-behavior:contain;background:transparent;align-content:start;justify-content:start';
    Object.assign(grid.style, { gap:'5px 4px', padding:gap+'px', left:rect.x+'px', top:rect.y+'px', width:rect.width+'px', height:rect.height+'px',
        overflowX: vertical ? 'hidden' : 'auto', overflowY: vertical ? 'auto' : 'hidden',
        gridAutoFlow: vertical ? 'row' : 'column' });
    backdrop.append(grid);
    let level, observer;
    const close = () => {
        observer?.disconnect();
        history.clear();
        backdrop.remove();
        view._overview = null;
        view._iframeWindow.removeEventListener('resize', close);
    };
    view._iframeWindow.addEventListener('resize', close);
    const initial = view.androidReading ? layout.current : layout.current();
    const render = value => {
        if (value > .93) return close();
        // Keep one document page per cell. Include gutters in the fit, and
        // never shrink a short book when all its pages already fit.
        const next = Math.min(4, Math.ceil(Math.sqrt(layout.count)),
            value <= .28 ? 4 : value <= .39 ? 3 : 2);
        if (next === level) return;
        level = next;
        observer?.disconnect();
        grid.replaceChildren();
        history.clear();
        const availableWidth = rect.width - left - right;
        const availableHeight = rect.height - top;
        const scale = Math.min((availableWidth - 16 - gap * (level - 1)) / (level * rect.width),
            (availableHeight - 16 - 5 * (level - 1)) / (level * rect.height));
        if (!(scale > 0)) return close();
        const width = Math.ceil(rect.width * scale), height = Math.ceil(rect.height * scale);
        const boxWidth = level * (width + gap) + gap;
        const boxHeight = level * (height + 5) + 3;
        Object.assign(grid.style, {width:boxWidth+'px', height:boxHeight+'px',
            left:rect.x + left + (availableWidth-boxWidth)/2+'px',
            top:rect.y + top + (availableHeight-boxHeight)/2+'px'});
        const markers = view.androidReading ? layout.stats().epubProgressMarkers : view._screenMarkers;
        const flags = new Map((markers || []).filter(m => m.kind === 'bookmark').map(m => [m.pageIndex, m.color]));
        // The middle cell, or the left of the two lower middle cells.
        // Leave empty cells at the document edges instead of moving the anchor.
        const x = Math.floor((level - 1) / 2), y = Math.floor(level / 2);
        const anchor = vertical ? y * level + x : x * level + y;
        const line = Math.max(0, Math.ceil((initial - anchor) / level));
        const offset = line * level + anchor - initial;
        grid.style[vertical ? 'gridTemplateRows' : 'gridTemplateColumns'] =
            'repeat(' + (line + level) + ',' + (vertical ? height : width) + 'px)';
        grid.style.gridAutoColumns = width + 'px';
        grid.style.gridAutoRows = height + 'px';
        grid.style.placeItems = 'center';
        grid.dataset.level = level;
        observer = new IntersectionObserver(entries => {
            for (const entry of entries) {
                const el = entry.target;
                if (!el.isConnected) continue;
                history.delete(el);
                if (entry.isIntersecting) {
                    if (!el.querySelector('iframe')) preview(view, Number(el.dataset.page), el, scale, rect, bookCSS);
                }
                else if (el.querySelector('iframe')) history.add(el);
            }
            while (history.size > 4) {
                const oldest = history.values().next().value;
                oldest.querySelector('iframe')?.remove();
                history.delete(oldest);
            }
        }, {root:grid});
        for (let i=0; i<layout.count; i++) {
            const sheet = document.createElement('button');
            sheet.dataset.page = i;
            sheet.setAttribute('aria-label', String(i+1));
            sheet.style.cssText = 'position:relative;overflow:hidden;padding:0;border:1px solid #666;background:white;box-shadow:0 1px 3px #0004,0 0 1px #0006';
            const along = Math.floor((i + offset) / level) + 1;
            const across = (i + offset) % level + 1;
            sheet.style.gridColumn = vertical ? across : along;
            sheet.style.gridRow = vertical ? along : across;
            sheet.style.border = 'none';
            sheet.style.backgroundColor = paper;
            sheet.style.width = width + 'px';
            sheet.style.height = height + 'px';
            if (flags.has(i)) {
                const flag = document.createElement('span');
                flag.style.cssText = 'position:absolute;top:0;z-index:1;pointer-events:none;opacity:.7;clip-path:polygon(0 0,100% 0,100% 100%,50% 72.5%,0 100%)';
                Object.assign(flag.style, {backgroundColor:flags.get(i), right:32*scale+'px',
                    width:BOOKMARK_FLAG_WIDTH*scale+'px', height:EPUB_BOOKMARK_FLAG_HEIGHT*scale+'px'});
                sheet.append(flag);
            }
            if (i === initial) {
                sheet.setAttribute('aria-current', 'page');
                sheet.style.outline = '2px solid black';
                sheet.style.boxShadow = '0 0 0 3px white';
            }
            sheet.onclick = () => { close(); view.navigateScreenPage(i); };
            grid.append(sheet);
            observer.observe(sheet);
        }
        if (vertical) grid.scrollTop = line * (height + 5);
        else grid.scrollLeft = line * (width + gap);
    };
    let base;
    const distance = ([a,b]) => Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY);
    grid.ontouchstart = e => {
        if (e.touches.length === 2) base = distance(e.touches) * level;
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
