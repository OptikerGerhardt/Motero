import '../pdfjs/compatibility.js';
import { navigateReaderAnnotation } from './common/reader-annotation-navigation.mjs';
import View from './common/view';
import { ReadingProgress } from './common/reading-progress.mjs';
import { isHardwareReadingUnitRendered, navigateWithHardwareButton } from './pdf/hardware-navigation.mjs';
import { createAnnotationSelectionHandler } from './common/annotation-selection-handler.mjs';
import { isReaderBookmark } from './common/reader-bookmark.mjs';

var port;

function sendToPort(handlerName, message) {
	const obj = {
		handlerName: handlerName,
		message: message,
	};
	port.postMessage(JSON.stringify(obj));
}

onmessage = function (e) {
	if (e.data == 'initPort') {
		port = e.ports[0];
		// Notify when iframe and port are loaded
		postMessage('onInitialized');
	}
};

function postMessage(event, params = {}) {
	sendToPort("textHandler", { event, params });
}

function log(data) {
	sendToPort("logHandler", data);
}

function base64ToBytes(base64) {
	const text = atob(base64);
	const length = text.length;
	const bytes = new Uint8Array(length);
	for (let i = 0; i < length; i++) {
		bytes[i] = text.charCodeAt(i);
	}
	return bytes;
}

function decodeBase64(base64) {
	const decoder = new TextDecoder();
	return decoder.decode(base64ToBytes(base64));
}

let edgeListeners;
let edgeFrame;
let lastEdgeState;
let editPointer;
let cancelledEdgeGesture = false;
let edgeView;

function updateReaderEdgeState(cancelled = false) {
    cancelledEdgeGesture ||= cancelled;
    if (edgeFrame != null) return;
    edgeFrame = requestAnimationFrame(() => {
        edgeFrame = null;
        const view = window._view?._activeView;
        const win = view?._iframeWindow;
        if (!win?.innerHeight || !view._iframe) return;
        const doc = win.document;
        const overlay = view._annotationShadowRoot || doc;
        const frame = view._iframe.getBoundingClientRect();
        const active = !!editPointer && (view.action?.type === 'updateAnnotationRange'
            || !!view._resizingAnnotationID || !!view._directHighlight?.gesture.active);
        if (active) editPointer.editing = true;
        const grips = [...overlay.querySelectorAll('[data-reader-range-grip], .resizer')]
            .filter(node => win.getComputedStyle(node).visibility !== 'hidden')
            .map(node => node.getBoundingClientRect())
            .filter(r => r.bottom > 0 && r.top < win.innerHeight
                && r.right >= -16 && r.left <= win.innerWidth + 16
                && (r.left < 48 || r.right > win.innerWidth - 48))
            .map(r => ({
                x: Math.round(frame.left + (r.left + r.right) / 2),
                y: Math.round(frame.top + (r.top + r.bottom) / 2),
            }));
        const state = { grips, active, cancelled: cancelledEdgeGesture,
            y: active ? Math.round(frame.top + editPointer.y) : null,
            width: window.innerWidth, height: window.innerHeight };
        cancelledEdgeGesture = false;
        const key = JSON.stringify(state);
        if (key !== lastEdgeState) {
            lastEdgeState = key;
            postMessage('onReaderEdgeState', state);
        }
    });
}

function installReaderEdgeEvents(view) {
    if (edgeView === view) return;
    edgeView = view;
    editPointer = null;
    edgeListeners?.abort();
    edgeListeners = new AbortController();
    const win = view?._iframeWindow;
    if (!win) return;
    const options = {capture:true, passive:true, signal:edgeListeners.signal};
    win.addEventListener('pointerdown', event => {
        if (!event.isPrimary || !['touch','pen'].includes(event.pointerType)) return;
        editPointer = {id:event.pointerId, y:event.clientY, editing:false,
            edge:event.clientX < 32 || event.clientX > win.innerWidth - 32};
        updateReaderEdgeState();
    }, options);
    win.addEventListener('pointermove', event => {
        if (editPointer?.id !== event.pointerId) return;
        editPointer.y = event.clientY;
        updateReaderEdgeState();
    }, options);
    for (const type of ['pointerup', 'pointercancel']) win.addEventListener(type, event => {
        if (editPointer?.id !== event.pointerId) return;
        const cancelled = type === 'pointercancel' && editPointer.editing
            && (editPointer.edge || event.clientX < 32 || event.clientX > win.innerWidth - 32);
        editPointer = null;
        updateReaderEdgeState(cancelled);
    }, options);
    win.addEventListener('scroll', () => updateReaderEdgeState(), options);
}

