import { BookmarkColorPicker } from '../../pdf/bookmark-color-picker';
import { isReaderBookmark, bookmarkColor, bookmarkFrameAnchor, readerBookmarkCorner, BOOKMARK_FLAG_WIDTH,
    PDF_BOOKMARK_READING_HEIGHT } from '../../common/reader-bookmark.mjs';

// The reflow has no PDF coordinate system. Always delegate mutations to the
// source PDF, including toggle-off, user notes, tag preservation and undo.
export class AndroidReading {
    constructor(view, pdf, layout) {
        this.view = view;
        this.pdf = pdf;
        const win = this.win = view._iframeWindow;
        const doc = this.doc = win.document;
        this.content = doc.getElementById('sdt-content');
        this.blocks = [...this.content.querySelectorAll(':scope > [data-ref-path]')];
        this.bounds = () => new win.DOMRect(0, 0, win.innerWidth, win.innerHeight);
        this.flag = doc.createElement('div');
        this.flag.className = 'motero-sdt-bookmark';
        this.flag.setAttribute('aria-hidden', 'true');
        doc.documentElement.append(this.flag);
        this.flag.style.width = BOOKMARK_FLAG_WIDTH + 'px';
        this.flag.style.height = PDF_BOOKMARK_READING_HEIGHT + 'px';
        const page = () => view._getVisiblePageIndex();
        view.bookmarkColors = new BookmarkColorPicker({
            win, doc, view, de: pdf.de,
            viewer: {container: {getBoundingClientRect: this.bounds}},
            bookmarkPageIndex: page,
            findBookmark: index => this.findBookmark(index),
            addBookmark: (index, choice) => pdf.addBookmark(index, choice, this.anchor(index)),
            closePalette: () => view._directHighlight?.closePalette(),
            canUseBookmarkCorner: e => !view._destroyed && !view._options.readOnly
                && view._tool.type === 'pointer' && !view._selectedAnnotationIDs.length
                && !view._options.isPenHighlighting() && win.getSelection()?.isCollapsed
                && Number.isInteger(page())
                && readerBookmarkCorner(this.bounds(), view._options.indicatorInsets, e.clientX, e.clientY),
            indicators: {
                anchor: () => ({ ...bookmarkFrameAnchor(this.bounds()), height: PDF_BOOKMARK_READING_HEIGHT }),
                setPalettePage: index => { this.picking = index != null; this.refresh(); },
            },
        });
        this.root = doc.documentElement;
        this.root.classList.add('motero-sdt');
        this.onResize = () => {
            const index = view._lastVisibleBlockIndex;
            this.updateExtent();
            if (this.paged && index != null) this.show(doc.getElementById('sdt-' + index));
            this.refresh();
        };
        win.addEventListener('resize', this.onResize);
        this.resize = new win.ResizeObserver(() => {
            this.updateExtent();
            view._updateViewStats();
        });
        this.startSwipe = e => {
            this.swipe = e.isPrimary && this.paged && e.pointerType === 'touch'
                && view._tool.type === 'pointer' ? [e.clientX, e.clientY] : null;
        };
        this.endSwipe = e => {
            const start = this.swipe;
            this.swipe = null;
            if (!start || !this.paged || !win.getSelection()?.isCollapsed
                    || view.isMobileAnnotationGestureActive?.()) return;
            const dx = e.clientX - start[0], dy = e.clientY - start[1];
            const [along, across] = window.moteroVertical ? [dy, dx] : [dx, dy];
            if (Math.abs(along) > Math.max(35, Math.abs(across))) this.turn(along < 0, 1);
        };
        this.snap = () => {
            if (this.paged && this.lastScreen !== this.current) {
                this.lastScreen = this.current;
                this.refresh();
            }
            if (this.paged && Math.abs(win.scrollX - this.current * this.stride) > 0.6)
                this.navigate(this.current);
        };
        win.addEventListener('scroll', this.snap);
        win.addEventListener('pointerdown', this.startSwipe, true);
        win.addEventListener('pointerup', this.endSwipe);
        this.resize.observe(this.content);
        this.setLayout(layout);
    }

    get current() {
        if (!this.paged) {
            const y = this.win.scrollY;
            if (y > 0 && y + this.win.innerHeight >= this.root.scrollHeight - 1) return this.count - 1;
            return Math.floor(y / Math.max(1, this.win.innerHeight));
        }
        return Math.round(this.win.scrollX / this.stride);
    }

    screenOf(target) {
        const rect = this.view.displayedTarget(target)?.getClientRects()[0];
        if (!rect || !this.win.innerWidth) return null;
        if (!this.paged) return Math.min(this.count - 1, Math.max(0,
            Math.floor((this.win.scrollY + rect.top) / Math.max(1, this.win.innerHeight))));
        return Math.max(0, Math.min(this.count - 1,
            Math.floor((this.win.scrollX + rect.left + 1) / this.stride)));
    }

