import { BOOKMARK_TAG, DEFAULT_BOOKMARK_COLOR, isReaderBookmark, bookmarkToggleOff, readerBookmarkCorner, bookmarkFlagRect } from '../common/reader-bookmark.mjs';
import { PDFViewportIndicators } from './viewport-indicators.js';
import { PDFReadingPositionCue } from './reading-position-cue.mjs';
import { BookmarkColorPicker } from './bookmark-color-picker';
import { showAnnotationPalette } from '../common/mobile-annotation-palette';
import { getSortIndex } from './selection';
import { readingUnit, unitFrame } from './reading-unit.mjs';

// Small Android-only controls use existing annotation persistence and PDF.js
// geometry. They do not add a new data format, PDF mutation, or drawing loop.
export class PDFBooxReader {
	constructor(view) {
		this.view = view;
		this.bookmarkRequests = new Map();
		this.win = view._iframeWindow;
		this.doc = this.win.document;
		this.de = (this.doc.documentElement.lang || navigator.language || '').startsWith('de');
		this.onDown = event => {
			if (this.palette?.contains(event.target)) return;
			this.entering = null;
			this.closePalette();
			if (!event.isPrimary || !event.target.closest?.('.page')) return;
			if (!this.isOverview()) {
				this.zoomOrigin = { scale: this.viewer.currentScale,
					mode: this.readingModeForScale(this.viewer.currentScale), fit: this.view._pageFitting?.snapshot() };
			}
			this.gestureScroll = {
				top: this.viewer.container.scrollTop, scale: this.viewer.currentScale,
				forward: this.captureEdge(true), backward: this.captureEdge(false),
			};
			this.win.clearTimeout(this.gestureExpiry);
		};
		this.onUp = () => {
			this.win.clearTimeout(this.gestureExpiry);
			this.gestureExpiry = this.win.setTimeout(() => this.gestureScroll = null, 1000);
		};
		this.onKey = event => { if (event.key === 'Escape') this.closePalette(); };
		this.onScale = () => {
			this.clearNavigation();
			let scale = this.viewer.currentScale;
			let fitting = this.view._pageFitting;
			// Its own scale event precedes the new applied snapshot. Remember
			// that completed state in commit(), rather than calling it manual.
			if (fitting?.applying) return;
			// Native zoom buttons and a pinch starting in the page gutter have
			// no page pointerdown. Preserve the fit before its scale listener
			// suspends it, just as a pinch starting on the page does.
			if (!this.zoomOrigin && fitting?.active && fitting.applied
					&& Math.abs(scale - fitting.applied.scale) > 0.002) {
				this.zoomOrigin = { scale: fitting.applied.scale, mode: 'pageFit', fit: fitting.snapshot() };
			}
			if (fitting?.presentation === 'peek' || this.isOverview()) {
				let origin = this.zoomOrigin || { scale: this.readingScale,
					mode: this.readingModeForScale(this.readingScale), fit: this.readingFit };
				if (origin.scale) { this.readingScale = origin.scale; this.readingMode = origin.mode; this.readingFit = origin.fit; }
			}
			else { this.readingScale = scale; this.readingMode = this.readingModeForScale(scale); this.readingFit = this.view._pageFitting?.snapshot(); }
		};
		this.onPage = () => {
			this.bookmarkColors.dismiss();
			this.closePalette();
			if (this.edge && this.view._pageNavigation?.mode === 'continuous') {
                const edge = this.edge;
                this.showEdge(edge);
                if (this.edge) return;
            }
            if (this.edge && this.edge.pageIndex !== this.viewer.currentPageNumber - 1) this.clearEdge();
            this.readingCue?.schedule();
		};
		this.doc.addEventListener('pointerdown', this.onDown, true);
		this.doc.addEventListener('pointerup', this.onUp, true);
		this.doc.addEventListener('pointercancel', this.onUp, true);
		this.doc.addEventListener('keydown', this.onKey, true);
		this.bus = this.win.PDFViewerApplication.eventBus;
		this.bus.on('scalechanging', this.onScale);
		this.bus.on('pagechanging', this.onPage);
		this.bus.on('rotationchanging', this.onScale);
		this.viewportWidth = this.viewer.container.clientWidth;
		this.onResize = () => {
			this.bookmarkColors.dismiss();
			let width = this.viewer.container.clientWidth;
			if (width !== this.viewportWidth) this.clearNavigation(true);
			else {
				// Coupled native bars change the WebView's height after scrolling.
				// The old reading edge is still the same PDF point in that case.
				this.entering = null;
				this.closePalette();
				if (this.edge) this.showEdge(this.edge);
			}
			this.viewportWidth = width;
		};
		this.win.addEventListener('resize', this.onResize);
        this.indicators = new PDFViewportIndicators(view);
        this.bookmarkColors = new BookmarkColorPicker(this);
        this.readingCue = new PDFReadingPositionCue(view);
	}

