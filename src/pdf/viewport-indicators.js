import { isReaderBookmark, bookmarkColor, bookmarkFlagContains, bookmarkFrameAnchor, BOOKMARK_FLAG_HEIGHT, BOOKMARK_FLAG_WIDTH, BOOKMARK_FLAG_PATH } from '../common/reader-bookmark.mjs';

import { readingUnit } from './reading-unit.mjs';

/** Pin the reading spread to the viewport; attach overview flags to their pages. */
export class PDFViewportIndicators {
    constructor(view) {
        this.view=view; this.win=view._iframeWindow; this.doc=this.win.document;
        this.viewer=this.win.PDFViewerApplication.pdfViewer;
        this.bus=this.win.PDFViewerApplication.eventBus;
        this.flags=new Map();
        this.visibleAnchors=new Map();
        this.hidePageFlags=this.doc.createElement('style');
        this.hidePageFlags.textContent='[data-reader-bookmark] { visibility: hidden }';
        this.doc.head.append(this.hidePageFlags);
        this.schedule=()=>{if (!this.frame) this.frame=this.win.requestAnimationFrame(()=>{this.frame=null;this.update();});};
        this.viewer.container.addEventListener('scroll',this.schedule,{passive:true});
        this.events=['pagechanging','scalechanging','rotationchanging','pagerendered','spreadmodechanged'];
        for (const event of this.events) this.bus.on(event,this.schedule);
        this.win.addEventListener('resize',this.schedule); this.schedule();
    }
    create(index) {
        const e=this.doc.createElement('div');e.className='motero-bookmark-indicator';e.dataset.pageIndex=String(index);e.setAttribute('aria-hidden','true');
        e.style.cssText=`position:fixed;pointer-events:none;z-index:100;display:none;width:${BOOKMARK_FLAG_WIDTH}px;height:${BOOKMARK_FLAG_HEIGHT}px;opacity:1;filter:drop-shadow(0 1px 2px #0003)`;
        e.innerHTML=`<svg viewBox="0 0 24 16" preserveAspectRatio="none"><path d="${BOOKMARK_FLAG_PATH}"/></svg>`;
        e.firstChild.style.cssText='width:100%;height:100%;fill:currentColor';
        this.doc.documentElement.append(e);this.flags.set(index,e);return e;
    }
    isOverview() {
        const fitting = this.view._pageFitting;
        return fitting?.presentation === 'overview'
            || (!fitting?.active || fitting.zooming) && !!this.view._booxReader?.isOverview();
    }

    anchor(index) {
        if (this.bookmarked?.has(index)) return this.visibleAnchors.get(index);
        return this.measureAnchor(index, this.isOverview());
    }

    measureAnchor(index, overview, bounds = this.viewer.container.getBoundingClientRect()) {
        const page = this.viewer.getPageView(index);
        if (!page?.div.isConnected || page.div.style.visibility === 'hidden') return;
        const crop = this.view._pageFitting?.layout?.frames?.get(index);
        const frame = (crop?.isConnected && crop.style.visibility !== 'hidden' ? crop : page.div).getBoundingClientRect();
        if (frame.width <= 0 || frame.height <= 0 || frame.right <= bounds.left || frame.left >= bounds.right
                || frame.top >= bounds.bottom || frame.bottom <= bounds.top) return;
        const reader = this.view._booxReader;
        const fitting = this.view._pageFitting;
        const zooming = fitting?.zooming || fitting?.presentation === 'peek';
        if (overview || zooming) {
            const reference = fitting?.gestureOrigin?.presentation === 'reading' ? fitting.gestureOrigin.scale
                : reader?.zoomOrigin?.scale || reader?.readingScale || this.viewer.currentScale;
            const ratio = reference > 0 ? this.viewer.currentScale / reference : 1;
            const width = Math.min(frame.width, BOOKMARK_FLAG_WIDTH * ratio);
            const height = BOOKMARK_FLAG_HEIGHT * width / BOOKMARK_FLAG_WIDTH;
            return { left: frame.right - width, top: frame.top, width, height };
        }
        const readingFrame = this.viewer.spreadMode ? frame : bounds;
        return { ...bookmarkFrameAnchor(bounds, readingFrame), width: BOOKMARK_FLAG_WIDTH, height: BOOKMARK_FLAG_HEIGHT };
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
        if (this.palettePage != null) this.flags.get(this.palettePage)?.style.removeProperty('visibility');
        this.palettePage = pageIndex;
        if (pageIndex != null) this.flags.get(pageIndex)?.style.setProperty('visibility', 'hidden');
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
        const visible = this.bookmarked.size && !view._pageFitting?.editor
            ? v._getVisiblePages().views.map(page => page.id - 1) : [];
        const overview = this.isOverview();
        const bounds = v.container.getBoundingClientRect();
        const current = overview || !visible.length ? undefined
            : view._pageFitting?.centeredPageIndex(visible) ?? v.currentPageNumber - 1;
        const active = current == null ? visible : readingUnit(visible.includes(current) ? current : visible[0],
            v.pagesCount, v.spreadMode);
        const positioned = new Map();
        for (const i of visible) {
            if (!active.includes(i) || !this.bookmarked.has(i)) continue;
            const anchor = this.measureAnchor(i, overview, bounds);
            if (!anchor) continue;
            // A sliver of another page at the edge must never cover the
            // more visible page's flag or steal its hit target.
            if ([...positioned.values()].some(other =>
                anchor.left < other.left + other.width && other.left < anchor.left + anchor.width
                && anchor.top < other.top + other.height && other.top < anchor.top + anchor.height)) continue;
            positioned.set(i, anchor);
            const flag = this.flags.get(i) || this.create(i);
            flag.style.left = anchor.left + 'px';
            flag.style.top = anchor.top + 'px';
            flag.style.width = anchor.width + 'px';
            flag.style.height = anchor.height + 'px';
            flag.style.display = 'block';
            flag.style.visibility = i === this.palettePage ? 'hidden' : '';
            const color = bookmarkColor(this.bookmarked.get(i));
            flag.style.color = color === '#000000' && view._themeColorScheme === 'dark' ? '#ddd' : color;
        }
        this.visibleAnchors = positioned;
        for (const [i, flag] of this.flags) if (!positioned.has(i)) {
            flag.remove();
            this.flags.delete(i);
        }
        view._booxReader?.bookmarkColors?.checkAnchor();
    }
    destroy() {
        this.hidePageFlags.remove();
        if(this.frame)this.win.cancelAnimationFrame(this.frame);
        this.viewer.container.removeEventListener('scroll',this.schedule);
        for (const event of this.events)this.bus.off(event,this.schedule);
        this.win.removeEventListener('resize',this.schedule);
        for (const flag of this.flags.values()) flag.remove();this.flags.clear();
    }
}