    bookmarkTarget(mark) {
        return this.view.toDisplayedRange(mark.position)
            || this.view._getPageStartElement(mark.position.pageIndex);
    }

    findBookmark(index, screen = this.current) {
        if (!this.paged) return this.pdf.findBookmark(index);
        if (this.markers) {
            const hit = this.markers.find(m => m.kind === 'bookmark' && m.pageIndex === screen);
            return hit && this.pdf.view._annotations.find(mark => mark.id === hit.id);
        }
        return this.pdf.view._annotations.find(mark => isReaderBookmark(mark)
            && this.screenOf(this.bookmarkTarget(mark)) === screen);
    }

    // A long PDF page can span several screens. Use an ordinary PDF note at
    // the first visible text, but keep the PDF renderer's corner flag.
    anchor(index) {
        if (!this.paged) return;
        if (this.screenOf(this.view._getPageStartElement(index)) === this.current) {
            const screen = this.current;
            return { find: () => this.findBookmark(index, screen) };
        }
        const screen = this.current;
        const range = this.doc.createRange();
        for (const block of this.blocks) {
            const box = block.getBoundingClientRect();
            if (box.right <= 0) continue;
            if (box.left >= this.win.innerWidth) break;
            const walker = this.doc.createTreeWalker(block, this.win.NodeFilter.SHOW_TEXT);
            for (let node; (node = walker.nextNode());) {
                for (const match of node.data.matchAll(/\S+/gu)) {
                    range.setStart(node, match.index);
                    range.setEnd(node, match.index + match[0].length);
                    if (this.screenOf(range) !== screen) continue;
                    const source = this.view.toSelector(range);
                    if (source?.pageIndex !== index) continue;
                    const position = this.view._mapper.transformAnnotationPosition(source, 'note');
                    if (this.screenOf(this.view.toDisplayedRange(position)) === screen) {
                        return { position, find: () => this.findBookmark(index, screen) };
                    }
                }
            }
        }
        // Never delete an off-screen bookmark when the source has no text mapping.
        return this.pdf.findBookmark(index) ? { find: () => null } : undefined;
    }

    annotationsChanged() {
        // AnnotationManager replaces changed objects. Highlight edits must
        // not resolve every bookmark from PDF coordinates twice per frame.
        const bookmarks = this.pdf.view._annotations.filter(isReaderBookmark);
        if (this.markers && this.bookmarks.length === bookmarks.length
                && bookmarks.every((mark, i) => mark === this.bookmarks[i])) return;
        this.markers = null;
        this.view._updateViewStats();
        this.refresh();
    }

    stats() {
        if (!this.count) return {};
        if (!this.markers) {
            const markers = [];
            this.targets = new Map();
            const add = (kind, id, target, title, color) => {
                const pageIndex = this.screenOf(target);
                if (pageIndex == null) return;
                this.targets.set(id, this.view.displayedTarget(target));
                markers.push({ kind, id, title, color, locator: String(pageIndex), pageIndex,
                    fraction: pageIndex / Math.max(1, this.count - 1) });
            };
            const outline = items => {
                for (const item of items || []) {
                    const page = item.target?.position?.pageIndex ?? item.location?.pageIndex
                        ?? item.location?.position?.pageIndex;
                    let target = item.ref && (this.doc.getElementById('sdt-' + item.ref.join('.'))
                        || this.doc.getElementById('sdt-' + item.ref[0]));
                    if (!target && Number.isInteger(page)) target = this.view._getPageStartElement(page);
                    add('chapter', 'heading-' + markers.length, target, item.title);
                    outline(item.children || item.items);
                }
            };
            const catalog = this.view._structure.catalog;
            outline(catalog.outline?.length ? catalog.outline : this.pdf.view._outline);
            this.bookmarks = this.pdf.view._annotations.filter(isReaderBookmark);
            for (const mark of this.bookmarks) {
                const target = this.bookmarkTarget(mark);
                add('bookmark', mark.id, target, mark.comment, bookmarkColor(mark));
            }
            this.markers = markers;
        }
        return { epubScreenPageCount: this.count, epubScreenPageIndex: this.current,
            epubProgressMarkers: this.markers };
    }

    navigateMarker(kind, id, locator) {
        const marker = this.stats().epubProgressMarkers?.find(m => m.kind === kind && m.id === id);
        if (!marker || marker.locator !== locator) return false;
        if (this.paged) return this.navigate(marker.pageIndex);
        const rect = this.targets.get(id)?.getClientRects()[0];
        if (!rect) return false;
        const inset = parseFloat(this.win.getComputedStyle(this.doc.body).paddingTop) || 0;
        this.win.scrollBy({top: rect.top - inset, behavior: 'instant'});
        return true;
    }