	get viewer() { return this.win.PDFViewerApplication.pdfViewer; }

	rememberReadingView() {
		this.readingScale = this.viewer.currentScale;
		this.readingMode = this.readingModeForScale(this.readingScale);
		this.readingFit = this.view._pageFitting?.snapshot();
		this.zoomOrigin = null;
	}

	readingModeForScale(scale) {
		if (this.view._pageFitting?.active && Math.abs((this.view._pageFitting.applied?.scale || 0) - scale) < 0.002) return 'pageFit';
		if (scale && Math.abs((this.view._appliedContentFit?.scale || 0) - scale) < 0.002) return 'content';
		return this.viewer.currentScaleValue === 'page-width' ? 'width' : 'manual';
	}

	isOverview(page = this.viewer.getPageView(this.viewer.currentPageNumber - 1)) {
		let v = this.viewer, c = v.container;
		if (this.view._pageFitting?.presentation === 'overview') return true;
        if (!page?.pdfPage || !(v.currentScale > 0)) return false;
		const indices = readingUnit(page.id-1,v.pagesCount || v._pages?.length || page.id,v.spreadMode);
        const rects = indices.map(i=>v.getPageView(i)?.div?.getBoundingClientRect?.()).filter(Boolean);
        const frame = rects.length === indices.length && unitFrame(rects,rects.map((_,i)=>i));
        let width = frame ? frame.right-frame.left : page.viewport.width;
        let height = frame ? frame.bottom-frame.top : page.viewport.height;
		let reading = this.readingScale || v.currentScale * (c.clientWidth - 32) / width;
		return width < c.clientWidth * 0.86 && height < c.clientHeight * 0.94
			&& v.currentScale < reading * 0.86;
	}

	handleTap(event, position) {
		let view = this.view;
		if (this.entering || view._destroyed || view._tool.type !== 'pointer') return false;
		// The outer viewer gutter is part of the touch target too. It has no PDF
		// position, so anchor such a tap to the current reading page.
		let pageIndex = position?.pageIndex ?? this.viewer.currentPageNumber - 1;
		let page = this.viewer.getPageView(pageIndex);
		if (this.isOverview(page)) {
			if (!position) return false;
			this.enterPage(pageIndex).catch(error => console.error(error));
			return true;
		}
		if (view._readOnly) return false;
        const flagPage = this.indicators.pageAtFlag(event.clientX, event.clientY);
		let bounds = this.viewer.container.getBoundingClientRect();
        // Include the inset flag on short landscape viewports as well as
        // the original upper-right shortcut region.
		if (flagPage == null && !readerBookmarkCorner(bounds, view._options.indicatorInsets, event.clientX, event.clientY)) return false;
		this.addBookmark(flagPage ?? this.bookmarkPageIndex()).catch(console.error);
		return true;
	}

	bookmarkPageIndex(event) {
        const hit = event && this.indicators.pageAtFlag(event.clientX, event.clientY);
        if (hit != null) return hit;
        return this.view._pageFitting?.centeredPageIndex() ?? this.viewer.currentPageNumber - 1;
	}

	findBookmark(pageIndex) {
		// Shared with the shortcut. Annotation order gives a stable target on pages
		// containing several bookmarks, including imported and read-only notes.
		return this.view._annotations.find(a => isReaderBookmark(a) && a.position?.pageIndex === pageIndex);
	}