window.createView = (encodedOptions) => {
    edgeListeners?.abort();
    if (edgeFrame != null) cancelAnimationFrame(edgeFrame);
    edgeFrame = null;
    editPointer = null;
    edgeView = null;
    cancelledEdgeGesture = false;
    lastEdgeState = null;
	window._readingProgress?.destroy();
	const options = JSON.parse(decodeBase64(encodedOptions));
	log("Create " + options.type + " view");
	log("Loaded " + options.annotations.length + " annotations");
	let handleAnnotationSelection = createAnnotationSelectionHandler({
		select: ids => window._view.selectAnnotations(ids),
		notify: (ids, selectionOptions) => {
			postMessage('onSelectAnnotations', { ids, ...selectionOptions });
		},
		defer: callback => requestAnimationFrame(callback),
		getSelectedIDs: () => window._view.getSelectedAnnotationIDs(),
	});

	let url = new URL(options.url).toString();
	delete options.url;
	let lastEpubProgressMarkers;
	window._view = new View({
		...options,
		platform: 'android',
		container: document.getElementById('view'),
		penActive: false,
		data: { url },
		onInitialized: () => {
			if (options.deviceProfile?.protectReaderEdges) installReaderEdgeEvents(window._view?._activeView);
            observePageGestures(window._view);
            postMessage('onViewContentInitialized');
		},
        onChangeHistory: ({ undoSteps, redoSteps }) => postMessage('onHistoryChanged', { canUndo: undoSteps.length > 0, canRedo: redoSteps.length > 0 }),
		onSaveAnnotations: (annotations, {history = false} = {}) => {
			postMessage('onSaveAnnotations', { annotations, history });

			// Select a just-created note annotation. Match by dateCreated to avoid
			// re-selecting an existing note whose pending edit landed in the same batch.
			// Skip while a text annotation is being inline-edited — stealing the selection
			// here would delete the still-empty annotation under the focused editor
			let newNote = annotations.find(x => x.type === 'note' && x.dateCreated === x.dateModified);
			if (newNote && !isReaderBookmark(newNote)
					&& !window._view.getFocusedTextAnnotationID()) {
				window._view.selectAnnotations([newNote.id]);
			}
		},
		onSetOutline: (outline) => {
			postMessage('onSetOutline', { outline });
		},
		onRequestPassword: () => {
			postMessage('onRequestPassword');
		},
		onInitThumbnails: (thumbnails) => {
			postMessage('onInitThumbnails', { thumbnails });
		},
		onRenderThumbnail: (thumbnail) => {
			postMessage('onRenderThumbnail', { thumbnail });
		},
		onRenderAnnotationImage: ({ id, image }) => {
			postMessage('onRenderAnnotationImage', { id, image });
		},
		onSetPageLabels: (pageLabels) => {
			postMessage('onSetPageLabels', { pageLabels });
		},
		onDeleteAnnotations: (ids) => {
			if (ids.length) {
				postMessage('onDeleteAnnotations', { ids });
			}
		},
		onSelectAnnotations: (ids, _event, options = {}) => {
			handleAnnotationSelection(ids, options);
		},
		onSetSelectionPopup: (params) => {
			postMessage('onSetSelectionPopup', params);
		},
		onSetAnnotationPopup: (params) => {
			postMessage('onSetAnnotationPopup', params);
		},
		onOpenLink: (url) => {
			postMessage('onOpenLink', { url });
		},
		onFindResult: (result) => {
			postMessage('onFindResult', result);
		},
		onChangeViewState: (state) => {
			postMessage('onChangeViewState', { state });
		},
		onChangeViewStats: (stats) => {
            const { epubProgressMarkers, ...currentStats } = stats;
            if (epubProgressMarkers !== lastEpubProgressMarkers) {
                lastEpubProgressMarkers = epubProgressMarkers;
                currentStats.epubProgressMarkers = epubProgressMarkers;
            }
			postMessage('onChangeViewStats', { stats: currentStats });
		},
		onBackdropTap: event => {
            if (window._view?._activeView?.androidReading?.edgeTap(event)) return;
			if (event?.pointerType === 'pen' && !window._view?._options.readerChromeVisible) return;
			postMessage('onBackdropTap');
		},
		onDismissReaderChrome: () => postMessage('onDismissReaderChrome'),
		onEdgePageTurnTap: () => {
			postMessage('onEdgePageTurnTap');
		},
		onManualCropChanged: (params) => postMessage('onManualCropChanged', params),
		onCropEditorChanged: (open) => postMessage('onCropEditorChanged', { open }),
        onCropEditorState: params => postMessage('onCropEditorState', params),
        onReaderGripsChanged: options.deviceProfile?.protectReaderEdges ? () => {
            installReaderEdgeEvents(window._view?._activeView);
            updateReaderEdgeState();
        } : undefined,
        onReadingSurfaceChanged: () => {
            postMessage('onPenControlsVisible', {visible:false});
            if (window._view?._deviceProfile?.protectReaderEdges) installReaderEdgeEvents(window._view._activeView);
        },
        onBookmarkColorsOpen: open => postMessage('onBookmarkColorsOpen', { open }),
        onBookmarkColorChosen: (id, color) => postMessage('onBookmarkColorChosen', { id, color }),
	});
    if (options.type === 'epub') {
        const created = window._view;
        created._view.initializedPromise.then(() => {
            if (window._view !== created || created._view._disposed) return;
            window._readingProgress = new ReadingProgress(created._view._iframeDocument,
                () => postMessage('onCycleEpubProgress'), () => created._view._options.isPointerPen());
            window.setReaderProgress(created._options.readingProgress || {visible:false});
        });
    }
};