    navigate(index) {
        if (!Number.isInteger(index) || index < 0 || index >= this.count) return false;
        this.view._overview?.close();
        this.win.scrollTo({left: this.paged ? index * this.stride : 0,
            top: this.paged ? 0 : index * this.win.innerHeight, behavior:'instant'});
        return true;
    }

    edgeTap(event) {
        if (!event || event.type === 'pointercancel' || this.view._tool.type !== 'pointer'
                || this.view._selectedAnnotationIDs.length || !this.win.getSelection()?.isCollapsed
                || event.target?.closest?.('a,button,input,img')) return false;
        const width = this.win.innerWidth, edge = Math.min(64, width * .12);
        if (event.clientX > edge && event.clientX < width - edge) return false;
        this.turn(event.clientX >= width - edge, 1);
        return true;
    }

    visibleBlock() {
        const { innerHeight: height, innerWidth: width } = this.win;
        // A previous paragraph can poke into the safe top margin.
        const top = parseFloat(this.win.getComputedStyle(this.doc.body).paddingTop) || 0;
        let lo = 0, hi = this.blocks.length;
        {
            while (lo < hi) {
                const mid = (lo + hi) >>> 1;
                const r = this.blocks[mid].getBoundingClientRect();
                if (this.paged ? r.right <= 0 : r.bottom <= top + 1) lo = mid + 1;
                else hi = mid;
            }
        }
        for (let i = lo; i < this.blocks.length; i++) {
            for (const r of this.blocks[i].getClientRects()) {
                if (r.bottom > top + 1 && r.top < height && r.right > 0 && r.left < width) {
                    return parseInt(this.blocks[i].dataset.refPath);
                }
            }
        }
        return null;
    }

    refresh() {
        const index = this.view._getVisiblePageIndex();
        const mark = index == null ? null : this.findBookmark(index);
        this.flag.hidden = !mark || this.picking;
        if (mark) {
            this.flag.style.left = bookmarkFrameAnchor(this.bounds()).left + 'px';
            this.flag.style.backgroundColor = bookmarkColor(mark);
        }
    }

    applyAppearance(appearance) {
        const index = this.view._lastVisibleBlockIndex;
        const el = index == null ? null : this.doc.getElementById('sdt-' + index);
        const before = el?.getBoundingClientRect();
        const fraction = before?.height ? -before.top / before.height : 0;
        this.view.setAppearance(appearance);
        this.updateExtent();
        if (el) {
            if (this.paged) this.show(el);
            else {
                const rect = el.getBoundingClientRect();
                this.win.scrollBy({top: rect.top + fraction * rect.height, behavior:'instant'});
            }
        }
        this.view._updateViewState();
        this.view._updateViewStats();
    }

    setLayout({flow, spread}) {
        const anchor = this.view._lastVisibleBlockIndex ?? this.view.getVisibleBlockIndex();
        this.view._overview?.close();
        if (this.snaps && (!flow || this.paged === (flow === 'paginated'))
                && (spread == null || spread === this.spread)) return;
        if (flow) this.paged = flow === 'paginated';
        if (spread != null) this.spread = spread;
        this.root.classList.toggle('sdt-paged', !!this.paged);
        this.root.classList.toggle('sdt-spread', !!this.spread);
        this.root.classList.toggle('sdt-even', this.spread === 2);
        this.updateExtent();
        if (anchor != null) this.show(this.doc.getElementById('sdt-' + anchor));
        if (this.view.androidReading) {
            this.view._updateViewState();
            this.view._updateViewStats();
        }
    }

    // WebView rounds innerWidth to whole CSS pixels, but columns advance
    // by fractional pixels. Measure a single sheet without reflowing the book.
    measureStride() {
        const width = this.content.getBoundingClientRect().width;
        const gap = this.win.getComputedStyle(this.content).columnGap;
        const columns = this.spread ? 2 : 1;
        const key = [width, gap, columns, this.win.devicePixelRatio].join('/');
        if (key === this.strideKey) return this.measuredStride;
        const probe = this.doc.createElement('div');
        probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;left:0;top:0;height:2px;column-fill:auto;zoom:1';
        Object.assign(probe.style, {width:width+'px', columnGap:gap, columnCount:columns});
        for (let i=0; i<=columns; i++) {
            const block = this.doc.createElement('div');
            block.style.height = '2px';
            probe.append(block);
        }
        this.root.append(probe);
        const stride = probe.lastChild.getBoundingClientRect().left - probe.firstChild.getBoundingClientRect().left;
        probe.remove();
        if (!(stride > 0)) return this.win.innerWidth || 1;
        this.strideKey = key;
        this.measuredStride = stride;
        return stride;
    }