	canUseBookmarkCorner(event) {
		const view = this.view, container = this.viewer.container;
		return !this.entering && !view._destroyed && !view._readOnly && view._tool.type === 'pointer'
			&& !view.action?.triggered && !view._pageFitting?.editor && !view._pageFitting?.zooming
			&& container.contains(event.target)
			&& (this.indicators.pageAtFlag(event.clientX, event.clientY) != null
                || !this.isOverview() && readerBookmarkCorner(container.getBoundingClientRect(),
                    view._options.indicatorInsets, event.clientX, event.clientY));
	}

	addBookmark(pageIndex, selection, anchor) {
		let previous = this.bookmarkRequests.get(pageIndex) || Promise.resolve();
		let request = previous.catch(() => {}).then(() => this.placeBookmark(pageIndex, selection, anchor));
		this.bookmarkRequests.set(pageIndex, request);
		return request.finally(() => {
			if (this.bookmarkRequests.get(pageIndex) === request) this.bookmarkRequests.delete(pageIndex);
		});
	}

	async placeBookmark(pageIndex, selection, anchor) {
		let view = this.view, page = this.viewer.getPageView(pageIndex);
        if (!page || view._destroyed || view._readOnly) return;
        const find = () => anchor ? anchor.find() : this.findBookmark(pageIndex);
        const existing = find();
        if (selection && existing?.id !== selection.id) return;
        if (existing) {
            if (existing.readOnly || existing.isExternal) return;
            if (selection) {
                if (existing.color.toLowerCase() !== selection.color) {
                    view._onUpdateAnnotations([{ id: existing.id, color: selection.color }]);
                }
                return existing.id;
            }
            const action = bookmarkToggleOff(existing, this.de ? 'de-DE' : navigator.language);
            if (action.delete) view._onDeleteAnnotationsFromPalette([existing.id]);
            else view._onUpdateAnnotations([{ id: existing.id, ...action.changes }]);
            return;
        }
        if (!page.pdfPage) {
            const pdfPage = await this.viewer.pdfDocument.getPage(pageIndex+1);
            if (view._destroyed) return;
            page.setPdfPage(pdfPage);
        }
        if (selection && find()) return;
        const viewport = page.pdfPage.getViewport({ scale: 1, rotation: page.viewport.rotation });
        const [left, top, right, bottom] = bookmarkFlagRect(viewport);
        const p0 = viewport.convertToPdfPoint(left, top);
        const p1 = viewport.convertToPdfPoint(right, bottom);
		let position = { pageIndex, rects: [[Math.min(p0[0], p1[0]), Math.min(p0[1], p1[1]),
			Math.max(p0[0], p1[0]), Math.max(p0[1], p1[1])]] };
        if (anchor?.position?.pageIndex === pageIndex) position = anchor.position;
        const requestedColor = selection?.color ?? view._options.bookmarkColor;
        const color = /^#[0-9a-f]{6}$/i.test(requestedColor || '') ? requestedColor : DEFAULT_BOOKMARK_COLOR;
        return view._onAddAnnotation({ type: 'note', color, position,
            pageLabel: view._getPageLabel(pageIndex, true), sortIndex: getSortIndex(view._pdfPages, position),
            tags: [{ name: BOOKMARK_TAG }],
            // The default marker is recognizable, but tag membership
            // (rather than this comment) determines bookmark identity.
            comment: 'Bookmark · ' + new Intl.DateTimeFormat(this.de ? 'de-DE' : undefined,
                { dateStyle: 'short', timeStyle: 'short' }).format(new Date()),
        })?.id;
	}

