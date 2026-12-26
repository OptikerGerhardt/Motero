import { wordRange } from './mobile-word-range.mjs';
import { HoldToHighlight, HIGHLIGHT_HOLD_DELAY } from '../../pdf/hold-to-highlight.mjs';
import { showAnnotationPalette } from '../../common/mobile-annotation-palette';
import { ANNOTATION_COLORS } from '../../common/defines';

// DOM/CFI geometry with the same hold gesture and palette as PDF. Native Android
// selection stays available when selected globally. No new annotation format.
export class DOMDirectHighlight {
	constructor(view) {
		this.view = view;
		this.win = view._iframeWindow;
		this.doc = view._iframeDocument;
		this.enabled = !!view._options.directHighlight;
		this.listeners = [];
        this.navigationUps = new WeakSet();
		const adapter = {
			get _annotations() { return view._annotations; },
			get _readOnly() { return view._options.readOnly; },
            get _options() { return view._options; },
			_onSelectAnnotations: ids => view._options.onSelectAnnotations(ids),
			_onSetAnnotationPopup: value => view._options.onSetAnnotationPopup(value),
			_onUpdateAnnotations: value => view._options.onUpdateAnnotations(value),
			_onDeleteAnnotationsFromPalette: ids => view._options.onDeleteAnnotationsFromPalette?.(ids),
			_onConvertAnnotations: (ids, type) => view._options.onConvertAnnotations?.(ids, type) || [],
			_directHighlight: this,
			getClientRectForPopup: position => {
				const rect = view.toDisplayedRange(position)?.getBoundingClientRect();
				return rect ? [rect.left, rect.top, rect.right, rect.bottom] : [0, 0, 0, 0];
			},
		};
		this.host = { view: adapter, win: this.win, doc: this.doc,
			de: navigator.language.startsWith('de'), closePalette: () => this.closePalette(),
			showPalette: annotations => showAnnotationPalette.call(this.host, annotations) };
		this.gesture = new HoldToHighlight({
			canStart: (event, immediate) => this.canStart(event, immediate),
			prepare: (event, immediate) => {
                if (!immediate) return this.annotationAt(event) || this.wordAt(event);
                const range = this.wordAt(event);
                return range && { readingPenRange: range };
            },
			start: (prepared, event) => this.start(prepared, event),
			update: event => this.queueUpdate(event), finish: () => this.finish(), cancel: () => this.clear(),
			tap: (down, up) => {
				this.bypass = true;
				try {
					view._handlePointerDown(down);
                    // The capture listener owns the bookmark corner, including note widgets.
                    view._bookmarkPointer = null;
                    const annotation = this.annotationAt(down);
					if (annotation) { view._options.onSelectAnnotations([annotation.id], up); view._openAnnotationPopup(annotation); }
					else view._handlePointerUp(up);
				} finally { this.bypass = false; }
			},
		});
        this.listen('pointerdown', event => {
            if (view._penInput?.rejects?.(event)) return;
            // A second accepted contact (even on a control) cancels the tap.
            // A new down reusing the ID must not inherit an abandoned release.
            if (this.dismissPointer != null) {
                if (this.dismissPointer === event.pointerId) this.dismissPointer = null;
                this.dismissTap = null;
            }
            if (this.inControls(event)) return;
            if (this.host.palette) {
                const annotation = this.annotationAt(event);
                this.dismissTap = event.isPrimary && event.button === 0
                    ? {id:annotation?.id ?? null,x:event.clientX,y:event.clientY} : null;
                this.closePalette(); this.dismissPointer = event.pointerId;
                return;
            }
            if (view.bookmarkColors?.contains(event)) return;
            if (view.bookmarkColors?.start(event)) {
                this.gesture.reset();
                if (event.cancelable) event.preventDefault();
                // The overlay's note handlers must not receive the start of
                // the same gesture that opens the bookmark color ribbon.
                event.stopImmediatePropagation();
                return;
            }
            const annotation = this.annotationAt(event);
            this.gesture.delay = annotation?.id === this.editableNoteID ? 0 : (view.androidReading ? 150 : HIGHLIGHT_HOLD_DELAY);
            if (annotation?.id !== this.editableNoteID) this.editableNoteID = null;
            this.gesture.down(event);
		});
		this.listen('pointermove', event => {
            view.bookmarkColors?.move(event);
            const tap = this.dismissTap;
            if (tap && this.dismissPointer === event.pointerId
                && Math.hypot(event.clientX-tap.x,event.clientY-tap.y)>8) this.dismissTap = null;
            this.gesture.move(event);
        });
        this.listen('pointerup', event => {
            const picker = view.bookmarkColors;
            const cancelled = picker?.press?.cancelled;
            const recognized = picker?.press?.recognized;
            if (picker?.end(event) && (!cancelled || recognized)) {
                this.gesture.reset();
                event.preventDefault();
                event.stopImmediatePropagation();
                view._preventNextClickEvent();
                return;
            }
            // A pending hold that became a swipe belongs to the EPUB flow.
            // Keep pointerup unconsumed so page turning works when starting on text.
            const state = this.gesture.state;
            const edge = Math.min(64, this.win.innerWidth * .12);
            const edgeTap = state && !state.active && !state.moved && view._tool.type === 'pointer'
                && (event.clientX <= edge || event.clientX >= this.win.innerWidth - edge);
            if (edgeTap && !this.gesture.multitouch) {
                view.androidReading?.edgeTap(event);
                this.gesture.reset();
                this.navigationUps.add(event);
                return;
            }
            if (state?.moved && !state.active && !this.gesture.multitouch) {
                this.gesture.up(event);
                this.navigationUps.add(event);
                return;
            }
            if (this.dismissPointer === event.pointerId) {
                const tap = this.dismissTap;
                this.dismissPointer = this.dismissTap = null;
                if (tap && Math.hypot(event.clientX-tap.x,event.clientY-tap.y)<=8) {
                    const annotation = this.annotationAt(event);
                    if (tap.id === null && !annotation) {
                        view._options.onSelectAnnotations([], event);
                    }
                    else if (annotation && annotation.id === tap.id) {
                        if (view._selectedAnnotationIDs.length !== 1 || view._selectedAnnotationIDs[0] !== tap.id) {
                            view._options.onSelectAnnotations([tap.id], event);
                        }
                        view._openAnnotationPopup(annotation);
                    }
                }
                event.preventDefault(); view._preventNextClickEvent();
                return;
            }
            if (this.gesture.up(event)) { event.preventDefault(); view._preventNextClickEvent(); }
		});
		this.listen('pointercancel', event => {
            const picker = view.bookmarkColors;
            if (picker?.owns(event) && picker.press.recognized) {
                // WebView can cancel the contact as its native long-press
                // timer fires. Keep a ribbon already opened by this contact.
                picker.end(event, { keepOpen: true });
                event.stopImmediatePropagation();
                view._preventNextClickEvent();
            } else picker?.end(event);
            if (this.dismissPointer === event.pointerId) this.dismissPointer = this.dismissTap = null;
            this.gesture.interrupted(event);
        });
		this.listen('contextmenu', event => {
			if (view.bookmarkColors?.press || view.bookmarkColors?.isOpen) {
				event.preventDefault();
				event.stopImmediatePropagation();
				return;
			}
			if (this.gesture.state || Date.now() < (this.suppressUntil || 0)) event.preventDefault();
		});
		this.listen('touchstart', event => { if (event.touches.length > 1) this.gesture.reset(); });
		this.listen('touchmove', event => { if (this.gesture.active && event.cancelable) event.preventDefault(); });
		this.listen('blur', event => { if (!event.target || event.target === this.win) this.reset(); });
        this.listen('dragstart', event => { if (this.gesture.state) event.preventDefault(); });
		this.setEnabled(this.enabled);
	}

