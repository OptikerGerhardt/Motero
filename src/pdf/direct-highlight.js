import { PDFSelectionMagnifier } from './selection-magnifier';
import { HoldToHighlight } from './hold-to-highlight.mjs';
import { getWordSelectionRanges } from './selection';
import { ANNOTATION_COLORS } from '../common/defines';


// Uses the reader's extracted PDF characters, never Android's selection handles.
export class PDFDirectHighlight {
	constructor(view) {
		this.view = view;
		this.magnifier = new PDFSelectionMagnifier(view);
		this.handledUps = new WeakSet();
		this.gesture = new HoldToHighlight({
			canStart: (event, immediate) => this.canStart(event, immediate),
			prepare: (event, immediate) => this.prepare(event, immediate),
			start: (prepared, event) => this.start(prepared, event),
			update: event => this.update(event),
			finish: () => this.finish(),
			cancel: () => this.clear(),
			tap: (down, up) => {
				if (view._chromeTapGuard?.consumeTap(down, up)) return;
				this.bypass = true;
				try {
					view._handlePointerDown(down);
					view._handlePointerUp(up);
				}
				finally {
					this.bypass = false;
				}
			},
		});
	}

	get enabled() {
		return this.view._options.platform === 'android'
			&& this.view._directHighlightEnabled
			&& !this.view._readOnly
			&& ['pointer', 'highlight', 'underline'].includes(this.view._tool.type);
	}

	quickAnnotation(event) {
		let view = this.view;
		if (view._options.platform !== 'android' || view._readOnly || !['pointer','highlight','underline'].includes(view._tool.type)) return null;
		let position = view.pointerEventToPosition(event);
		if (!position || view._getSelectableOverlay(position)) return null;
		let selected = view.getSelectedAnnotations();
		let action = selected.length === 1 && view.getSelectedAnnotationAction(selected[0], position);
		if (action && action.type !== 'drag') return null;
		return (view.getSelectableAnnotations(position) || []).find(a => !a.readOnly && !a.isExternal) || null;
	}

    isRangeHandle(event) {
        const [selected] = this.view.getSelectedAnnotations();
        const position = this.view.pointerEventToPosition(event);
        return !!(selected && position && this.view.getSelectedAnnotationAction(selected, position)?.type === 'updateAnnotationRange');
    }

    editableHighlightAt(event) {
        const annotation = this.quickAnnotation(event);
        return ['highlight', 'underline'].includes(annotation?.type);
    }

	canStart(event, immediate = false) {
		if (this.view._readOnly || (!immediate && !this.enabled && !this.quickAnnotation(event)) || !event.target.closest?.('.page')
				|| event.target.closest?.('textarea, input, [contenteditable="true"], .textAnnotation')) return false;
        let position = this.view.pointerEventToPosition(event);
        const selected = this.view.getSelectedAnnotations();
        const edit = position && selected.length === 1 && this.view.getSelectedAnnotationAction(selected[0], position);
        if (edit && ['updateAnnotationRange','resize','rotate','moveAndDrag'].includes(edit.type)) return false;
        return !!position && !this.view._getSelectableOverlay(position)
			&& (!this.view.getSelectableAnnotations(position)?.length || !!this.quickAnnotation(event));
	}

	async prepare(event, immediate = false) {
		let view = this.view;
		let position = view.pointerEventToPosition(event);
		if (!position) {
			return null;
		}
		
		let annotation = immediate ? null : this.quickAnnotation(event);
		if (annotation) return { position, annotations: [annotation] };
		await view._ensureBasicPageData(position.pageIndex);
		if (view._destroyed || (!immediate && !this.enabled)) {
			return null;
		}
		let chars = view._pdfPages[position.pageIndex]?.chars;
		let [x, y] = position.rects[0];
		let scale = view._iframeWindow.PDFViewerApplication.pdfViewer.currentScale * 96 / 72;
		let tolerance = 6 / scale;
		// A hold in the margin or in an image must not select the nearest paragraph.
		if (!chars?.some(({ rect }) => x >= rect[0] - tolerance && x <= rect[2] + tolerance
				&& y >= rect[1] - tolerance && y <= rect[3] + tolerance)) {
			return null;
		}
		let ranges = getWordSelectionRanges(view._pdfPages, position, position, { includeTrailingPunctuation: true });
		return ranges.length && !ranges[0].collapsed ? { position, ranges, immediate } : null;
	}

	start({ position, ranges, annotations, immediate }, event) {
		let view = this.view;
		view._clearPointerAction();
		view._clearPendingBackdropTap();
		view._nativeTextSelection?.clear();
		view._onSelectAnnotations([]);
		view._onSetAnnotationPopup(null);
		view._onSetSelectionPopup(null);
        if (annotations) {
            view._onSelectAnnotations(annotations.map(a => a.id), event, { touchEditing: true });
            view._onSetAnnotationPopup(null);
            view._render();
            this.quickHold = true;
			view._booxReader?.showPalette(annotations);
			return;
		}
		// Resolve once at gesture activation. Neutral mode must not inherit a
        // stale explicit tool color or the independently configured bookmark color.
        const explicit = !immediate && ['highlight', 'underline'].includes(view._tool.type);
        const validColor = color => /^#[\da-f]{6}$/i.test(color || '');
        const color = [explicit ? view._tool.color : view._options.readerHighlightColor,
            explicit ? view._directHighlightColor : null, view._tools?.highlight?.color,
            ANNOTATION_COLORS[0][1]].find(validColor);
        this.previewStyle = { type: explicit ? view._tool.type : 'highlight', color };
        this.readingPenColor = immediate ? color : null;
		this.anchor = position;
		view._selectionRanges = ranges;
		view._render();
		this.magnifier.show(event, position, ranges, this.previewStyle.color);
	}