	async enterPage(pageIndex) {
        const fitting = this.view._pageFitting;
        if (fitting?.overviewGrid?.index != null) {
            fitting.overviewGrid.clear();
            fitting.presentation = 'reading';
        }
		let v = this.viewer, view = this.view;
		let restoreFit = this.readingMode === 'pageFit' && this.readingFit;
		let restoreContent = this.readingMode === 'content' && view._contentFit ;
		let request = this.entering = {};
		this.clearNavigation();
		view._cancelPendingPageTurn();
		view._onManualNavigation();
		view._history?.save(view._getHistoryLocation(), true);
		try {
			if (restoreFit) {
				let prepared = await view._pageFitting.prepare(pageIndex, restoreFit);
				if (view._destroyed || this.entering !== request) return;
				await view._pageFitting.configure(restoreFit, false);
				view._pageFitting.active = true; view._pageFitting.presentation='reading';
				if (view._pageFitting.commit(prepared, { alignTop:true,
                        navigate:()=>v.scrollPageIntoView({pageNumber:pageIndex+1}) })) return;
                    if (this.entering !== request) return;
			}
			v.scrollPageIntoView({ pageNumber: pageIndex + 1 });
			if (restoreContent) {
				await view.fitToContent({ margin: view._contentFit.margin });
			}
			else v.currentScaleValue = this.readingMode === 'width' ? 'page-width'
				: this.readingScale || 'page-width';
			await new Promise(resolve => this.win.requestAnimationFrame(() => this.win.requestAnimationFrame(resolve)));
			if (view._destroyed || this.entering !== request) return;
			let page = v.getPageView(pageIndex), c = v.container;
			// Changing the scale reflows Wrapped rows. Resolve the same target again.
			v.scrollPageIntoView({ pageNumber: pageIndex + 1 });
			if (restoreFit) {
                await view._pageFitting.apply({ alignTop: true });
            }
            else if (!restoreContent) {
				c.scrollLeft = page.div.offsetLeft + page.div.clientLeft
					+ Math.max(0, (page.div.clientWidth - c.clientWidth) / 2);
			}
			else {
				// The second scrollPageIntoView reset X; reapply this page's content fit.
				await view.fitToContent({ margin: view._contentFit.margin });
			}
			view._pageNavigation?.centerCurrentPage({force:true});
			view._updateViewStats();
		}
		finally { if (this.entering === request) this.entering = null; }
	}

	showPalette(annotations) {
        showAnnotationPalette.call(this, annotations);
        if (this.palette) {
            const annotation = annotations.filter(a => !a.readOnly && !a.isExternal).at(-1);
            this.paletteAnchor = {id:annotation.id,rect:this.view.getClientRectForPopup(annotation.position)};
        }
    }

	closePalette() { const palette = this.palette; this.palette = null; this.paletteAnchor = null; palette?.remove(); }

    edgeLimits(page) {
        const crop = this.view._pageFitting?.layout?.boxes?.[page.id - 1];
        const start = crop?.top || 0;
        const end = (page.div.clientHeight ?? page.viewport.height ?? Infinity) - (crop?.bottom || 0);
        return { start, end };
    }

    captureEdge(next) {
		const v = this.viewer, c = v.container;
        const bounds = c.getBoundingClientRect();
        const edge = bounds.top + c.clientTop + (next ? c.clientHeight : 0);
        // PDF.js can still designate the page with the largest visible area
        // as current while the reading edge already lies on the next page.
        const pages = this.view._pageNavigation?.mode === 'continuous'
            ? v._getVisiblePages().views.map(entry => entry.view)
            : [v.getPageView(v.currentPageNumber - 1)];
        for (const p of pages) {
            if (!p?.pdfPage) continue;
            const r = p.div.getBoundingClientRect();
            const y = edge - r.top - p.div.clientTop;
            const limits = this.edgeLimits(p);
            if (y < limits.start || y > limits.end) continue;
            return { pageIndex: p.id - 1, scale: v.currentScale, next, point: p.getPagePoint(0, y) };
        }
        // The viewport can end in a page gap or over a page whose PDF
        // proxy isn't ready. Resolve that document offset after scrolling.
        if (this.view._pageNavigation?.mode === 'continuous' && v.scrollMode !== 1) {
            return { scale: v.currentScale, next, offset: c.scrollTop + (next ? c.clientHeight : 0) };
        }
        return null;
    }

    resolveEdge(edge) {
        const v = this.viewer, c = v.container;
        const top = c.getBoundingClientRect().top + c.clientTop;
        const boundary = top + edge.offset - c.scrollTop;
        if (boundary < top - 1 || boundary > top + c.clientHeight + 1) return null;
        const pages = v._getVisiblePages().views.map(({view}) => view)
            .sort((a,b) => a.div.getBoundingClientRect().top - b.div.getBoundingClientRect().top);
        if (!edge.next) pages.reverse();
        for (const p of pages) {
            const start = p.div.getBoundingClientRect().top + p.div.clientTop;
            const y = boundary - start;
            const limits = this.edgeLimits(p);
            if (edge.next ? y >= limits.end : y <= limits.start) continue;
            const local = Math.max(limits.start, Math.min(limits.end, y));
            return { ...edge, pageIndex: p.id - 1, point: p.getPagePoint(0, local) };
        }
        return null;
    }

