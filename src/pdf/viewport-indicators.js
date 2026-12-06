import { isReaderBookmark, bookmarkColor, bookmarkFlagContains, readerIndicatorPosition, PDF_BOOKMARK_FLAG_SIZE, PDF_BOOKMARK_FLAG_PATH } from '../common/reader-bookmark.mjs';

import { readingUnit } from './reading-unit.mjs';

/** Use the page flag whenever visible, with a viewport fallback for the reading spread. */
export class PDFViewportIndicators {
    constructor(view) {
        this.view=view; this.win=view._iframeWindow; this.doc=this.win.document;
        this.viewer=this.win.PDFViewerApplication.pdfViewer;
        this.bus=this.win.PDFViewerApplication.eventBus;
        this.flags=new Map();
        this.visibleAnchors=new Map();
        this.hidePageFlags=this.doc.createElement('style');
        this.hidePageFlags.textContent = '[data-reader-bookmark-suppressed] { visibility: hidden }';
        this.suppressed = new Set();
        this.doc.head.append(this.hidePageFlags);
        this.schedule=()=>{if (!this.frame) this.frame=this.win.requestAnimationFrame(()=>{this.frame=null;this.update();});};
        this.viewer.container.addEventListener('scroll',this.schedule,{passive:true});
        this.events=['pagechanging','scalechanging','rotationchanging','pagerendered','spreadmodechanged'];
        for (const event of this.events) this.bus.on(event,this.schedule);
        this.win.addEventListener('resize',this.schedule); this.schedule();
    }
    create(index) {
        const flag = this.doc.createElement('div');
        flag.className = 'motero-bookmark-indicator';
        flag.dataset.pageIndex = String(index);
        flag.setAttribute('aria-hidden', 'true');
        flag.style.cssText = `position:fixed;pointer-events:none;z-index:100;width:${PDF_BOOKMARK_FLAG_SIZE}px;height:${PDF_BOOKMARK_FLAG_SIZE}px`;
        flag.innerHTML = `<svg viewBox="5 2 14 20" preserveAspectRatio="xMaxYMin meet"><path d="${PDF_BOOKMARK_FLAG_PATH}"/></svg>`;
        flag.firstChild.style.cssText = 'width:100%;height:100%;fill:currentColor';
        this.doc.documentElement.append(flag);
        this.flags.set(index, flag);
        return flag;
    }

    isOverview() {
        return !!this.view._booxReader?.isOverview();
    }

    readingAnchor(index, bounds, spread) {
        const size = PDF_BOOKMARK_FLAG_SIZE;
        const safe = readerIndicatorPosition(bounds, this.view._options.indicatorInsets || {}, size);
        if (!spread) return { ...safe, width: size, height: size };
        const page = this.viewer.getPageView(index);
        const rect = page?.div.getBoundingClientRect();
        if (!rect || !page.viewport?.width) return;
        const crop = this.view._pageFitting?.layout?.boxes?.[index];
        const scale = rect.width / page.viewport.width;
        const left = rect.left + (crop?.left ?? 0) * scale;
        const right = rect.right - (crop?.right ?? 0) * scale;
        if (right <= bounds.left || left >= bounds.right) return;
        const gap = bounds.right - safe.left - size;
        return { left: Math.max(bounds.left + 12, Math.min(bounds.right, right) - gap - size),
            top: safe.top, width: size, height: size };
    }

    anchor(index) {
        const visible = this.visibleAnchors.get(index);
        if (visible || this.bookmarked?.has(index) || this.isOverview() || this.view._pageFitting?.editor) return visible;
        const bounds = this.viewer.container.getBoundingClientRect();
        return this.readingAnchor(index, bounds, !!this.viewer.spreadMode);
    }

    pageAtFlag(x,y) {
        let nearest, distance = Infinity;
        for (const [index, anchor] of this.visibleAnchors) {
            if (!bookmarkFlagContains(anchor, x, y)) continue;
            const d = Math.hypot(x - anchor.left - anchor.width / 2, y - anchor.top - anchor.height / 2);
            if (d < distance) { nearest = index; distance = d; }
        }
        return nearest;
    }

    setPalettePage(pageIndex) {
        this.palettePage = pageIndex;
        this.schedule();
    }
    update() {
        const view=this.view,v=this.viewer;
        if (this.annotations!==view._annotations) {
            this.annotations=view._annotations;
            this.bookmarked=new Map();
            for (const annotation of view._annotations || []) {
                const index=annotation.position?.pageIndex;
                if (isReaderBookmark(annotation) && Number.isInteger(index) && !this.bookmarked.has(index)) {
                    this.bookmarked.set(index,annotation);
                }
            }
        }
        const bounds = v.container.getBoundingClientRect();
        const overview = this.isOverview();
        const active = this.bookmarked.size && !view._pageFitting?.editor
            ? overview ? v._getVisiblePages().views.map(page => page.id - 1)
                : readingUnit(view._pageFitting?.centeredPageIndex() ?? v.currentPageNumber - 1, v.pagesCount, v.spreadMode)
            : [];
        const positioned = new Map();
        const shown = new Set();
        const suppressed = new Set();
        for (const index of active) {
            const annotation = this.bookmarked.get(index);
            if (!annotation) continue;
            const page = v.getPageView(index);
            const nodes = [...(page?.div.querySelectorAll('[data-reader-bookmark]') ?? [])];
            for (const node of nodes) {
                if (!overview || index === this.palettePage) suppressed.add(node);
            }
            if (overview) {
                const rect = nodes.find(node => node.getAttribute('data-reader-bookmark') === annotation.id)?.getBoundingClientRect();
                if (rect?.width > 0) positioned.set(index, rect);
                continue;
            }
            const anchor = this.readingAnchor(index, bounds, active.length > 1);
            if (!anchor) continue;
            positioned.set(index, anchor);
            shown.add(index);
            const flag = this.flags.get(index) || this.create(index);
            flag.style.left = anchor.left + 'px';
            flag.style.top = anchor.top + 'px';
            flag.style.visibility = index === this.palettePage ? 'hidden' : '';
            const color = bookmarkColor(annotation);
            flag.style.color = color === '#000000' && view._themeColorScheme === 'dark' ? '#ddd' : color;
        }
        for (const node of this.suppressed) {
            if (!suppressed.has(node)) node.removeAttribute('data-reader-bookmark-suppressed');
        }
        for (const node of suppressed) node.setAttribute('data-reader-bookmark-suppressed', '');
        this.suppressed = suppressed;
        this.visibleAnchors = positioned;
        for (const [i, flag] of this.flags) if (!shown.has(i)) {
            flag.remove();
            this.flags.delete(i);
        }
        view._booxReader?.bookmarkColors?.checkAnchor();
    }
    destroy() {
        this.hidePageFlags.remove();
        for (const node of this.suppressed) node.removeAttribute('data-reader-bookmark-suppressed');
        this.suppressed.clear();
        if(this.frame)this.win.cancelAnimationFrame(this.frame);
        this.viewer.container.removeEventListener('scroll',this.schedule);
        for (const event of this.events)this.bus.off(event,this.schedule);
        this.win.removeEventListener('resize',this.schedule);
        for (const flag of this.flags.values()) flag.remove();this.flags.clear();
    }
}
