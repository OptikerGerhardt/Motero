import { readingUnit } from './reading-unit.mjs';

function setStyles(element, styles) {
    for (const [key,value] of Object.entries(styles)) if (element.style[key] !== value) element.style[key] = value;
}
// Keep the original full-size PDF coordinate plane. Only page positions and the
// visible frame change; selection, annotation rectangles and PDF.js stay intact.
export function layoutReadingPages(pages, { width, height, mode, gap = 8, spreadMode = 0, sidePadding = 0, pageGap = gap, pack = false }) {
    const units = [];
    for (let i = 0; i < pages.length;) {
        const indices = readingUnit(i, pages.length, spreadMode), group = indices.map(i => pages[i]);
        units.push({pages:group, width:group.reduce((w,p)=>w+p.width,0)+gap*(group.length-1),
            height:Math.max(...group.map(p=>p.height))});
        i = indices.at(-1)+1;
    }
    if (pack && mode === 1) {
        const columns = [];
        let column = {units:[], width:0, height:0};
        for (const unit of units) {
            if (column.units.length && column.height + pageGap + unit.height > height) {
                columns.push(column);
                column = {units:[], width:0, height:0};
            }
            column.height += unit.height + (column.units.length ? pageGap : 0);
            column.width = Math.max(column.width, unit.width);
            column.units.push(unit);
        }
        if (column.units.length) columns.push(column);

        const totalHeight = Math.max(height, ...columns.map(column => column.height));
        const boxes = [];
        let x = Math.max(0, (width - (columns[0]?.width ?? width)) / 2);
        for (const column of columns) {
            let y = (totalHeight - column.height) / 2;
            for (const unit of column.units) {
                let left = x + (column.width - unit.width) / 2;
                for (const page of unit.pages) {
                    boxes.push({...page, x:left, y:y + (unit.height - page.height) / 2});
                    left += page.width + gap;
                }
                y += unit.height + pageGap;
            }
            x += column.width + pageGap;
        }
        const trail = Math.max(0, (width - (columns.at(-1)?.width ?? width)) / 2);
        return {boxes, width:Math.max(width, x - pageGap + trail), height:totalHeight};
    }
    const wrapRows = mode === 2 || (pack && mode === 0);
    const rows = []; let row = {pages:[],width:0,height:0};
    for (const unit of units) {
        if (row.pages.length && ((mode === 0 && !pack) || (wrapRows && row.width + pageGap + unit.width > width))) {
            rows.push(row); row = {pages:[],width:0,height:0};
        }
        if (row.pages.length) row.width += pageGap;
        row.pages.push(...unit.pages); row.width += unit.width; row.height = Math.max(row.height,unit.height);
    }
    if (row.pages.length) rows.push(row);
    const lead = mode === 1 ? Math.max(sidePadding,(width-(units[0]?.width || width))/2) : sidePadding;
    const trail = mode === 1 ? Math.max(sidePadding,(width-(units.at(-1)?.width || width))/2) : sidePadding;
    // Wrapped rows can contain several pages. Leave room to center their outer pages.
    const wrappedPadding = mode === 2 && rows.some(row => row.pages.length > 1) ? width : 0;
    const totalWidth = Math.max(width, ...rows.map(r=>r.width + lead + trail + wrappedPadding)), boxes = [];
    let y = rows.length ? Math.max(0,(height-rows[0].height)/2) : 0;
    for (const row of rows) {
        let x = mode === 1 ? lead : (totalWidth-row.width)/2;
        for (let i=0;i<row.pages.length;i++) {
            const page=row.pages[i];
            boxes.push({...page,x,y:y+(row.height-page.height)/2});
            const sameUnit=i+1<row.pages.length && readingUnit(page.index,pages.length,spreadMode).includes(row.pages[i+1].index);
            x += page.width+(sameUnit?gap:pageGap);
        }
        y += row.height+pageGap;
    }
    return {boxes,width:totalWidth,height:Math.max(height,y-pageGap+Math.max(0,(height-(rows.at(-1)?.height||height))/2))};
}

