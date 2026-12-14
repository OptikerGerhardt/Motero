import { BookmarkColorPicker } from '../../pdf/bookmark-color-picker';
import { bookmarkColor, bookmarkFrameAnchor, readerBookmarkCorner, BOOKMARK_FLAG_WIDTH,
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
            findBookmark: index => pdf.findBookmark(index),
            addBookmark: (index, choice) => pdf.addBookmark(index, choice),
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
        this.resize = new win.ResizeObserver(() => this.updateExtent());
        this.resize.observe(this.content);
        this.setLayout(layout);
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
        const mark = index == null ? null : this.pdf.findBookmark(index);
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

    // One snap point per screen, even for an odd final column in a spread.
    updateExtent() {
        const width = this.win.innerWidth;
        const count = this.paged && width ? Math.ceil(this.content.scrollWidth / width) : 0;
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
        const rect = target.getClientRects()[0];
        if (!rect) return;
        const width = this.win.innerWidth;
        const screen = Math.floor((this.win.scrollX + rect.left + 1) / width);
        this.win.scrollTo({top: 0, left: screen * width, behavior:'instant'});
    }

    turn(next, fraction) {
        const win = this.win;
        const before = this.paged ? win.scrollX : win.scrollY;
        const step = this.paged ? win.innerWidth : win.innerHeight * (fraction || 1);
        win.scrollBy({[this.paged ? 'left' : 'top']: step * (next ? 1 : -1), behavior:'instant'});
        return (this.paged ? win.scrollX : win.scrollY) !== before ? 'page' : 'none';
    }

    destroy() {
        this.resize.disconnect();
        this.win.removeEventListener('resize', this.onResize);
        this.view.bookmarkColors.destroy();
    }
}