    // One snap point per screen, even for an odd final column in a spread.
    updateExtent() {
        const width = this.win.innerWidth;
        // Chromium rounds column width and column-gap independently. Even a
        // 1/64 px error per sheet shifts late columns into the right margin.
        this.root.style.removeProperty('--paged-side');
        if (this.paged && width) {
            const side = parseFloat(this.win.getComputedStyle(this.doc.body).paddingLeft);
            if (Number.isFinite(side)) this.root.style.setProperty('--paged-side', Math.round(side) + 'px');
        }
        this.stride = this.paged && width ? this.measureStride() : Math.max(1,width);
        const count = this.paged && width ? Math.max(1, Math.ceil((this.content.scrollWidth - .5) / this.stride)) : 0;
        this.markers = null;
        this.count = this.paged ? count : Math.max(1,
            Math.ceil(this.root.scrollHeight / Math.max(1, this.win.innerHeight)));
        this.root.style.setProperty('--sheet-stride', this.stride + 'px');
        if (this.snaps?.childElementCount === count) return;
        this.snaps?.remove();
        this.snaps = this.doc.createElement('div');
        this.snaps.className = 'motero-sdt-snaps';
        this.snaps.setAttribute('aria-hidden', 'true');
        for (let i = 0; i < count; i++) this.snaps.append(this.doc.createElement('i'));
        this.root.append(this.snaps);
        if (this.paged && this.win.scrollY) this.win.scrollTo(this.win.scrollX, 0);
    }

    show(target) {
        if (!target) return;
        if (!this.paged) {
            target.scrollIntoView({block:'start',behavior:'instant'});
            return;
        }
        this.navigate(this.screenOf(target));
    }

    turn(next, fraction) {
        const win = this.win;
        if (this.paged) return this.navigate(this.current + (next ? 1 : -1)) ? 'page' : 'none';
        const before = win.scrollY;
        const step = win.innerHeight * (fraction || 1);
        win.scrollBy({top: step * (next ? 1 : -1), behavior:'instant'});
        if (win.scrollY === before) return 'none';
        this.showCue(before);
        return 'page';
    }

    showCue(before) {
        this.cue?.remove();
        this.win.clearTimeout(this.cueTimer);
        if (this.view._options.deviceProfile?.readingAssist === false) return;
        const { win, doc } = this;
        const edge = Math.max(0, win.scrollY > before ? before + win.innerHeight - win.scrollY : 0);
        const range = doc.createRange();
        let word;
        for (const block of this.blocks) {
            const box = block.getBoundingClientRect();
            if (box.bottom <= edge) continue;
            if (box.top >= win.innerHeight) break;
            const walker = doc.createTreeWalker(block, win.NodeFilter.SHOW_TEXT);
            for (let node; (node = walker.nextNode());) {
                range.selectNodeContents(node);
                if (range.getBoundingClientRect().bottom <= edge) continue;
                for (const match of node.data.matchAll(/\S+/gu)) {
                    range.setStart(node, match.index);
                    range.setEnd(node, match.index + match[0].length);
                    const rect = range.getClientRects()[0];
                    if (rect?.width && rect.top >= edge - 1 && rect.bottom <= win.innerHeight) {
                        word = rect;
                        break;
                    }
                }
                if (word) break;
            }
            if (word) break;
        }
        const cue = this.cue = doc.createElement('div');
        cue.className = 'motero-reading-position-cue';
        cue.setAttribute('aria-hidden', 'true');
        cue.style.cssText = 'position:fixed;pointer-events:none;z-index:9001;left:2%;right:2%;border-top:2px solid currentColor';
        cue.style.top = Math.max(0, (word?.top ?? edge) - 4) + 'px';
        if (word) {
            const ring = doc.createElement('div');
            ring.style.cssText = 'position:fixed;border-radius:50%;border:2px solid currentColor';
            Object.assign(ring.style, { left: word.left - 6 + 'px', top: word.top - 4 + 'px',
                width: word.width + 8 + 'px', height: word.height + 4 + 'px' });
            cue.append(ring);
        }
        this.root.append(cue);
        this.cueTimer = win.setTimeout(() => cue.remove(), 1000);
    }

    destroy() {
        this.cue?.remove();
        this.win.clearTimeout(this.cueTimer);
        this.win.removeEventListener('scroll', this.snap);
        this.win.removeEventListener('pointerdown', this.startSwipe, true);
        this.win.removeEventListener('pointerup', this.endSwipe);
        this.resize.disconnect();
        this.win.removeEventListener('resize', this.onResize);
        this.view.bookmarkColors.destroy();
    }
}
