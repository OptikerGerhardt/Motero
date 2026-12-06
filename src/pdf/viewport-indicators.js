import { isReaderBookmark, bookmarkColor, bookmarkFlagContains, bookmarkFlagRect, bookmarkFrameAnchor, PDF_BOOKMARK_FLAG_HEIGHT, PDF_BOOKMARK_FLAG_WIDTH, BOOKMARK_FLAG_PATH } from '../common/reader-bookmark.mjs';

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
        const e=this.doc.createElement('div');e.className='motero-bookmark-indicator';e.dataset.pageIndex=String(index);e.setAttribute('aria-hidden','true');
        e.style.cssText=`position:fixed;pointer-events:none;z-index:100;display:none;width:${PDF_BOOKMARK_FLAG_WIDTH}px;height:${PDF_BOOKMARK_FLAG_HEIGHT}px;opacity:1;filter:drop-shadow(0 1px 2px #0003)`;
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
        const anchor = this.visibleAnchors.get(index);
        if (anchor || this.bookmarked?.has(index) || this.isOverview() || this.view._pageFitting?.editor) return anchor;
        const bounds = this.viewer.container.getBoundingClientRect();
        const page = this.pageFlag(index, null, bounds);
        if (page) return this.fallbackAnchor(bounds, page);
    }

    fallbackAnchor(bounds, {frame, paper, clip, rect, topVisible}) {
        if (topVisible) {
            const width = Math.min(rect?.width || PDF_BOOKMARK_FLAG_WIDTH, clip.right - clip.left);
            const top = Math.max(paper.top, clip.top);
            const inset = rect ? Math.max(0, paper.right - rect.left - rect.width) : 0;
            const right = clip.right - Math.min(inset, Math.max(0, clip.right - clip.left - width));
            return {
                left: Math.max(clip.left, Math.min(rect?.left ?? right - width, right - width)),
                top, width, height: Math.min(rect?.height || PDF_BOOKMARK_FLAG_HEIGHT, clip.bottom - top)
            };
        }
        return {
            ...bookmarkFrameAnchor(bounds, this.viewer.spreadMode ? frame : bounds, PDF_BOOKMARK_FLAG_WIDTH),
            width: PDF_BOOKMARK_FLAG_WIDTH, height: PDF_BOOKMARK_FLAG_HEIGHT
        };
    }

    pageFlag(index, id, bounds) {
        const page = this.viewer.getPageView(index);
        if (!page?.div.isConnected || page.div.style.visibility === 'hidden') return;
        const crop = this.view._pageFitting?.layout?.frames?.get(index);
        const frame = (crop?.isConnected && crop.style.visibility !== 'hidden' ? crop : page.div).getBoundingClientRect();
        const clip = {
            left: Math.max(frame.left, bounds.left), right: Math.min(frame.right, bounds.right),
            top: Math.max(frame.top, bounds.top), bottom: Math.min(frame.bottom, bounds.bottom)
        };
        if (clip.right <= clip.left || clip.bottom <= clip.top) return;
        const nodes = [...page.div.querySelectorAll('[data-reader-bookmark]')];
        const node = nodes.find(node => node.getAttribute('data-reader-bookmark') === id);
        const rect = node?.getBoundingClientRect();
        const visible = rect?.width > 0 && rect.height > 0 && rect.left >= clip.left - 1
            && rect.right <= clip.right + 1 && rect.top >= clip.top - 1 && rect.bottom <= clip.bottom + 1;
        const paper = page.div.getBoundingClientRect();
        // Horizontal clipping can hide the corner even though the paper's top
        // edge remains visible. Slide the ribbon along that edge in this case.
        const topVisible = paper.top >= clip.top - 1 && paper.top < clip.bottom;
        let geometry = rect;
        if (!(rect?.width > 0) && page.viewport?.width && page.viewport.height) {
            const [left, , right, height] = bookmarkFlagRect(page.viewport, this.isOverview());
            const sx = paper.width / page.viewport.width, sy = paper.height / page.viewport.height;
            geometry = {left: paper.left + left * sx, width: (right - left) * sx, height: height * sy};
        }
        return { frame, paper, clip, rect: geometry, topVisible, nodes, node, anchor: visible ? rect : null };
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
        const visible = this.bookmarked.size && !view._pageFitting?.editor
            ? v._getVisiblePages().views.map(page => page.id - 1) : [];
        const overview = this.isOverview();
        if (this.overview !== overview) {
            this.overview = overview;
            if (visible.length) view._render(visible);
        }
        const bounds = v.container.getBoundingClientRect();
        const current = overview || !visible.length ? undefined
            : view._pageFitting?.centeredPageIndex(visible) ?? v.currentPageNumber - 1;
        const active = current == null ? visible : readingUnit(visible.includes(current) ? current : visible[0],
            v.pagesCount, v.spreadMode);
        const positioned = new Map();
        const fallback = new Set();
        const suppressed = new Set();
        for (const i of visible) {
            const annotation = this.bookmarked.get(i);
            if (!annotation) continue;
            const page = this.pageFlag(i, annotation.id, bounds);
            if (!page) continue;
            for (const node of page.nodes) {
                if (node !== page.node || i === this.palettePage) suppressed.add(node);
            }
            if (page.anchor) {
                positioned.set(i, page.anchor);
                continue;
            }
            if (page.node) suppressed.add(page.node);
            if (!page.topVisible && (overview || view._pageFitting?.zooming || !active.includes(i))) continue;
            const anchor = this.fallbackAnchor(bounds, page);
            if ([...positioned.values()].some(other =>
                anchor.left < other.left + other.width && other.left < anchor.left + anchor.width
                && anchor.top < other.top + other.height && other.top < anchor.top + anchor.height)) continue;
            positioned.set(i, anchor);
            fallback.add(i);
            const flag = this.flags.get(i) || this.create(i);
            flag.style.left = anchor.left + 'px';
            flag.style.top = anchor.top + 'px';
            flag.style.width = anchor.width + 'px';
            flag.style.height = anchor.height + 'px';
            flag.style.display = 'block';
            flag.style.visibility = i === this.palettePage ? 'hidden' : '';
            const color = bookmarkColor(annotation);
            flag.style.color = color === '#000000' && view._themeColorScheme === 'dark' ? '#ddd' : color;
        }
        for (const node of this.suppressed) {
            if (!suppressed.has(node)) node.removeAttribute('data-reader-bookmark-suppressed');
        }
        for (const node of suppressed) node.setAttribute('data-reader-bookmark-suppressed', '');
        this.suppressed = suppressed;
        this.visibleAnchors = positioned;
        for (const [i, flag] of this.flags) if (!fallback.has(i)) {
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