	update(event) {
		if (this.quickHold) return;
		let view = this.view;
		let position = view.pointerEventToPosition(event);
		if (!position || !view._pdfPages[position.pageIndex]?.chars?.length) {
			return;
		}
		for (let i = Math.min(this.anchor.pageIndex, position.pageIndex);
			i <= Math.max(this.anchor.pageIndex, position.pageIndex); i++) {
			if (!view._pdfPages[i]?.chars) return;
		}
		let ranges = getWordSelectionRanges(view._pdfPages, this.anchor, position, { includeTrailingPunctuation: true });
		if (ranges.length && !ranges[0].collapsed) {
            // The lens follows every sample, but the page only changes
            // when the drag selects a different word or crosses a sheet.
            const previous = view._selectionRanges;
            const changed = ranges.length !== previous.length || ranges.some((range, i) =>
                range.position.pageIndex !== previous[i].position.pageIndex
                || range.anchorOffset !== previous[i].anchorOffset
                || range.headOffset !== previous[i].headOffset
                || range.text !== previous[i].text);
            view._selectionRanges = ranges;
            if (changed) view._render();
			this.magnifier.show(event, position, ranges, this.previewStyle.color);
		}
	}

	finish() {
		if (this.quickHold) { this.quickHold = false; this.clear(); this.suppressUntil = Date.now() + 800; return; }
		let view = this.view;
		if ((!this.enabled && !this.readingPenColor) || view._destroyed || view._readOnly) {
			this.clear();
			return;
		}
		let ranges = view._selectionRanges.filter(range => !range.collapsed)
			.sort((a, b) => a.pageIndex - b.pageIndex);
		const { type, color } = this.previewStyle;
		let created = [];
		// The annotation format supports two adjacent pages per highlight.
		while (ranges.length) {
			let group = [ranges.shift()];
			if (ranges[0]?.pageIndex === group[0].pageIndex + 1) {
				group.push(ranges.shift());
			}
			let annotation = view._getAnnotationFromSelectionRanges(group, type, color);
			if (annotation?.text?.trim()) {
				let saved = view._onAddAnnotation(annotation);
				if (saved) created.push(saved);
			}
		}
		this.clear();
		view._booxReader?.showPalette(created);
		this.suppressUntil = Date.now() + 800;
	}

	clear() {
		this.magnifier.hide(); this.pressAnnotation = null; this.quickHold = false;
		this.anchor = null; this.readingPenColor = null; this.previewStyle = null;
		this.view._selectionRanges = [];
		this.view._onSetSelectionPopup(null);
		this.view._clearPointerAction();
		this.view._render();
	}

	down(event) {
		if (this.bypass || !this.enabled && !this.quickAnnotation(event)) {
			return false;
		}
		this.pressAnnotation = this.quickAnnotation(event);
		let handled = this.gesture.down(event);
        if (this.gesture.state?.event === event) {
            const container = this.view._pageFitting?.viewer.container;
            if (container) this.gesture.state.scrollOrigin = [container.scrollLeft, container.scrollTop];
        }
		if (handled) {
			this.view._suppressCompatibilityMouseUntil = Date.now() + 1500;
			// Pen input emits a compatibility mousedown immediately, unlike finger input.
			if (event.pointerType === 'pen' && event.cancelable) event.preventDefault();
		}
		return handled;
	}

    onScroll(container) {
        const state = this.gesture.state;
        if (!state) return;
        // Scroll events are delivered asynchronously. An old layout event or a
        // subpixel correction must not cancel a newly started stationary hold.
        const origin = state.scrollOrigin;
        if (!origin || Math.abs(container.scrollLeft - origin[0]) > 1
            || Math.abs(container.scrollTop - origin[1]) > 1) this.gesture.abort();
    }

	move(event) {
		let state = this.gesture.state;
		// Existing notes/ink remain draggable: replay their original down when
		// movement starts before the long-press timer, then let native drag run.
		if (!this.bypass && this.pressAnnotation && state && !state.active
			&& Math.hypot(event.clientX-state.event.clientX,event.clientY-state.event.clientY)>this.gesture.slop) {
			this.gesture.abort(); this.pressAnnotation = null; this.bypass = true;
			try { this.view._handlePointerDown(state.event); } finally { this.bypass = false; }
			return false;
		}
		return !this.bypass && this.gesture.move(event);
	}

	up(event) {
		if (this.bypass) return false;
		if (this.handledUps.has(event)) return true;
		let handled = !this.bypass && this.gesture.up(event);
		if (handled) {
			this.handledUps.add(event);
			this.view._suppressCompatibilityMouseUntil = Date.now() + 800;
		}
		return handled;
	}

	touchStart(event) {
		if (event.touches.length > 1) {
			this.gesture.abort();
		}
	}

	touchMove(event) {
		if (event.touches.length > 1) {
			this.gesture.abort();
			return false;
		}
		if (!this.gesture.active) {
			return false;
		}
		if (event.cancelable) {
			event.preventDefault();
		}
		let touch = event.touches[0];
		if (touch) {
			this.update(touch);
		}
		return true;
	}

	contextMenu(event) {
		if (this.gesture.state || Date.now() < this.suppressUntil) {
			event.preventDefault();
			return true;
		}
		return false;
	}

	reset() {
		this.magnifier.hide(); this.pressAnnotation = null; this.quickHold = false;
		this.gesture.reset();
	}
}