export class CroppedPageLayout {
	constructor(fitting) {
		this.fitting = fitting;
		this.viewer = fitting.viewer;
		this.originalVisible = this.viewer._getVisiblePages;
		this.visible = () => this.boxes ? this.getVisiblePages() : this.originalVisible.call(this.viewer);
		this.viewer._getVisiblePages = this.visible;
		this.saved = new Map();
        this.frames = new Map();
		this.originalScroll = this.viewer.scrollPageIntoView;
		this.scroll = options => {
			if (!this.boxes) return this.originalScroll.call(this.viewer, options);
			const v = this.viewer, c = v.container, box = this.boxes[options.pageNumber - 1];
			if (!box) return;
			v._setCurrentPageNumber(options.pageNumber, false);
			const page = v.getPageView(box.index);
			let x = box.x + box.width / 2, y = box.y + Math.min(box.height, c.clientHeight) / 2;
			const dest = options.destArray;
			if (dest?.[1]?.name === 'XYZ') {
				const point = page.viewport.convertToViewportPoint(dest[2] ?? page.pdfPage.view[0], dest[3] ?? page.pdfPage.view[3]);
				x = box.x - box.left + point[0] + c.clientWidth / 2;
				y = box.y - box.top + point[1] + c.clientHeight / 2;
			}
			c.scrollLeft = Math.max(0, x - c.clientWidth / 2);
			c.scrollTop = Math.max(0, y - c.clientHeight / 2);
		};
		this.viewer.scrollPageIntoView = this.scroll;
	}
	apply(preparedPages, { preservePosition = false } = {}) {
        const v = this.viewer, c = v.container, host = v.viewer;
        const continuous = this.fitting.view?._pageNavigation?.mode === 'continuous';
        const signature = [this.fitting.layoutEpoch, c.clientWidth, c.clientHeight,
            v.currentScale, v.pagesRotation, v.scrollMode, v.spreadMode, this.fitting.options.margin, !!this.fitting.columnLayout,
            continuous];
        // PDF.js replaces PageViewport when a page's real dimensions or scale
        // changes. Reuse the entire layout only while both frames and viewports
        // are unchanged; scrolling alone does not require rebuilding all pages.
        if (this.boxes && Number.isFinite(signature[0]) && this.lastSignature
            && signature.every((n,i) => n === this.lastSignature[i])
            && v._pages.length === this.lastViewports.length
            && v._pages.every((page,i) => page.viewport === this.lastViewports[i])) return false;
        host.classList?.add('motero-cropped-layout');
        this.lastSignature = signature;
        this.lastViewports = v._pages.map(page => page.viewport);
        this.rebuildCount = (this.rebuildCount || 0) + 1;
		const previousBox = preservePosition && this.boxes?.[v.currentPageNumber - 1];
        const pack = continuous && !this.fitting.columnLayout;
        const verticalContinuous = v.scrollMode === 0 && continuous;
        const before = previousBox && {left:verticalContinuous ? this.width / 2 : previousBox.x - previousBox.left,
            top:previousBox.y-previousBox.top,
            scrollLeft:c.scrollLeft,scrollTop:c.scrollTop};
		if (!this.hostBefore) {
			this.hostBefore = {};
			for (let key of ['position', 'width', 'height', 'overflow', 'padding', 'margin']) this.hostBefore[key] = host.style[key];
		}
		const pad = this.fitting.options.margin * Math.min(c.clientWidth, c.clientHeight);
		for (const [index, prepared] of preparedPages) {
			const page = v.getPageView(index);
			if (page && !page.pdfPage && prepared.pdfPage) page.setPdfPage(prepared.pdfPage);
		}
		const pages = v._pages.map((page, index) => {
			const prepared = preparedPages.get(index);
			const bounds = prepared?.fit.bounds || this.fitting.estimatedBounds(index);
			const w = page.viewport.width, h = page.viewport.height;
            if (prepared?.blankFrame) {
                const width = prepared.blankFrame.width * v.currentScale + 2*pad;
                const height = prepared.blankFrame.height * v.currentScale + 2*pad;
                return {index,width,height,left:(w-width)/2,top:(h-height)/2,right:(w-width)/2,bottom:(h-height)/2,ready:true};
            }
			const left = Math.max(0, bounds[0] * w - pad), top = Math.max(0, bounds[1] * h - pad);
			const right = Math.min(w, bounds[2] * w + pad), bottom = Math.min(h, bounds[3] * h + pad);
			return { index, width: right - left, height: bottom - top, left, top, right: w - right, bottom: h - bottom, ready: !!prepared };
		});
        const result = layoutReadingPages(pages, { width: c.clientWidth, height: c.clientHeight, mode: v.scrollMode, pack, spreadMode:v.spreadMode, pageGap:continuous ? 16 : 8, sidePadding:this.fitting.columnLayout ? c.clientWidth/2 : 0 });
		setStyles(host, { position: 'relative', width: result.width + 'px', height: result.height + 'px', overflow: 'clip', padding: '0', margin: '0' });
        let changed = !this.boxes || result.width !== this.width || result.height !== this.height;
        const ready = new Set(result.boxes.filter(box=>box.ready).map(box=>box.index));
        for (const [index,frame] of this.frames) if (!ready.has(index)) { frame.remove(); this.frames.delete(index); }
        if (host.ownerDocument) for (const box of result.boxes) {
            if (!box.ready) continue;
            let frame = this.frames.get(box.index);
            if (!frame) {
                frame = host.ownerDocument.createElement('div');
                frame.className = 'motero-page-frame'; frame.dataset.pageIndex = String(box.index);
                frame.setAttribute('aria-hidden','true');
                frame.style.cssText = 'position:absolute;pointer-events:none;box-sizing:border-box;border:1px solid #8886;box-shadow:0 2px 7px #0005,0 0 1px #8888;background:transparent';
                host.append(frame); this.frames.set(box.index,frame);
            }
            const jump = this.fitting.view?._pageNavigation?.single;
            const unit = readingUnit(v.currentPageNumber-1,v._pages.length,v.spreadMode);
            setStyles(frame,{left:box.x+'px',top:box.y+'px',width:box.width+'px',height:box.height+'px',visibility:box.ready && (!jump || unit.includes(box.index))?'':'hidden'});
        }
		for (const box of result.boxes) {
            const old=this.boxes?.[box.index];
            if (old && ['x','y','left','top','right','bottom','width','height','ready'].every(k=>old[k]===box[k])) continue;
            changed=true;
			const d = v.getPageView(box.index).div;
			if (!this.saved.has(d)) {
				const before = {};
				for (let key of ['position', 'left', 'top', 'margin', 'clipPath', 'translate', 'visibility', 'border']) before[key] = d.style[key];
				this.saved.set(d, before);
			}
			setStyles(d, { position: 'absolute', left: (box.x - box.left) + 'px', top: (box.y - box.top) + 'px',
				margin: '0', border: '0', translate: 'none', visibility: box.ready ? '' : 'hidden',
				clipPath: `inset(${box.top}px ${box.right}px ${box.bottom}px ${box.left}px)` });
		}
		host.scrollLeft = host.scrollTop = 0;
		this.boxes = result.boxes; this.width=result.width; this.height=result.height;
		if (before) {
			const after=this.boxes[v.currentPageNumber-1];
            // Changing the host extent may already clamp the live scroll value.
            // Restore from the pre-layout snapshot, not that clamped value.
            const left = verticalContinuous ? result.width / 2 : after.x - after.left;
            c.scrollLeft = before.scrollLeft + left - before.left;
            c.scrollTop = before.scrollTop + after.y-after.top-before.top;
		}
        return changed;
	}
	getVisiblePages() {
		const v = this.viewer, c = v.container;
		const left = c.scrollLeft, top = c.scrollTop, right = left + c.clientWidth, bottom = top + c.clientHeight;
		const views = [], ids = new Set();
		// Layout data is small (no canvases) and also covers pages not rendered yet.
		for (const box of this.boxes) {
			const r = box.x + box.width, b = box.y + box.height;
			if (box.x >= right || r <= left || box.y >= bottom || b <= top) continue;
			const minX = Math.max(left, box.x), minY = Math.max(top, box.y), maxX = Math.min(right, r), maxY = Math.min(bottom, b);
			const view = v.getPageView(box.index);
			const x = box.x - box.left, y = box.y - box.top;
			views.push({ id: view.id, view, x, y,
				percent: Math.min(100, Math.round(100 * (maxX - minX) * (maxY - minY) / (box.width * box.height))),
				widthPercent: Math.min(100, Math.round(100 * (maxX - minX) / box.width)),
				visibleArea: { minX: minX - x, minY: minY - y, maxX: maxX - x, maxY: maxY - y } });
			ids.add(view.id);
		}
		const first = views[0], last = views.at(-1);
		views.sort((a, b) => b.percent - a.percent || a.id - b.id);
		return { first, last, views, ids };
	}
	clear() {
        this.viewer.viewer.classList?.remove('motero-cropped-layout');
		this.boxes = null;
        for (const frame of this.frames.values()) frame.remove();
        this.frames.clear();
		for (const [element, before] of this.saved) Object.assign(element.style, before);
		this.saved.clear();
		if (this.hostBefore) Object.assign(this.viewer.viewer.style, this.hostBefore);
		this.hostBefore = null;
	}
	destroy() {
		this.clear();
		if (this.viewer._getVisiblePages === this.visible) this.viewer._getVisiblePages = this.originalVisible;
		if (this.viewer.scrollPageIntoView === this.scroll) this.viewer.scrollPageIntoView = this.originalScroll;
	}
}