    showEdge(edge) {
		this.clearEdge();
		if (!edge || edge.scale !== this.viewer.currentScale || this.view._destroyed
                || this.view._options?.deviceProfile?.readingAssist === false) return;
        if (edge.offset != null) edge = this.resolveEdge(edge);
        if (!edge) return;
		let p = this.viewer.getPageView(edge.pageIndex), c = this.viewer.container;
		if (!p?.viewport) return;
        let [, y] = p.viewport.convertToViewportPoint(...edge.point);
		let b = c.getBoundingClientRect(), r = p.div.getBoundingClientRect();
		if (r.top + y < b.top - 1 || r.top + y > b.bottom + 1) return;
        const limits = this.edgeLimits(p);
        y = Math.max(limits.start, Math.min(y, limits.end - 2));
		let line = this.doc.createElement('div');
		line.className = 'boox-reading-edge';
		line.setAttribute('aria-hidden', 'true');
		line.style.cssText = `position:absolute;left:0;right:0;top:${y}px;border-top:2px dashed #777;opacity:0.5;z-index:20;pointer-events:none;`;
		p.div.append(line);
		this.edge = edge;
		this.edgeElement = line;
        this.readingCue?.schedule(edge);
        this.edgeExpiry = this.win.setTimeout(() => {
            if (this.edgeElement === line) this.clearEdge();
        }, 5000);
	}

	onScroll() {
		this.bookmarkColors.dismiss();
		const anchor = this.paletteAnchor;
        if (anchor) {
            // Neighbor crop layout may adjust scroll offsets while preserving
            // this annotation's screen position. Only actual movement closes it.
            const annotation = this.view._annotations.find(a => a.id === anchor.id);
            const rect = annotation && this.view.getClientRectForPopup(annotation.position);
            if (!rect || rect.some((x,i) => Math.abs(x-anchor.rect[i])>1)) this.closePalette();
            else return; // A stationary quickbar is not a reading-scroll gesture.
        }
        this.readingCue?.onScroll();
		let gesture = this.gestureScroll, v = this.viewer;
		if (!gesture || gesture.scale !== v.currentScale || Math.abs(v.container.scrollTop - gesture.top) < 3) return;
		let edge = v.container.scrollTop > gesture.top ? gesture.forward : gesture.backward;
		this.win.clearTimeout(this.scrollSettled);
		this.scrollSettled = this.win.setTimeout(() => {
			if (edge && (this.view._pageNavigation?.mode === 'continuous'
                || edge.pageIndex === v.currentPageNumber - 1)) this.showEdge(edge);
			else this.clearEdge();
			this.gestureScroll = null;
		}, 160);
	}

	clearEdge() {
        this.win.clearTimeout(this.edgeExpiry);
        this.edgeExpiry = null;
        this.edgeElement?.remove(); this.edgeElement = null; this.edge = null;
    }

	clearNavigation(cancelEntry = false) {
		if (cancelEntry) this.entering = null;
		this.bookmarkColors?.dismiss();
		this.closePalette(); this.clearEdge(); this.gestureScroll = null;
        this.readingCue?.clear();
		this.win.clearTimeout(this.scrollSettled);
	}

	scheduleIndicators() { this.indicators?.schedule(); }

	destroy() {
        this.bookmarkColors.destroy();
        this.indicators?.destroy();
		this.clearNavigation(); this.win.clearTimeout(this.gestureExpiry);
		this.doc.removeEventListener('pointerdown', this.onDown, true);
		this.doc.removeEventListener('pointerup', this.onUp, true);
		this.doc.removeEventListener('pointercancel', this.onUp, true);
		this.doc.removeEventListener('keydown', this.onKey, true);
		this.bus.off('scalechanging', this.onScale);
		this.bus.off('pagechanging', this.onPage);
		this.bus.off('rotationchanging', this.onScale);
		this.win.removeEventListener('resize', this.onResize);
	}
}
