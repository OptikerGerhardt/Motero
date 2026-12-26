// PDF.js exposes the full (rotated) paper during a peek. Use the largest
// known dimensions so mixed sizes can share a grid without clipping.
export function overviewLevels(width, height, paperWidth, paperHeight, count) {
    const choices = [];
    for (let columns = 1; columns <= 6; columns++) {
        for (let rows = 1; rows <= 6; rows++) {
            const cells = columns * rows;
            if (cells < 2 || cells > 24) continue;
            const scale = Math.min((Math.floor((width - 12) / columns) - 4) / paperWidth,
                (Math.floor((height - 12) / rows) - 5) / paperHeight);
            const x = Math.ceil(paperWidth * scale - 1e-7) + 4;
            const y = Math.ceil(paperHeight * scale - 1e-7) + 5;
            if (scale >= .1 && Number.isFinite(scale)) {
                choices.push({ columns, rows, x, y, scale, pages: Math.min(count, cells) });
            }
        }
    }
    choices.sort((a,b) => b.scale - a.scale || b.pages - a.pages);
    const levels = [];
    let pages = 1;
    for (const choice of choices) {
        if (choice.pages <= pages) continue;
        levels.push(choice);
        pages = choice.pages;
    }
    return levels;
}

const distance = ([a,b]) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);

export class PDFOverviewGrid {
    constructor(fit) {
        this.fit = fit;
        this.viewer = fit.viewer;
        this.move = event => {
            if (!this.pinch || event.touches.length !== 2 || fit.inkActive() || fit.editor) return;
            const ratio = distance(event.touches) / this.pinch.distance;
            if (!this.pinch.claimed && ratio > 1) {
                this.pinch = null; // Detail zoom stays with PDF.js.
                return;
            }
            this.pinch.claimed = true;
            event.preventDefault();
            event.stopImmediatePropagation();
            const step = Math.floor(Math.log(Math.max(.01, ratio)) / Math.log(.76) + .65);
            const index = Math.min(this.levels.length - 1, this.pinch.index + step);
            if (index >= 0 && index !== this.index) this.show(index);
            else if (index < 0 && this.index != null) {
                this.pinch.restore = true;
            }
            if (index >= 0) this.pinch.restore = false;
        };
        fit.win.addEventListener('touchmove', this.move, {capture:true, passive:false});
    }

    begin(touches) {
        const v = this.viewer, c = v.container;
        this.pinch = null;
        if (touches.length !== 2 || this.fit.editor || v.spreadMode || !v.viewer.classList
                || !distance(touches) || !v.pagesCount || this.fit.peekStartIndex == null) return;
        // Outside a fitted view, keep free zoom while both dimensions
        // exceed the viewport (detail inspection).
        const paper = v.getPageView(this.fit.peekStartIndex)?.viewport;
        if (!paper || (!this.fit.zooming && paper.width > c.clientWidth + 2
                && paper.height > c.clientHeight + 2)) return;
        if (this.index == null) {
            let width = 0, height = 0;
            for (const p of v._pages) {
                width = Math.max(width, p.viewport.width / v.currentScale);
                height = Math.max(height, p.viewport.height / v.currentScale);
            }
            const safe = this.fit.view._options.indicatorInsets || {};
            const bounds = c.getBoundingClientRect();
            const top = Math.max(0, (safe.top || 0) - bounds.top);
            const left = Math.max(0, (safe.left || 0) - bounds.left);
            const right = Math.max(0, (safe.right || 0) - (this.fit.win.innerWidth - bounds.right));
            this.area = {left, top, right, width:c.clientWidth-left-right, height:c.clientHeight-top};
            this.levels = overviewLevels(this.area.width, this.area.height, width, height, v.pagesCount)
                .filter(level => level.scale < v.currentScale);
            this.origin = this.fit.peekStartIndex;
        }
        else {
            const r = v.getPageView(this.origin).div.getBoundingClientRect();
            const b = c.getBoundingClientRect();
            if (r.right <= b.left || r.left >= b.right || r.bottom <= b.top || r.top >= b.bottom) {
                v.getPageView(this.origin).div.classList.remove('motero-grid-origin');
                this.origin = this.fit.centeredPageIndex();
                v.getPageView(this.origin).div.classList.add('motero-grid-origin');
            }
        }
        this.pinch = {distance:distance(touches), index:this.index ?? -1, claimed:this.index != null};
    }

    show(index) {
        const v = this.viewer, host = v.viewer;
        const {columns, rows, x, y, scale, pages} = this.levels[index];
        const horizontal = v.scrollMode === 1;
        const lanes = horizontal ? rows : columns;
        const col = Math.floor((columns - 1) / 2), row = Math.floor(rows / 2);
        const anchor = horizontal ? col * rows + row : row * columns + col;
        const start = Math.max(0, Math.min(v.pagesCount - pages, this.origin - anchor));
        const offset = (lanes - start % lanes) % lanes;
        this.line = (start + offset) / lanes;
        if (!this.fit.zooming) {
            this.fit.gestureOrigin = { scale:v.currentScale, presentation:this.fit.presentation };
            this.fit.presentation = 'peek';
            this.fit.zooming = true;
        }
        this.index = index;
        this.fit.overviewZoomIndex = this.origin;
        // Shrink the scrollport as well as the tracks so adjacent rows cannot peek in.
        const area = this.area;
        const dx = (area.width - columns*x)/2, dy = (area.height - rows*y)/2;
        if (this.margin == null) this.margin = v.container.style.margin;
        v.container.style.margin = [area.top+dy, area.right+dx, dy, area.left+dx].map(n => n+'px').join(' ');
        host.classList.add('motero-pdf-grid');
        host.style.setProperty('--motero-columns', horizontal ? 'none' : 'repeat(' + columns + ',' + x + 'px)');
        host.style.setProperty('--motero-rows', horizontal ? 'repeat(' + rows + ',' + y + 'px)' : 'none');
        host.style.setProperty('--motero-flow', horizontal ? 'column' : 'row');
        host.style.setProperty('--motero-x', x + 'px');
        host.style.setProperty('--motero-y', y + 'px');
        host.style.setProperty('--motero-first', horizontal ? (offset + 1) + '/1' : '1/' + (offset + 1));
        v.getPageView(this.origin).div.classList.add('motero-grid-origin');
        v.currentScale = scale;
        this.align();
    }

    align() {
        const {x,y} = this.levels[this.index];
        const v = this.viewer, horizontal = v.scrollMode === 1;
        v.container.scrollLeft = horizontal ? this.line * x : 0;
        v.container.scrollTop = horizontal ? 0 : this.line * y;
    }

    clear() {
        this.pinch = null;
        if (this.index == null) return;
        const host = this.viewer.viewer;
        this.viewer.container.style.margin = this.margin;
        this.margin = null;
        host.classList.remove('motero-pdf-grid');
        this.viewer.getPageView(this.origin)?.div.classList.remove('motero-grid-origin');
        for (const key of ['columns','rows','flow','x','y','first']) host.style.removeProperty('--motero-' + key);
        this.index = null;
    }
}