window.setContainerInsets = (options) => {
	log("Set container insets: " + JSON.stringify(options));
	const style = document.documentElement.style;
	style.setProperty('--safe-area-inset-top', (options.top || 0) + 'px');
	style.setProperty('--safe-area-inset-right', (options.right || 0) + 'px');
	style.setProperty('--safe-area-inset-bottom', (options.bottom || 0) + 'px');
	style.setProperty('--safe-area-inset-left', (options.left || 0) + 'px');
};

window.fitToContent = (options) => {
	log("Fit to content: " + JSON.stringify(options));
	window._view.fitToContent(options);
};

window.fitToWidth = () => window._view.fitToWidth();
window.setPageFitting = (options, apply = true) => window._view.setPageFitting(options, apply);
window.beginManualCrop = options => window._view?._activeView?._pageFitting?.openCropEditor(options);
window.cropEditorAction = options => window._view?._activeView?._pageFitting?.editor?.action(options);
window.dismissBookmarkColors = () => {
    const view = window._view?._activeView;
    (view?._booxReader?.bookmarkColors ?? view?.bookmarkColors)?.dismiss(true);
};
window.navigateEpubScreenPage = page => !!window._view?._activeView?.navigateScreenPage?.(page);
window.navigateEpubProgressMarker = marker => {
    const view = window._view?._activeView;
    return !!view?.navigateProgressMarker?.(marker.kind, marker.id, marker.locator);
};
window.focusReaderAnnotation = async id => {
    const reader = window._view, view = reader?._activeView;
    const annotation = view?._annotations?.find(a => a.id === id);
    if (!annotation) return false;
    reader.selectAnnotations([]);
    view._options.onSetAnnotationPopup?.(null);
    const completed = await navigateReaderAnnotation(view, annotation);
    if (!completed || reader !== window._view) return false;
    reader.setReaderChromeVisible(false);
    return true;
};
// Retain the original bridge alias for callers using the bookmark shortcut.
window.focusReaderBookmark = window.focusReaderAnnotation;
window.cancelManualCrop = () => window._view?._activeView?._pageFitting?.editor?.close();
window.setDirectHighlight = enabled => window._view.setDirectHighlight(enabled);
window.setReaderChromeVisible = visible => window._view?.setReaderChromeVisible(visible);
window.setReaderBookmarkColor = color => {
    if (!/^#[0-9a-f]{6}$/i.test(color || '')) return;
    if (window._view) window._view._options.bookmarkColor = color;
    if (window._view?._view) window._view._view._options.bookmarkColor = color;
    if (window._view?._sdtView) window._view._sdtView._options.bookmarkColor = color;
};
window.setFloatingQuickTags = (tags, selectedBackground) => {
    if (/^#[0-9a-f]{6}$/i.test(selectedBackground || '')) {
        document.documentElement.style.setProperty('--motero-quick-tag-selected', selectedBackground);
    }
    const reader = window._view;
    if (!reader) return;
    reader._options.quickTags = tags;
    for (const view of new Set([reader._view, reader._activeView])) {
        if (view) view._options.quickTags = tags;
    }
};
window.setReaderHighlightColor = color => {
    if (!/^#[0-9a-f]{6}$/i.test(color || '')) return;
    if (window._view) window._view._options.readerHighlightColor = color;
    for (const view of [window._view?._view,window._view?._sdtView]) {
        if (view) view._options.readerHighlightColor = color;
    }
};
window.setReaderIndicatorInsets = value => {
    if (!window._view) return;
    window._view._options.indicatorInsets = value;
    if (window._view._sdtView) window._view._sdtView._options.indicatorInsets = value;
    const view = window._view._view;
    if (view) { view._options.indicatorInsets = value; view._booxReader?.scheduleIndicators(); view._renderAnnotations?.(); }
};
window.setReaderViewportInset = value => window._view?._view?.setReaderViewportInset?.(value);
window.setReaderViewportInsets = value => {
    const owner = window._view;
    if (!owner) return;
    owner._options.viewportInsets = value;
    const active = owner._sdtView || owner._activeView;
    if (active?.androidReading) {
        active._options.viewportInsets = value;
        active.androidReading.applyAppearance(active.appearance);
    } else active?.setReaderViewportInsets?.(value);
};
window.setReaderProgress = value => {
    if (window._view) window._view._options.readingProgress = value;
    window._readingProgress?.update(value);
};
window.dismissReaderSelection = () => {
    const reader = window._view, view = reader?._activeView;
    if (!view) return;
    reader.finishTextAnnotationEditing();
    view._iframeWindow?.getSelection()?.removeAllRanges();
    reader.selectAnnotations([]);
    view._booxReader?.closePalette();
    view._directHighlight?.reset();
};

window.setContentFit = (options) => {
	log("Set content fit: " + JSON.stringify(options));
	window._view.setContentFit(options);
};

window.undoReaderAnnotation = () => {
    if (!window._view || window._view._options.readOnly) return false;
    window._view.finishTextAnnotationEditing();
    window._view.undo();
    postMessage('onHistoryChanged', { canUndo: window._view.canUndo, canRedo: window._view.canRedo });
    return true;
};

window.redoReaderAnnotation = () => {
    if (!window._view || window._view._options.readOnly) return false;
    window._view.finishTextAnnotationEditing();
    window._view.redo();
    postMessage('onHistoryChanged', { canUndo: window._view.canUndo, canRedo: window._view.canRedo });
    return true;
};

window.setDeviceProfile = profile => window._view?.setDeviceProfile(profile);
window.setAnnotationToolbarOpen = open => window._view?.setAnnotationToolbarOpen(open);
window.setPenEraser = (active, source = 'key', held = active) => window._view?.setPenEraser(active, source, false, held);
window.addAnnotation = options => window._view.addAnnotation(JSON.parse(decodeBase64(options.annotation)));
window.editAnnotation = options => {
    try { window._view.updateAnnotations([JSON.parse(decodeBase64(options.annotation))]); }
    catch (error) { console.error('Annotation edit rejected', error.name); }
};
window.deleteAnnotations = options => window._view.deleteAnnotations(JSON.parse(decodeBase64(options.ids)));

window.setPageNavigation = mode => window._view.setPageNavigation(mode);

window.setTool = (options) => {
	log("Set tool: " + options.type + "; color: " + options.color);
	window._view.setTool(options);
};

window.clearTool = () => {
	log("Clear tool");
	window._view.setTool();
};

window.finishTextAnnotationEditing = () => {
	return window._view?.finishTextAnnotationEditing() || false;
};

window.updateAnnotations = (options) => {
	const deletions = JSON.parse(decodeBase64(options.deletions));
	const insertions = JSON.parse(decodeBase64(options.insertions));
	const modifications = JSON.parse(decodeBase64(options.modifications));

	if (deletions.length > 0) {
		log("Delete annotations: " + deletions.length);
		window._view.unsetAnnotations(deletions);
	}
	let updates = [...insertions, ...modifications];
	if (updates.length > 0) {
		log("Update annotations: " + updates.length);
		window._view.setAnnotations(updates);
	}
};

window.search = (options) => {
	const term = decodeBase64(options.term);
	log("Search document: " + term);
	window._view.find({ query: term, highlightAll: true, caseSensitive: false, entireWord: false });
};

window.selectSearchResult = index => {
    const reader = window._view;
    if (!reader || !Number.isInteger(index) || index < 0) return false;
    const view = reader._activeView;
    if (view.selectFindResult) return view.selectFindResult(index);
    reader.find({ index });
    return true;
};

window.select = async (options) => {
	log("Select: " + options.key);
	window._view.selectAnnotations([options.key]);
	if (options.centerInDocument !== false) {
        const view = window._view._activeView;
        const annotation = view?._annotations?.find(a => a.id === options.key);
        if (annotation) await navigateReaderAnnotation(view, annotation);
	}
};

window.navigate = async (options) => {
	const decodedLocation = JSON.parse(decodeBase64(options.location));
	log("Show location: " + JSON.stringify(decodedLocation));
	if (decodedLocation.pdfOutlineDestination) {
        const owner = window._view;
        if (owner?._activeView?.androidReading) {
            const position = decodedLocation.position ?? (decodedLocation.dest
                ? await owner._view._getPositionFromDestination(decodedLocation.dest) : null);
            if (owner !== window._view || !owner._sdtView) return false;
            const pageIndex = position?.pageIndex ?? decodedLocation.pageIndex;
            if (decodedLocation.href) owner.navigate({href:decodedLocation.href});
            else if (Number.isInteger(pageIndex)) owner.navigate({pageIndex});
            else return false;
            return true;
        }
		const view = window._view?._activeView;
		if (!view) return false;
		try {
			const position = decodedLocation.position
				?? (decodedLocation.dest ? await view._getPositionFromDestination(decodedLocation.dest) : null);
			if (view !== window._view?._activeView) return false;
			if (Number.isInteger(position?.pageIndex)) {
				const completed = await navigateReaderAnnotation(view, { position });
				if (completed) view._pushHistoryPoint();
				return completed;
			}
			if (!Number.isInteger(decodedLocation.pageIndex)) return false;
		}
		catch (error) {
			console.warn('Unable to resolve PDF outline destination', error);
			return false;
		}
	}
	return window._view?.navigate(decodedLocation);
};

// A finger drag can emit many scroll events. Only refresh once the new
// reading position has settled. Pen, pinch and stationary taps never arm it.
let cancelGestureRefresh;
function observePageGestures(owner) {
    const active = owner?._activeView;
    const win = active?._iframeWindow;
    if (!win || active._observingGestures) return;
    active._observingGestures = true;

    // Let Android consume passive tip contacts before Chromium sees a tap.
    // Popup controls and outside-dismiss gestures still need the original event.
    const root = win.document.documentElement;
    let controlsVisible = false;
    const updateControls = () => {
        if (owner !== window._view || owner._activeView !== active) return;
        const visible = !!root.querySelector('.boox-highlight-palette, .motero-bookmark-picker, .boox-manual-crop');
        if (visible === controlsVisible) return;
        controlsVisible = visible;
        postMessage('onPenControlsVisible', { visible });
    };
    new MutationObserver(updateControls).observe(root, {childList: true});
    updateControls();
    let touch, timer;
    const position = () => readingPosition(active);
    function cancel() {
        clearTimeout(timer);
        touch = null;
    }
    function settle() {
        if (!touch?.released) return;
        clearTimeout(timer);
        timer = setTimeout(() => {
            const start = touch.start;
            cancel();
            if (owner !== window._view || active !== owner._activeView || !owner._deviceProfile?.fullRefreshAfterPageKey) return;
            if (position() !== start) waitForPageKeyRefresh(owner, active, start);
        }, 350);
    }
    win.addEventListener('pointerdown', event => {
        cancel();
        if (event.pointerType !== 'touch' || !event.isPrimary || active._penInput?.busy
            || !owner._deviceProfile?.fullRefreshAfterPageKey) return;
        ++refreshEpoch;
        cancelGestureRefresh = cancel;
        touch = { start: position() };
    }, true);
    // Browser scrolling can cancel pointer events before the finger lifts.
    win.addEventListener('touchend', event => {
        if (!touch || event.touches.length) return;
        touch.released = true;
        settle();
    }, true);
    win.addEventListener('touchcancel', cancel, true);
    win.addEventListener('scroll', settle, true);
}

let hardwareNavigationQueue = Promise.resolve();
let pageKeyRefreshID = 0;
let pendingPageKeyRefresh;
let refreshEpoch = 0;
window.finishPageKeyRefresh = id => {
    if (pendingPageKeyRefresh?.id === id) pendingPageKeyRefresh.done();
};

function readingPosition(active) {
    const win = active._iframeWindow;
    const viewer = win.PDFViewerApplication?.pdfViewer;
    const pos = viewer ? [viewer.currentPageNumber, viewer.container.scrollLeft, viewer.container.scrollTop,
        active._pageFitting?.column?.index] : [active.flow?.startCFI?.toString(), active.flow?.startCFIOffset,
        win.scrollX, win.scrollY, active.flow?.pageIndex];
    return JSON.stringify(pos);
}

async function waitForPageKeyRefresh(owner, active, start) {
    const epoch = ++refreshEpoch;
    const viewer = active._iframeWindow?.PDFViewerApplication?.pdfViewer;
    const deadline = performance.now() + 3600;
    let last = start, stableSince = null;
    // PDF.js can move the viewport before its destination canvas is drawn.
    while (true) {
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        if (epoch !== refreshEpoch || owner !== window._view || active !== owner._activeView || document.hidden
                || performance.now() >= deadline) return;
        const current = readingPosition(active);
        // Page index changes can precede the scroll, crop and canvas updates.
        // Require a changed, painted position to remain stable through settling.
        if (current === start || viewer && (!isHardwareReadingUnitRendered(viewer, active._pageNavigation?.mode === 'continuous')
            || active._pageFitting?.applying || active._pendingPageTurn || active._scrolling)) stableSince = null;
        else if (current !== last || stableSince == null) stableSince = performance.now();
        else if (performance.now() - stableSince >= 420) break;
        last = current;
    }
    pendingPageKeyRefresh?.done();
    await new Promise(resolve => {
        const id = ++pageKeyRefreshID;
        const timeout = setTimeout(done, 1800);
        function done() {
            clearTimeout(timeout);
            if (pendingPageKeyRefresh?.id === id) pendingPageKeyRefresh = null;
            resolve();
        }
        pendingPageKeyRefresh = {id, done};
        postMessage('onPageKeyRefreshReady', {request:id});
    });
}

window.turnPageWithHardwareButton = (next, fraction = 2 / 3, fullRefresh = false) => {
    cancelGestureRefresh?.();
    pendingPageKeyRefresh?.done();
    const epoch = ++refreshEpoch;
    let owner = window._view;
    let active = owner?._activeView;
    hardwareNavigationQueue = hardwareNavigationQueue.catch(() => {}).then(async () => {
        if (!owner || owner !== window._view || active !== owner._activeView
            || owner.getFocusedTextAnnotationID()) return 'ignored';
        let element = active?._iframeWindow?.document?.activeElement;
        if (element?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(element?.tagName)) return 'ignored';
        const start = fullRefresh ? readingPosition(active) : null;
        let result = await navigateWithHardwareButton(active, next, fraction);
        if (result === 'page' || result === 'scroll' || result === 'column') {
            postMessage('onEdgePageTurnTap');
            if (fullRefresh && epoch === refreshEpoch) await waitForPageKeyRefresh(owner, active, start);
        }
        return result;
    });
    return hardwareNavigationQueue;
};

window.navigateBack = () => {
	log("Navigate back");
	window._view.navigateBack();
};

window.navigateForward = () => {
	log("Navigate forward");
	window._view.navigateForward();
};

window.beginNavigation = () => {
	log("Begin navigation");
	window._view.beginNavigation();
};

window.endNavigation = () => {
	log("End navigation");
	window._view.endNavigation();
};

window.setSDTPack = (options) => {
	log("Set SDT pack: v" + options.packVersion + " schema " + options.schemaMajorVersion);
	window._view.setSDTPack({
		bytes: base64ToBytes(options.bytes),
		packVersion: options.packVersion,
		schemaMajorVersion: options.schemaMajorVersion,
	});
};

window.setAppearance = (options) => {
	log("Set appearance: lineHeight=" + options.lineHeight + "; pageWidth=" + options.pageWidth);
	window._view.setAppearance(options);
};

window.sdtAnchorToPosition = async (options) => {
	const anchor = JSON.parse(decodeBase64(options.anchor));
	const position = await window._view.sdtAnchorToPosition(anchor);
	postMessage('onSDTPosition', { requestID: options.requestID, position });
};

// Enables/disables Reading Mode, which displays the document's structured text as reflowable HTML over the base view.
// Requires the SDT pack. Responds with whether Reading Mode is actually enabled afterwards (false if the SDT is
// unavailable). Only highlight, underline, and note tools work in Reading Mode; others fall back to the pointer tool.
window.setReadingModeEnabled = async (options) => {
	log("Set Reading Mode enabled: " + options.enabled);
	try {
		const owner = window._view;
        owner._readingLayout = {flow:options.flow, spread:options.spread};
        owner._activeView._directHighlight?.reset();
        window.dismissBookmarkColors();
        owner.selectAnnotations([]);
        owner.setTool();
        await owner.setReadingModeEnabled(options.enabled);
        if (owner !== window._view) return;
        observePageGestures(owner);
        postMessage('onPenControlsVisible', {visible:false});
        if (owner._deviceProfile?.protectReaderEdges) installReaderEdgeEvents(owner._activeView);
        if (owner._sdtView?.androidReading) {
            owner._sdtView._updateViewState();
            owner._sdtView._updateViewStats();
        }
	}
	catch (error) {
		log("Reading Mode unavailable: " + error);
	}
	postMessage('onReadingModeEnabled', { requestID: options.requestID, enabled: window._view.readingModeEnabled });
};

window.createAnnotationFromSDT = async (options) => {
	const params = JSON.parse(decodeBase64(options.params));
	log("Create annotation from SDT: " + params.type);
	const annotation = await window._view.createAnnotationFromSDT(params);
	postMessage('onCreateAnnotationFromSDT', { requestID: options.requestID, annotation });
};

window.getReadAloudSegments = async (options) => {
	log("Get Read Aloud segments: " + options.granularity);
	const segments = await window._view.getReadAloudSegments(options.granularity);
	postMessage('onReadAloudSegments', { requestID: options.requestID, segments });
};

window.setReadAloudAnnotation = async (options) => {
	const params = JSON.parse(decodeBase64(options.params));
	log("Set Read Aloud annotation: " + params.type);
	const annotation = await window._view.setReadAloudAnnotation(params);
	postMessage('onReadAloudAnnotation', { requestID: options.requestID, annotation });
};

window.setPageLabels = (options) => {
	const pageLabels = JSON.parse(decodeBase64(options.pageLabels));
	log("Set page labels: " + JSON.stringify(pageLabels));
	window._view.setPageLabels(pageLabels);
};

window.renderThumbnails = (pageIndexes, options) => {
	log("Render thumbnails: " + JSON.stringify(pageIndexes));
	window._view.renderThumbnails(pageIndexes, options);
};

window.renderAnnotationImages = (ids) => {
	log("Render annotation images: " + JSON.stringify(ids));
	window._view.renderAnnotationImages(ids);
};

window.enterPassword = (options) => {
	const password = decodeBase64(options.password);
	log("Enter password");
	window._view.enterPassword(password);
};

// A late close event must not cancel a newer annotation's gesture/selection.
window.resetAndroidReaderInput = key => {
	let view = window._view?._view;
	if (key && !view?._selectedAnnotationIDs?.includes(key)) return;
	view?.resetAndroidInput?.();
};

// Android notifies both native caches and the WebView process under pressure.
window.trimReaderMemory = () => {
    const view=window._view?._view;
    if (!view) return;
    view._options.deviceProfile={...view._options.deviceProfile,lowMemory:true};
    view._pageFitting?.work.cancelWhere(key => {
        const index=typeof key==='number'?key:Number(key.slice(5));
        return view._pageFitting.work.jobs.get(key)?.priority>0 && Math.abs(index-(view._pageFitting.viewer.currentPageNumber-1))>2;
    });
    view._pageFitting?.analysisWorker.cancelWhere((index,priority)=>priority>0 && Math.abs(index-(view._pageFitting.viewer.currentPageNumber-1))>2);
    view._pdfThumbnails?.trimMemory();
    view.trimMemory?.();
};