	listen(type, callback) {
		this.win.addEventListener(type, callback, { capture: true, passive: false });
		this.listeners.push([type, callback]);
	}
	inControls(event) {
		return event.composedPath().some(el => el?.matches?.('.resizer, .boox-highlight-palette, .motero-reading-progress, .motero-bookmark-picker, input, textarea, [contenteditable="true"]'));
	}
	annotationAt(event) {
		if (!this.view._annotationShadowRoot) return null;
        const id = this.view._getAnnotationsAtPoint(event.clientX, event.clientY)[0];
		return this.view._annotationsByID.get(id);
	}
    isRangeHandle(event) {
        return event.composedPath().some(el => el?.matches?.('.resizer'));
    }

    editableHighlightAt(event) {
        const annotation = this.annotationAt(event);
        return !annotation?.readOnly && ['highlight', 'underline'].includes(annotation?.type);
    }

	canStart(event, immediate = false) {
		const view = this.view;
		if (!view.initialized || view._options.readOnly || this.inControls(event) || !['pointer', 'highlight', 'underline'].includes(view._tool.type)) return false;
		const annotation = this.annotationAt(event);
		if (annotation) return !annotation.readOnly;
		return view._tool.type === 'pointer' && (immediate || this.enabled) && !event.composedPath().some(el => el?.matches?.('a[href]')); // Resolve words only after the hold delay.
	}
	wordAt(event) {
		const caret = this.view._getCaretRangeAtPoint(event.clientX, event.clientY)?.toRange();
		if (!caret || caret.startContainer.nodeType !== 3) return null;
        const range = wordRange(caret);
        if (!range) return null;
		if (!Array.from(range.getClientRects()).some(r => event.clientX >= r.left - 4 && event.clientX <= r.right + 4 && event.clientY >= r.top - 4 && event.clientY <= r.bottom + 4)) return null;
		return range;
	}
	start(prepared) {
		this.view._options.onSetAnnotationPopup(null);
		this.view._options.onSetSelectionPopup(null);
		this.win.getSelection()?.removeAllRanges();
		if (prepared.id) {
			this.editing = prepared;
			this.view._options.onSelectAnnotations([prepared.id], undefined, { touchEditing: true });
			this.view._renderAnnotations(true);
            if (prepared.type === 'note') this.editableNoteID = prepared.id;
            else this.host.showPalette([prepared]);
			return;
		}
		const view = this.view;
		const explicit = !prepared.readingPenRange && ['highlight', 'underline'].includes(view._tool.type);
		const type = prepared.readingPenRange ? 'highlight'
			: explicit ? view._tool.type : this.host.view._directHighlightType || 'highlight';
		const preferredColor = explicit ? view._tool.color : view._options.readerHighlightColor;
		const color = /^#[\da-f]{6}$/i.test(preferredColor || '') ? preferredColor : ANNOTATION_COLORS[0][1];
		this.previewStyle = { type, color };
		this.anchor = prepared.readingPenRange || prepared; this.range = this.anchor;
		this.view._options.onSelectAnnotations([]);
		this.preview();
	}
    queueUpdate(event) {
        this.pendingPoint = {clientX:event.clientX,clientY:event.clientY};
        if (this.pendingFrame == null) this.pendingFrame = this.win.requestAnimationFrame(() => {
            this.pendingFrame = null;
            const point = this.pendingPoint; this.pendingPoint = null;
            if (point && this.gesture.active) this.update(point);
        });
    }
    flushUpdate() {
        if (this.pendingFrame != null) this.win.cancelAnimationFrame(this.pendingFrame);
        this.pendingFrame = null;
        const point = this.pendingPoint; this.pendingPoint = null;
        if (point) this.update(point);
    }
    update(event) {
		if (this.editing) {
			if (this.editing.type !== 'note') return;
			const range = this.wordAt(event);
			if (!range) return;
			this.closePalette(); this.range = range;
			this.view._previewAnnotation = this.view.getAnnotationFromRange(range, 'note', this.editing.color);
			this.view._renderAnnotations(true);
			return;
		}
		if (!this.anchor) return;
		const target = this.wordAt(event);
		if (!target) return;
		const range = this.anchor.cloneRange();
		if (range.compareBoundaryPoints(Range.START_TO_START, target) > 0) range.setStart(target.startContainer, target.startOffset);
		else range.setEnd(target.endContainer, target.endOffset);
        if (this.range && range.startContainer === this.range.startContainer && range.startOffset === this.range.startOffset
                && range.endContainer === this.range.endContainer && range.endOffset === this.range.endOffset) return;
		this.range = range; this.preview();
	}
	preview() {
		const view = this.view;
		const { type, color } = this.previewStyle;
        // The text is already laid out. During a drag, display its DOM range
        // directly and map to PDF coordinates only on commit.
        if (view.androidReading) {
            this.livePreview = { type, color, range:this.range };
            // Avoid rebuilding every annotation for each new word on modern WebViews.
            if (type === 'highlight' && this.win.CSS?.highlights && this.win.Highlight && /^#[0-9a-f]{6}$/i.test(color)) {
                if (!this.previewRule) {
                    this.previewRule = this.doc.createElement('style');
                    this.previewRule.textContent = '::highlight(motero-selection){background-color:' + color + '80}';
                    this.doc.head.append(this.previewRule);
                }
                this.win.CSS.highlights.set('motero-selection', new this.win.Highlight(this.range));
                return;
            }
        }
        else view._previewAnnotation = view.getAnnotationFromRange(this.range, type, color);
		view._renderAnnotations(true);
	}
    finish() {
        this.flushUpdate();
        const view = this.view;
		if (this.editing) {
			if (this.range && this.editing.type === 'note') view._options.onUpdateAnnotations([view._updateAnnotationRange(this.editing, this.range)]);
		} else {
            if (this.livePreview) {
                const { range, type, color } = this.livePreview;
                view._previewAnnotation = view.getAnnotationFromRange(range, type, color);
                this.livePreview = null;
            }
            if (view._previewAnnotation?.text?.trim()) {
                const saved = view._options.onAddAnnotation(view._finalizeAnnotation(view._previewAnnotation));
                if (saved) this.host.showPalette([saved]);
            }
		}
		this.clear(); this.suppressUntil = Date.now() + 800;
	}
	clear() {
        if (this.previewRule) {
            this.win.CSS.highlights.delete('motero-selection');
            this.previewRule.remove();
            this.previewRule = null;
        }
        if (this.pendingFrame != null) this.win.cancelAnimationFrame(this.pendingFrame); this.pendingFrame = null; this.pendingPoint = null; this.anchor = this.range = this.editing = this.previewStyle = this.livePreview = null; this.view._previewAnnotation = null; this.view._renderAnnotations(); }
	closePalette() { const palette = this.host.palette; this.host.palette = null; palette?.remove(); }
	reset() {
        // Disarm the selection action but drain its eventual pointerup and
        // compatibility click via dismissPointer. A fresh down clears reused IDs.
        this.dismissTap = null;
        this.view.bookmarkColors?.dismiss(); this.editableNoteID = null;
        this.gesture.reset(); this.clear(); this.closePalette();
    }
	setEnabled(enabled) {
		this.enabled = !!enabled; this.reset();
		this.doc.body.classList.toggle('mobile-direct-highlight', this.enabled);
	}
	destroy() { this.reset(); for (const [type, callback] of this.listeners) this.win.removeEventListener(type, callback, true); }
}
