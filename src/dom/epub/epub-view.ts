import { BookmarkColorPicker } from '../../pdf/bookmark-color-picker.js';
import { pageLineBalance } from './page-frame.mjs';
import { BOOKMARK_TAG, DEFAULT_BOOKMARK_COLOR, EPUB_BOOKMARK_FLAG_HEIGHT, bookmarkColor, bookmarkFlagContains, bookmarkFrameAnchor, bookmarkToggleOff, isReaderBookmark, readerBookmarkCorner } from '../../common/reader-bookmark.mjs';
import injectCSS from './stylesheets/inject.scss';
import Path from "epubjs/src/utils/path";
import {
	AnnotationType,
	ArrayRect,
	FindState,
	NavLocation,
	NewAnnotation,
	OutlineItem,
	OverlayPopupParams,
	ViewStats,
	Position,
	WADMAnnotation
} from "../../common/types";
import type { StructuredDocumentText } from '../../../structured-document-text/schema';
import Epub, { Book, EpubCFI, NavItem } from "epubjs";
import {
    collapseToOneCharacter,
	getStartElement,
	moveRangeEndsIntoTextNodes,
	PersistentRange,
	splitRangeToTextNodes
} from "../common/lib/range";
import { FragmentSelector, FragmentSelectorConformsTo, isFragment, isSelector, Selector } from "../common/lib/selector";
import { EPUBFindProcessor } from "./find";
import DOMView, {
	DOMViewOptions,
	DOMViewState,
	SpotlightKey,
	NavigateOptions,
} from "../common/dom-view";
import { DEFAULT_REFLOWABLE_APPEARANCE, ReflowableAppearance } from "../common/lib/appearance";
import SectionRenderer from "./section-renderer";
import Section from "epubjs/types/section";
import { closestElement, getContainingBlock } from "../common/lib/nodes";
import { CSSRewriter } from "./lib/sanitize-and-render";
import PageMapping from "./lib/page-mapping";
import { lengthenCFI, shortenCFI } from "./cfi";
import {
	Flow,
	ScreenPageLayout,
	PaginatedFlow,
	ScrolledFlow
} from "./flow";
import { A11Y_VIRT_CURSOR_DEBOUNCE_LENGTH } from "./defines";
import { isRTLLang } from "../../common/lib/rtl";
import { parseAnnotationsFromKOReaderMetadata, koReaderAnnotationToRange } from "./lib/koreader";
import { ANNOTATION_COLORS } from "../../common/defines";
import { calibreAnnotationToRange, parseAnnotationsFromCalibreMetadata } from "./lib/calibre";
import LRUCacheMap from "../../common/lib/lru-cache-map";
import { mode } from "../common/lib/collection";
import { debounce } from '../../common/lib/debounce';
import { placeA11yVirtualCursor } from '../../common/lib/utilities';

class EPUBView extends DOMView<EPUBViewState, EPUBViewData> {
	protected _find: EPUBFindProcessor | null = null;

	readonly book: Book;

	flow!: Flow;

	flowMode!: FlowMode;

	spreadMode!: SpreadMode.None | SpreadMode.Odd;

	pageMapping!: PageMapping;

	pageProgressionRTL!: boolean;

	private _isFixedLayout = false;

	private _lastIframeWindowWidth: number | null = null;

	private _lastIframeWindowHeight: number | null = null;

	private _sectionsContainer!: HTMLElement;

	private readonly _sectionRenderers: SectionRenderer[] = [];

	private readonly _rangeCache = new LRUCacheMap<string, PersistentRange>();

	private readonly _hrefTargetCache = new Map<string, HTMLElement>();

	private _lastNavigationTime = 0;
    private _appearanceRevision = 0;
    private _disposed = false;
    private _onFocusReturn = () => this._handleVisibilityChange();

    setReaderViewportInset(value: number) {
        this.setReaderViewportInsets({top:value,bottom:value,side:this._options.viewportInsets?.side});
    }

    setReaderViewportInsets(value: {top?:number,bottom?:number,side?:number}) {
        const finite = (n: number | undefined) => Number.isFinite(n) ? Math.max(0,n!) : 0;
        const previous = this._options.viewportInsets;
        const insets = {top:finite(value?.top),bottom:finite(value?.bottom),side:finite(value?.side ?? previous?.side)};
        if (previous?.top === insets.top && previous?.bottom === insets.bottom && previous?.side === insets.side) return;
        this._options.viewportInsets = insets;
        const apply = () => {
            const current = this._options.viewportInsets!;
            const root = this._iframeDocument.documentElement;
            root.style.setProperty('--reader-safe-top', current.top + 'px');
            root.style.setProperty('--reader-safe-bottom', current.bottom + 'px');
            root.style.setProperty('--reader-safe-side', (current.side ?? 0) + 'px');
            this._balancePageFrame();
            this._handleViewUpdate();
        };
        if (!this.initialized) {
            this.initializedPromise.then(() => { if (!this._disposed) this._keepPosition(apply); });
        } else this._keepPosition(apply);
    }

    bookmarkColors?: BookmarkColorPicker;
    private _bookmarkPointer: { x: number, y: number, time: number } | null = null;

    protected override _handleBarrelTap(event: PointerEvent) {
        const flag = this._bookmarkFlagAt(event.clientX, event.clientY);
        if (flag && this.bookmarkColors) {
            this.clearReaderNavigationSelection();
            if (this.bookmarkColors.openFlag(event, flag)) return;
        }
        super._handleBarrelTap(event);
    }

    private _bookmarkFlagAt(x: number, y: number): string | undefined {
        const flags = this._annotationShadowRoot?.querySelectorAll<SVGSVGElement>('svg[data-bookmark-flag][data-annotation-id]');
        return [...flags ?? []].find(flag => bookmarkFlagContains(flag.getBoundingClientRect(), x, y))?.dataset.annotationId;
    }

    isBookmarkCorner(x: number, y: number): boolean {
        return !!this._bookmarkFlagAt(x, y) || readerBookmarkCorner({top:0,left:0,width:this._iframeWindow.innerWidth,height:this._iframeWindow.innerHeight},this._options.indicatorInsets,x,y);
    }

    // The shortcut belongs to the viewport corner, independent of text margins.
    tryCreateAndroidBookmark(x: number, y: number, target: Element): boolean {
        let start = this._bookmarkPointer;
        this._bookmarkPointer = null;
        if (!start || this._options.platform !== 'android' || this._options.readOnly
                || this._tool.type !== 'pointer' || this._hadSelectionOnPointerDown
                || this._selectionChangedWhilePointerDown || this._pointerMovementWhileDown > 8
                || Date.now() - start.time > 400 || Math.hypot(x - start.x, y - start.y) > 8
                || !this.isBookmarkCorner(x, y) || !this.isBookmarkCorner(start.x, start.y)
                || !this._iframeWindow.getSelection()?.isCollapsed) return false;
        return !!this.addAndroidBookmark();
    }

    isMobileAnnotationGestureActive(): boolean { return !!this._directHighlight?.gesture.active || !!this._resizingAnnotationID; }

    readerNavigationAllowed(): boolean { return this._options.platform !== 'android' || this._tool.type === 'pointer'; }
    clearReaderNavigationSelection(): void {
        this._options.onSelectAnnotations([]);
        this._options.onSetAnnotationPopup(null);
    }

    private _bookmarkDraft() {
        if (this._options.platform !== 'android' || this._options.readOnly || !this.initialized || !this.flow) return null;
        let range = this.flow.startRange?.cloneRange();
        if (!range) return null;
        range = moveRangeEndsIntoTextNodes(range);
        // A paragraph may end below the screen. Resolve its first visible line.
        if (range.startContainer.nodeType === Node.TEXT_NODE) {
            let text = range.cloneRange();
            text.selectNodeContents(range.startContainer);
            let line = Array.from(text.getClientRects()).find(rect => rect.bottom > 0 && rect.top < this._iframeWindow.innerHeight
                && rect.right > 0 && rect.left < this._iframeWindow.innerWidth);
            if (line) {
                let x = this.pageProgressionRTL ? Math.min(line.right, this._iframeWindow.innerWidth) - 1 : Math.max(line.left, 0) + 1;
                let y = (Math.max(line.top, 0) + Math.min(line.bottom, this._iframeWindow.innerHeight)) / 2;
                let caret = this._getCaretRangeAtPoint(x, y);
                if (caret) range = caret.toRange();
            }
        }
        // Standard EPUB notes use a nonempty FragmentSelector, like desktop.
        if (range.collapsed) {
            let node = range.startContainer;
            if (node.nodeType !== Node.TEXT_NODE || !node.textContent?.length) return null;
            let offset = Math.min(range.startOffset, node.textContent.length - 1);
            let code = node.textContent.charCodeAt(offset);
            if (offset > 0 && code >= 0xDC00 && code <= 0xDFFF) offset--;
            let length = node.textContent.codePointAt(offset)! > 0xFFFF ? 2 : 1;
            range.setStart(node, offset);
            range.setEnd(node, offset + length);
        }
        const color = bookmarkColor({ color: (this._options as any).bookmarkColor ?? DEFAULT_BOOKMARK_COLOR });
        return this.getAnnotationFromRange(range, 'note', color);
    }

    addAndroidBookmark(selection?: { id?: string, color: string }, targetID?: string): boolean | string {
        if (this._options.readOnly) return false;
        if (selection?.id) {
            const target = this._annotations.find(a => a.id === selection.id && isReaderBookmark(a));
            if (!target || target.readOnly || target.isExternal) return false;
            if (target.color?.toLowerCase() !== selection.color) {
                this._options.onUpdateAnnotations([{ id: target.id, color: selection.color }]);
            }
            return target.id;
        }
        const annotation = this._bookmarkDraft();
        const existing = targetID ? this._annotationsByID.get(targetID) : annotation &&
            this._annotations.find(a => isReaderBookmark(a) && a.sortIndex === annotation.sortIndex);
        if (existing) {
            if (!selection && !existing.readOnly && !existing.isExternal) {
                const result = bookmarkToggleOff(existing, this._iframeWindow.navigator.language);
                if (result.delete) this._options.onDeleteAnnotationsFromPalette?.([existing.id]);
                else this._options.onUpdateAnnotations([{ id: existing.id, ...result.changes }]);
            }
            return true;
        }
        if (!annotation || targetID) return false;
        let label = this._iframeWindow.navigator.language.startsWith('de') ? 'Lesezeichen' : 'Bookmark';
        if (selection) annotation.color = selection.color;
        annotation.tags = [{ name: BOOKMARK_TAG }];
        annotation.comment = label + ' · ' + new Intl.DateTimeFormat(
            this._iframeWindow.navigator.language, { dateStyle: 'short', timeStyle: 'short' }
        ).format(new Date());
        return this._options.onAddAnnotation(annotation)?.id || false;
    }

    protected override _handlePointerDown(event: PointerEvent) {
        if (this.bookmarkColors?.owns(event) || this.bookmarkColors?.contains(event)) {
            this._bookmarkPointer = null;
            return;
        }
        this._bookmarkPointer = event.isPrimary && event.button === 0
            ? { x: event.clientX, y: event.clientY, time: Date.now() } : null;
        super._handlePointerDown(event);
    }

    protected override _handlePointerUp(event: PointerEvent) {
        if (event.type === 'pointerup' && event.isPrimary && !event.defaultPrevented
                && this.flowMode === 'scrolled'
                && this.tryCreateAndroidBookmark(event.clientX, event.clientY, event.target as Element)) {
            event.preventDefault();
            this._preventNextClickEvent();
        }
        this._bookmarkPointer = null;
        if (!event.defaultPrevented) super._handlePointerUp(event);
    }


	constructor(options: DOMViewOptions<EPUBViewState, EPUBViewData>) {
		super(options);
		if (options.data.buf) {
			this.book = Epub(options.data.buf.buffer);
			delete this._options.data.buf;
		}
		else if (options.data.url) {
			this.book = Epub(options.data.url, {
				openAs: 'epub'
			});
		}
		else if (options.data.book) {
			this.book = options.data.book;
		}
		else {
			throw new Error('buf, url, or book is required');
		}
	}

	protected _getSrcDoc() {
		return '<!DOCTYPE html><html><body></body></html>';
	}

	getData() {
		return {
			book: this.book
		};
	}

	get lang(): string {
		return this.book.packaging.metadata.language || 'en';
	}

	protected override _handleIFrameLoaded() {
        if (this._disposed) return Promise.resolve();
		this._iframeDocument.addEventListener('visibilitychange', this._onFocusReturn);
        this._iframeWindow.addEventListener('focus', this._onFocusReturn);
        window.addEventListener('focus', this._onFocusReturn);

        if (this._options.platform === 'android') {
            const win = this._iframeWindow, doc = this._iframeDocument;
            const paletteStyle = doc.createElement('style');
            const bookmarkFlagSelector = (id: string) =>
                `svg[data-bookmark-flag][data-annotation-id="${CSS.escape(id)}"]`;
            this.bookmarkColors = new BookmarkColorPicker({
                win, doc, view: this, de: win.navigator.language.startsWith('de'),
                viewer: { container: doc.documentElement },
                canUseBookmarkCorner: (event: PointerEvent) => this.initialized && !this._options.readOnly
                    && this._tool.type === 'pointer' && !this._selectedAnnotationIDs.some(Boolean)
                    && win.getSelection()?.isCollapsed && this.isBookmarkCorner(event.clientX, event.clientY),
                bookmarkPageIndex: (event?: PointerEvent) => {
                    const flag = event && this._bookmarkFlagAt(event.clientX, event.clientY);
                    return flag ?? (this.flow?.startRange && this.pageMapping.getPageIndex(this.flow.startRange));
                },
                findBookmark: (target: number | string) => {
                    if (typeof target === 'string') return this._annotationsByID.get(target);
                    const draft = this._bookmarkDraft();
                    return draft && this._annotations.find(a => isReaderBookmark(a) && a.sortIndex === draft.sortIndex);
                },
                addBookmark: async (target: number | string, selection?: { id?: string, color: string }) => {
                    const result = this.addAndroidBookmark(selection, typeof target === "string" ? target : undefined);
                    return typeof result === "string" ? result : undefined;
                },
                closePalette: () => this._directHighlight?.closePalette(),
                indicators: {
                    anchor: (target: number | string) => {
                        if (typeof target === 'string') {
                            const flag = this._annotationShadowRoot?.querySelector(bookmarkFlagSelector(target));
                            return flag?.getBoundingClientRect();
                        }
                        return {
                            ...bookmarkFrameAnchor({ top: 0, left: 0, right: win.innerWidth }),
                            height: EPUB_BOOKMARK_FLAG_HEIGHT,
                        };
                    },
                    setPalettePage: (target: number | string | null) => {
                        if (typeof target === 'string') {
                            const hitTarget = `foreignObject[data-annotation-id="${CSS.escape(target)}"]`;
                            paletteStyle.textContent = `${bookmarkFlagSelector(target)}, ${hitTarget} {
                                visibility: hidden !important;
                                pointer-events: none !important;
                            }`;
                            this._annotationShadowRoot?.append(paletteStyle);
                        } else {
                            paletteStyle.remove();
                        }
                    },
                },
            });
        }

		return super._handleIFrameLoaded();
	}

	protected override async _handleViewCreated(viewState: Partial<Readonly<EPUBViewState>>) {
		await super._handleViewCreated(viewState);
		await this.book.opened;
        if (this._disposed) return;

		this._iframeDocument.documentElement.lang = this.lang;

		if (this.book.packaging.metadata.layout === 'pre-paginated'
				|| this.book.displayOptions.fixedLayout === 'true') {
			this._isFixedLayout = true;
			this._iframeDocument.documentElement.classList.add('fixed-layout');
			this._iframeDocument.body.classList.add('fixed-layout');
		}

		let cspMeta = this._iframeDocument.createElement('meta');
		cspMeta.setAttribute('http-equiv', 'Content-Security-Policy');
		cspMeta.setAttribute('content', this._getCSP());
		this._iframeDocument.head.prepend(cspMeta);

		let style = this._iframeDocument.createElement('style');
		style.innerHTML = injectCSS;
		this._iframeDocument.head.append(style);

		let swipeIndicatorContainer = this._iframeDocument.createElement('div');
		swipeIndicatorContainer.classList.add('swipe-indicators');

		let swipeIndicatorLeft = this._iframeDocument.createElement('div');
		swipeIndicatorLeft.classList.add('swipe-indicator-left');
		swipeIndicatorContainer.append(swipeIndicatorLeft);

		let swipeIndicatorRight = this._iframeDocument.createElement('div');
		swipeIndicatorRight.classList.add('swipe-indicator-right');
		swipeIndicatorContainer.append(swipeIndicatorRight);

		this._iframeDocument.body.append(swipeIndicatorContainer);

		this._sectionsContainer = this._iframeDocument.createElement('div');
		this._sectionsContainer.classList.add('sections');
		this._sectionsContainer.hidden = true;
		this._iframeDocument.body.prepend(this._sectionsContainer);

		await this._displaySections();
        if (this._disposed) return;

		if (this._sectionRenderers.some(view => view.error) && await this._isEncrypted()) {
			this._options.onEPUBEncrypted();
			this._sectionsContainer.remove();
			return;
		}

		this.pageProgressionRTL = this.book.packaging.metadata.direction === 'rtl';
		if (!this.pageProgressionRTL) {
			this.pageProgressionRTL = isRTLLang(this.lang);
			if (this.pageProgressionRTL) {
				console.log('Guessed RTL page progression from language: ' + this.lang);
			}
		}
		if (!this.pageProgressionRTL) {
			let writingMode = this._iframeDocument.documentElement.style.writingMode || '';
			this.pageProgressionRTL = writingMode.endsWith('rl');
			if (this.pageProgressionRTL) {
				console.log('Guessed RTL page progression from writing mode: ' + writingMode);
			}
		}

		this._sectionsContainer.hidden = false;
		this.pageMapping = this._initPageMapping(viewState.savedPageMapping);
		this._initOutline();
		this._addAriaNavigationLandmarks();

		// Validate viewState and its properties
		// Also make sure this doesn't trigger _updateViewState

		this._setScale(viewState.scale || 1);

		if (viewState.flowMode) {
			this.setFlowMode(viewState.flowMode);
		}
		else {
			this.setFlowMode('paginated');
		}
		if (viewState.spreadMode) {
			this.setSpreadMode(viewState.spreadMode);
		}
		else {
			this.setSpreadMode(SpreadMode.None);
		}
		if (viewState.appearance) {
			this.setAppearance(viewState.appearance);
		}
		else {
			this.setAppearance(DEFAULT_REFLOWABLE_APPEARANCE);
		}

		// Perform the navigation on the next frame, because apparently the layout might not have
		// settled yet
        await new Promise(resolve => requestAnimationFrame(resolve));
        if (this._disposed) return;

        if (this._options.location) {
			this.navigate(this._options.location, { behavior: 'instant' });
		}
		else if (!viewState.cfi || viewState.cfi === '_start') {
			this.navigateToFirstPage();
		}
		else {
			try {
				let cfi = lengthenCFI(viewState.cfi);
				this.navigate({ pageNumber: cfi }, { behavior: 'auto', offsetBlock: viewState.cfiElementOffset });
			}
			catch (e) {
				console.error('Failed to navigate to initial viewState.cfi', viewState.cfi);
				console.error(e);
				this.navigateToFirstPage();
			}
		}

		this._balancePageFrame();
		this._lastIframeWindowWidth = this._iframeWindow.innerWidth;
		this._lastIframeWindowHeight = this._iframeWindow.innerHeight;

		this._handleViewUpdate();

		this.book.archive.zip = null;
	}

	private async _isEncrypted() {
		try {
			let xml = await this.book.archive.request('/META-INF/encryption.xml', 'text') as string;
			return xml.includes('<EncryptedData');
		}
		catch (e) {
			return false;
		}
	}

	private async _displaySection(section: Section, cssRewriter: CSSRewriter) {
		let renderer = new SectionRenderer({
			section,
			sectionsContainer: this._sectionsContainer,
			document: this._iframeDocument,
		});
		await renderer.render(this.book.archive.request.bind(this.book.archive), cssRewriter);
		renderer.body.lang = this.lang;
		this._sectionRenderers[section.index] = renderer;
	}

	private async _displaySections() {
		let cssRewriter = new CSSRewriter(this._iframeDocument, {
			fixedLayout: this._isFixedLayout,
		});
		for (let section of this.book.spine.spineItems) {
			// We should filter to linear sections only,
			// but we need to be sure it won't break anything
			if (this._disposed) return;
            await this._displaySection(section, cssRewriter);
            // Keep startup responsive between chapter parsing/sanitizing tasks.
            if (this._options.platform === 'android') await new Promise(resolve=>setTimeout(resolve,0));
		}

		this._iframeDocument.documentElement.style.writingMode = this.book.packaging.metadata.primary_writing_mode
			|| mode(this._sectionRenderers.map(r => r.container.dataset.writingMode).filter(Boolean))
			|| '';
	}

	private _initPageMapping(json?: string): PageMapping {
		let mapping: PageMapping | null = null;

		if (json) {
			mapping = PageMapping.load(json, this);
		}
		if (!json || !mapping) {
			mapping = PageMapping.generate(this);

			if (window.dev) {
				mapping = PageMapping.load(mapping.toJSON(), this);
				if (!mapping) {
					throw new Error('Failed to round-trip page mapping');
				}
			}
		}

		return mapping;
	}

	private _initOutline() {
		let base = new Path(this.book.path.resolve(this.book.packaging.navPath || this.book.packaging.ncxPath || ''));
		let toOutlineItem: (navItem: NavItem) => OutlineItem = navItem => ({
			title: navItem.label,
			location: {
				href: this.book.path.relative(base.resolve(navItem.href))
			},
			items: navItem.subitems?.map(toOutlineItem),
			expanded: true,
		});
		this._options.onSetOutline(this.book.navigation.toc.map(toOutlineItem));
	}

	protected _getOutlinePath() {
		let bestPath: number[] = [];
		let bestTarget: HTMLElement | null = null;

		if (!this.flow.startRange || !this._outline) {
			return bestPath;
		}

		let helper = (item: OutlineItem, index: number, currentPath: number[]) => {
			const newPath = [...currentPath, index];

			let target = this._getHrefTarget(item.location.href!);
			if (!target) {
				return;
			}

			// Skip this item and all its children if we're earlier than it in the document
			// Presumably child items will never come before their parent?
			// I don't think anything in the EPUB spec prohibits that, though...
			if (EPUBView.compareRangeToPoint(this.flow.startRange!, target, 0) < 0) {
				return;
			}
			if (!bestTarget || EPUBView.compareDocumentPositions(target, bestTarget) >= 0) {
				bestTarget = target;
				bestPath = newPath;
			}
			if (item.items) {
				for (let [i, child] of item.items.entries()) {
					helper(child, i, newPath);
				}
			}
		};

		for (let [i, child] of this._outline.entries()) {
			helper(child, i, []);
		}

		return bestPath;
	}

	getCFI(rangeOrNode: Range | Node): EpubCFI | null {
		let commonAncestorNode;
		if ('nodeType' in rangeOrNode) {
			commonAncestorNode = rangeOrNode;
		}
		else {
			commonAncestorNode = rangeOrNode.commonAncestorContainer;
		}
		let sectionContainer = closestElement(commonAncestorNode)?.closest('[data-section-index]');
		if (!sectionContainer) {
			return null;
		}
		let section = this.book.section(sectionContainer.getAttribute('data-section-index')!);
		return new EpubCFI(rangeOrNode, section.cfiBase);
	}

	getRange(cfi: EpubCFI | string, mount = false): PersistentRange | null {
		if (!this._sectionRenderers.length) {
			// The book isn't loaded yet -- don't spam the console
			return null;
		}
		let cfiString = cfi.toString();
		if (typeof cfi === 'string') {
			cfi = new EpubCFI(cfi);
		}
		let view = this._sectionRenderers[cfi.spinePos];
		if (!view) {
			console.error('Unable to find view for CFI', cfiString);
			return null;
		}
		if (!view.mounted && mount) {
			view.mount();
		}
		if (this._rangeCache.has(cfiString)) {
			return this._rangeCache.get(cfiString)!;
		}
		try {
			let range = cfi.toRange(view.container.ownerDocument, undefined, view.container);
			if (!range) {
				console.error('Unable to get range for CFI', cfiString);
				return null;
			}
			let persistentRange = new PersistentRange(range);
			this._rangeCache.set(cfiString, persistentRange);
			return persistentRange;
		}
		catch (e) {
			console.error('Unable to get range for CFI', cfiString, e);
			return null;
		}
	}

	// Add landmarks with page labels for screen reader navigation
	private async _addAriaNavigationLandmarks() {
		let locator = this._options.getLocalizedString
			? this._options.getLocalizedString(
				this.pageMapping.isPhysical ? 'reader-page' : 'reader-location'
			)
			: (this.pageMapping.isPhysical ? 'Page' : 'Location');

		for (let [range, pageLabel] of this.pageMapping.entries()) {
			let node = range.startContainer;
			let containingElement = closestElement(node);
			if (!containingElement) continue;

			// This is semantically not correct, as we are assigning
			// navigation role to <p> and <h> nodes but this is the
			// best solution to avoid adding nodes into the DOM, which
			// will break CFIs.
			containingElement.setAttribute('role', 'navigation');
			containingElement.setAttribute('aria-label', `${locator}: ${pageLabel}`);
		}
	}

	override toSelector(range: Range): FragmentSelector | null {
		range = moveRangeEndsIntoTextNodes(range);
		let cfi = this.getCFI(range);
		if (!cfi) {
			return null;
		}
		return {
			type: 'FragmentSelector',
			conformsTo: FragmentSelectorConformsTo.EPUB3,
			value: cfi.toString(true)
		};
	}

	override toDisplayedRange(position: Position): Range | null {
		if (!isSelector(position)) return null;
		let selector = position;
		switch (selector.type) {
			case 'FragmentSelector': {
				if (selector.conformsTo !== FragmentSelectorConformsTo.EPUB3) {
					throw new Error(`Unsupported FragmentSelector.conformsTo: ${selector.conformsTo}`);
				}
				if (selector.refinedBy) {
					throw new Error('Refinement of FragmentSelectors is not supported');
				}
				let range = this.getRange(selector.value);
				if (!range) {
					return null;
				}
				let sectionIndex = EPUBView.getContainingSectionIndex(range);
				if (sectionIndex === null || !this._sectionRenderers[sectionIndex].mounted) {
					return null;
				}
				return range.toRange();
			}
			default:
				// No other selector types supported on EPUBs
				throw new Error(`Unsupported Selector.type: ${selector.type}`);
		}
	}

	protected override _getHistoryLocation(): NavLocation | null {
		let cfi = this.flow.startCFI?.toString();
		if (!cfi) return null;
		return { pageNumber: cfi, cfiElementOffset: this.flow.startCFIOffset ?? undefined };
	}

	private _keepPosition<T>(block?: () => T) {
		let cfiBefore = this.flow?.startCFI;
		let offsetBefore = this.flow?.startCFIOffset;
		let result = block?.();
		if (cfiBefore) {
			this.navigate(
				{ pageNumber: cfiBefore.toString() },
				{
					skipHistory: true,
					behavior: 'auto',
					offsetBlock: offsetBefore ?? undefined,
					keepAnchor: true,
				}
			);
		}
		return result;
	}

	navigateToSelector(selector: Selector, options: NavigateOptions = {}) {
		if (!isFragment(selector) || selector.conformsTo !== FragmentSelectorConformsTo.EPUB3) {
			console.warn("Not a CFI FragmentSelector", selector);
			return;
		}
		this.navigate({ pageNumber: selector.value }, options);
	}

	getAnnotationFromRange(range: Range, type: AnnotationType, color?: string): NewAnnotation<WADMAnnotation> | null {
		range = moveRangeEndsIntoTextNodes(range);
		if (range.collapsed) {
			return null;
		}
		let text;
		if (type == 'highlight' || type == 'underline') {
			text = '';
			let lastSplitRange;
			for (let splitRange of splitRangeToTextNodes(range)) {
				if (lastSplitRange) {
					let lastSplitRangeContainer = closestElement(lastSplitRange.commonAncestorContainer);
					let lastSplitRangeBlock = lastSplitRangeContainer && getContainingBlock(lastSplitRangeContainer);
					let splitRangeContainer = closestElement(splitRange.commonAncestorContainer);
					let splitRangeBlock = splitRangeContainer && getContainingBlock(splitRangeContainer);
					if (lastSplitRangeBlock !== splitRangeBlock) {
						text += '\n\n';
					}
				}
				text += splitRange.toString().replace(/\s+/g, ' ');
				lastSplitRange = splitRange;
			}
			text = text.trim();

			// If this annotation type wants text, but we didn't get any, abort
			if (!text) {
				return null;
			}
		}
		else {
			text = undefined;
		}

		let selector = this.toSelector(range);
		if (!selector) {
			return null;
		}

		let pageLabel = this.pageMapping.isPhysical && this.pageMapping.getPageLabel(range) || '';

		let sortIndex = this._getSortIndex(range);
		if (sortIndex === null) {
			return null;
		}
		return {
			type,
			color,
			sortIndex,
			pageLabel,
			position: selector,
			text
		};
	}

	private _getSortIndex(range: Range): string | null {
		// Use the number of characters between the start of the section and the
		// start of the range to disambiguate the sortIndex
		let sectionContainer = closestElement(range.startContainer)?.closest('[data-section-index]');
		if (!sectionContainer) {
			return null;
		}
		let sectionIndex = parseInt(sectionContainer.getAttribute('data-section-index')!);
		let offsetRange = this._iframeDocument.createRange();
		offsetRange.setStart(sectionContainer, 0);
		offsetRange.setEnd(range.startContainer, range.startOffset);
		return String(sectionIndex).padStart(5, '0') + '|' + String(offsetRange.toString().length).padStart(8, '0');
	}

	getAnnotationMeta(position: Selector): { sortIndex: string; pageLabel: string } | null {
		let range = this.toDisplayedRange(position);
		if (!range) {
			return null;
		}
		let sortIndex = this._getSortIndex(range);
		if (sortIndex === null) {
			return null;
		}
		let pageLabel = this.pageMapping.isPhysical && this.pageMapping.getPageLabel(range) || '';
		return { sortIndex, pageLabel };
	}

	protected override _getRoots(includeUnmounted = false): HTMLElement[] {
		return this._sectionRenderers.map(includeUnmounted
			? (r => r.body)
			: (r => r.container)
		);
	}

	protected override _updateColorScheme() {
		if (this._isFixedLayout) {
			return;
		}
		super._updateColorScheme();
	}

	private _upsertAnnotation(annotation: NewAnnotation<WADMAnnotation>) {
		let existingAnnotation = this._annotations.find(
			existingAnnotation => existingAnnotation.text === annotation!.text
					&& existingAnnotation.sortIndex === annotation!.sortIndex
		);
		if (existingAnnotation) {
			this._options.onUpdateAnnotations([{
				...existingAnnotation,
				color: annotation.color,
				comment: annotation.comment,
			}]);
		}
		else {
			this._options.onAddAnnotation(annotation);
		}
	}

	getKOReaderAnnotationStats(metadata: BufferSource): { count: number, lastModified?: Date } {
		try {
			let annotations = parseAnnotationsFromKOReaderMetadata(metadata);
			if (annotations.length) {
				return {
					count: annotations.length,
					lastModified: annotations.map(a => new Date(a.datetime)).reduce(
						(max, cur) => (cur > max ? cur : max)
					),
				};
			}
		}
		catch (e) {
			console.error(e);
		}
		return { count: 0 };
	}

	importAnnotationsFromKOReaderMetadata(metadata: BufferSource) {
		for (let koReaderAnnotation of parseAnnotationsFromKOReaderMetadata(metadata)) {
			let range = koReaderAnnotationToRange(koReaderAnnotation, this._sectionRenderers);
			if (!range) {
				console.warn('Unable to resolve annotation', koReaderAnnotation);
				continue;
			}

			let colorName;
			// https://github.com/koreader/koreader/blob/15995650e/frontend/apps/reader/modules/readerhighlight.lua#L31-L39
			switch (koReaderAnnotation.color) {
				case 'red':
				case 'orange':
				case 'yellow':
				case 'green':
				case 'blue':
				case 'purple':
				case 'gray':
					colorName = koReaderAnnotation.color;
					break;

				// Use similar fallbacks for colors we don't support
				case 'olive':
					colorName = 'green';
					break;
				case 'cyan':
					colorName = 'blue';
					break;

				default:
					if (koReaderAnnotation.color) {
						console.warn('Unknown KOReader color', koReaderAnnotation.color);
					}
					colorName = 'yellow';
					break;
			}

			let color = ANNOTATION_COLORS
				.find(([name]) => name === `general-${colorName}`)
				?.[1];
			if (!color) {
				throw new Error('Missing color: ' + color);
			}
			let annotation = this.getAnnotationFromRange(
				range,
				'highlight',
				color,
			);
			if (!annotation) {
				console.warn('Unable to resolve range', koReaderAnnotation);
				continue;
			}
			annotation.comment = koReaderAnnotation.note;

			this._upsertAnnotation(annotation);
		}
	}

	getCalibreAnnotationStats(metadata: string): { count: number, lastModified?: Date } {
		try {
			let annotations = parseAnnotationsFromCalibreMetadata(metadata);
			if (annotations.length) {
				return {
					count: annotations.length,
					lastModified: annotations.map(a => new Date(a.timestamp)).reduce(
						(max, cur) => (cur > max ? cur : max)
					),
				};
			}
		}
		catch (e) {
			console.error(e);
		}
		return { count: 0 };
	}

	importAnnotationsFromCalibreMetadata(metadata: string) {
		for (let calibreAnnotation of parseAnnotationsFromCalibreMetadata(metadata)) {
			let range = calibreAnnotationToRange(calibreAnnotation, this._sectionRenderers);
			if (!range) {
				console.warn('Unable to resolve annotation', calibreAnnotation);
				continue;
			}

			let type: 'highlight' | 'underline' = 'highlight';
			let color = ANNOTATION_COLORS[0][1]; // Default to yellow
			switch (calibreAnnotation.style?.kind) {
				case 'color':
					switch (calibreAnnotation.style.which) {
						case 'green':
							color = ANNOTATION_COLORS[2][1];
							break;
						case 'blue':
							color = ANNOTATION_COLORS[3][1];
							break;
						case 'purple':
							color = ANNOTATION_COLORS[4][1];
							break;
						case 'pink':
							color = ANNOTATION_COLORS[5][1];
							break;
						case 'yellow':
						default:
							break;
					}
					break;
				case 'decoration':
					switch (calibreAnnotation.style.which) {
						case 'strikeout':
							color = ANNOTATION_COLORS[1][1]; // Red highlight as a stand-in
							break;
						case 'wavy':
							type = 'underline';
							break;
					}
					break;
			}

			let annotation = this.getAnnotationFromRange(range, type, color);
			if (!annotation) {
				console.warn('Unable to resolve range', calibreAnnotation);
				continue;
			}
			annotation.comment = calibreAnnotation.notes || '';

			this._upsertAnnotation(annotation);
		}
	}

	// ***
	// Event handlers
	// ***

	protected _handleVisibilityChange() {
        if (this._disposed || !this.flow) return;
		if (this._iframeDocument.visibilityState !== 'visible') {
			return;
		}
        if (this._options.platform === 'android') {
            // Focusing the picker also reaches this handler. Its blur and
            // visibility handlers cancel an actual departure from the reader.
            this._resizeIframeTrailing.cancel();
            this._iframe.style.transform = '';
            this._iframe.classList.remove('mask-resizing');
            if (this._iframe.offsetWidth !== this._container.clientWidth || this._iframe.offsetHeight !== this._container.clientHeight) this._resizeIframeImmediate();
        }
        else this._keepPosition();
        this._handleViewUpdate();
	}

	protected override _resizeIframeImmediate() {
		if (!this.flow) {
			super._resizeIframeImmediate();
			return;
		}
		this._keepPosition(() => {
			super._resizeIframeImmediate();
		});
	}

    protected override _resizeIframeLeading() {
        if (this._options.platform === 'android') {
            this._iframe.style.transform = '';
            this._iframe.classList.remove('mask-resizing');
            return;
        }
		let dpr = window.devicePixelRatio || 1;
		let targetWidth = Math.floor(this._container.clientWidth * dpr) / dpr;
		let currentWidth = this._iframe.offsetWidth;
		if (currentWidth > 0) {
			this._iframe.style.transform = `scaleX(${targetWidth / currentWidth})`;
		}
		if (this._iframe.classList.contains('has-resized-before')) {
			this._iframe.classList.add('mask-resizing');
		}
		else {
			this._iframe.classList.add('has-resized-before');
		}
	}

	protected override _resizeIframeTrailing = debounce(() => {
		this._iframe.style.transform = '';
		this._resizeIframeImmediate();
		this._iframe.classList.remove('mask-resizing');
	}, this._options.platform === 'android' ? 0 : 250);

	protected override _tryResizeWidthInPlace(width: number): boolean {
		if (!this.flow || this._isFixedLayout || !this.flow.canResizeWidthInPlace(width)) {
			return false;
		}
		// The content stays put, so cancel any masked resize queued by an earlier tick of this gesture,
		// drop the masking styles, and apply the real size immediately.
		this._resizeIframeTrailing.cancel();
		this._iframe.style.transform = '';
		this._iframe.classList.remove('mask-resizing');
		super._resizeIframeImmediate();
		return true;
	}

	protected override _handleResize() {
		if (!this.flow || document.hidden
				|| (this._iframeWindow.innerWidth === this._lastIframeWindowWidth
					&& this._iframeWindow.innerHeight === this._lastIframeWindowHeight)) {
			return;
		}
		this._balancePageFrame();
		this._lastIframeWindowWidth = this._iframeWindow.innerWidth;
		this._lastIframeWindowHeight = this._iframeWindow.innerHeight;

		if (this._isFixedLayout) {
			for (let renderer of this._sectionRenderers) {
				renderer.updateFixedLayoutScale();
			}
		}

		this._handleViewUpdate();
	}

	protected _getInternalLinkHref(link: HTMLAnchorElement) {
		if (this._isExternalLink(link)) {
			return null;
		}
		let href = link.getAttribute('href')!;
		let section = this._sectionRenderers.find(view => view.container.contains(link))?.section;
		if (!section) {
			return null;
		}
		// This is a hack - we're using the URL constructor to resolve the relative path based on the section's
		// canonical URL, but it'll error without a host. So give it one!
		let url = new URL(href, new URL(section.canonical, 'https://www.example.com/'));
		let decodedURL = url.pathname + url.hash;
		try {
			decodedURL = decodeURIComponent(decodedURL);
		}
		catch (e) {}
		return this.book.path.relative(decodedURL);
	}

	protected _splitHref(href: string): [string, string | null] {
		let [pathname, hash] = href.split('#');
		try {
			pathname = decodeURIComponent(pathname);
		}
		catch (e) {}
		if (hash) {
			try {
				hash = decodeURIComponent(hash);
			}
			catch (e) {
			}
		}
		return [pathname, hash ?? null];
	}

	protected _getHrefTarget(href: string, exact = false): HTMLElement | null {
		if (!exact && this._hrefTargetCache.has(href)) {
			return this._hrefTargetCache.get(href)!;
		}

		let [pathname, hash] = this._splitHref(href);
		let section = this.book.spine.get(pathname);
		if (!section) {
			console.error('Unable to find section for pathname', pathname);
			return null;
		}
		let target = this._sectionRenderers[section.index]?.container;
		if (!target) {
			console.error('Unable to find view for section', section.index);
			return null;
		}
		if (hash) {
			let hashTarget = target.querySelector('#' + CSS.escape(hash));
			if (hashTarget) {
				target = hashTarget as HTMLElement;
			}
			else {
				if (exact) return null;
				console.warn('Unable to resolve hash', hashTarget);
			}
		}
		this._hrefTargetCache.set(href, target);
		return target;
	}

	protected override _handlePointerOverInternalLink(link: HTMLAnchorElement) {
		let element = this._getFootnoteTargetElement(link);
		if (element) {
			this._overlayPopupDelayer.open(link, () => {
				this._openFootnoteOverlayPopup(link, element!);
			});
		}
		else {
			this._overlayPopupDelayer.close(() => {
				this._options.onSetOverlayPopup();
			});
		}
	}

	protected override _handlePointerLeftInternalLink() {
		this._overlayPopupDelayer.close(() => {
			this._options.onSetOverlayPopup();
		});
	}

	protected _handleInternalLinkClick(link: HTMLAnchorElement) {
		let href = this._getInternalLinkHref(link);
		if (!href) {
			return;
		}
		if (this._options.platform !== 'android' || !this._getHrefTarget(href, true)) {
			this.navigate({ href });
			return;
		}
		const from = this._getHistoryLocation();
		this._onManualNavigation();
		const to = { href };
		this.navigate(to, { behavior: 'instant', skipHistory: true });
		if (from) {
			const destination = this._getHistoryLocation();
			if (destination && (destination.pageNumber !== from.pageNumber
					|| destination.cfiElementOffset !== from.cfiElementOffset)) {
				this._history.saveNavigation(from, destination);
			}
		}
	}

	protected override _handleClick(event: PointerEvent) {
		super._handleClick(event);

		if (event.defaultPrevented || event.button !== 0) {
			return;
		}

		let target = event.target as Element;
		if (!this._isFixedLayout
				&& target.tagName === 'IMG'
				&& target.classList.contains('clickable-image')
				&& (target as HTMLImageElement).naturalWidth
				&& (target as HTMLImageElement).naturalHeight) {
			let img = target as HTMLImageElement;
			let rect = img.getBoundingClientRect();
			this._options.onSetOverlayPopup({
				type: 'image',
				src: img.currentSrc || img.src,
				title: img.title,
				alt: img.alt,
				rect: [rect.left, rect.top, rect.right, rect.bottom],
			});
			event.preventDefault();
		}
	}

	protected override _handleKeyDown(event: KeyboardEvent) {
		let { key } = event;

		super._handleKeyDown(event);
		if (event.defaultPrevented) {
			return;
		}

		// These keypresses scroll the content and should change focus for screen readers
		if (!event.shiftKey && ['ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End'].includes(key)) {
			this._a11yShouldFocusVirtualCursorTarget = true;
		}

		if (!event.shiftKey) {
			if (key == 'ArrowLeft') {
				this._onManualNavigation();
				this.flow.navigateLeft();
				event.preventDefault();
				return;
			}
			if (key == 'ArrowRight') {
				this._onManualNavigation();
				this.flow.navigateRight();
				event.preventDefault();
				// eslint-disable-next-line no-useless-return
				return;
			}
		}
	}

	protected override _updateViewState() {
		let cfi;
		if (this.flow.startCFI) {
			cfi = shortenCFI(this.flow.startCFI.toString(true));
		}
		else if (this.flow.startRangeIsBeforeFirstMapping) {
			cfi = '_start';
		}
		let viewState: EPUBViewState = {
			scale: Math.round(this.scale * 1000) / 1000, // Three decimal places
			cfi,
			cfiElementOffset: this.flow.startCFIOffset ?? undefined,
			savedPageMapping: this.pageMapping.toJSON(),
			flowMode: this.flowMode,
			spreadMode: this.spreadMode,
			appearance: this.appearance,
		};
		this._options.onChangeViewState(viewState);
	}

    override setAnnotations(annotations: WADMAnnotation[]) {
        super.setAnnotations(annotations);
        if (this.initialized && this.flow && this._options.platform === 'android') this._updateViewStats();
    }

    private _progressOutline?: OutlineItem[];
    private _progressAnnotations?: typeof this._annotations;
    private _progressMapping?: PageMapping;
    private _progressMarkers: NonNullable<ViewStats['epubProgressMarkers']> = [];

    private _bookmarkProgressRange(annotation: WADMAnnotation, mount = false) {
        const selector = annotation.position;
        if (!isReaderBookmark(annotation) || selector?.type !== 'FragmentSelector'
                || selector.conformsTo !== FragmentSelectorConformsTo.EPUB3 || selector.refinedBy
                || typeof selector.value !== 'string' || !/^epubcfi\(.+\)$/.test(selector.value)) return null;
        try {
            return this.getRange(selector.value, mount);
        } catch {
            return null;
        }
    }

    private _getProgressMarkers(): ViewStats['epubProgressMarkers'] {
        if (this._options.platform !== 'android') return;
        if (this._progressOutline === this._outline && this._progressAnnotations === this._annotations
                && this._progressMapping === this.pageMapping) return this._progressMarkers;
        this._progressOutline = this._outline;
        this._progressAnnotations = this._annotations;
        this._progressMapping = this.pageMapping;
        const markers: NonNullable<ViewStats['epubProgressMarkers']> = [];
        const lastPage = Math.max(1, this.pageMapping.length - 1);
        const fraction = (range: AbstractRange) => {
            const index = this.pageMapping.getPageIndex(range);
            // Valid front matter can precede the first mapped page. Only a
            // resolved anchor may use the beginning of the track.
            return index == null || index < 0 ? 0 : index / lastPage;
        };
        const addOutline = (items: OutlineItem[], parentId?: string, root?: string, depth = 0) => {
            for (const [index, item] of items.entries()) {
                const id = parentId ? `${parentId}.${index}` : `toc:${index}`;
                const rootId = root ?? id;
                const href = item.location.href;
                const target = href && this._getHrefTarget(href, true);
                if (href && target) {
                    const range = this._iframeDocument.createRange();
                    range.selectNodeContents(target);
                    range.collapse(true);
                    markers.push({ kind: 'chapter', id, parentId, rootId, depth, locator: href,
                        title: item.title, fraction: fraction(range) });
                }
                if (item.items) addOutline(item.items, id, rootId, depth + 1);
            }
        };
        addOutline(this._outline ?? []);
        for (const annotation of this._annotations) {
            const range = this._bookmarkProgressRange(annotation);
            if (!range) continue;
            markers.push({ kind: 'bookmark', id: annotation.id,
                locator: (annotation.position as FragmentSelector).value, title: annotation.comment ?? '',
                fraction: fraction(range), color: bookmarkColor(annotation) });
        }
        this._progressMarkers = markers;
        return markers;
    }

    private _chapterMarkerRange(target: HTMLElement): Range | null {
        const doc = target.ownerDocument;
        const walker = doc.createTreeWalker(target, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const text = node.nodeValue ?? '';
            const offset = text.search(/\S/u);
            if (offset < 0) continue;
            const range = doc.createRange();
            range.setStart(node, offset);
            range.setEnd(node, offset + (text.codePointAt(offset)! > 0xffff ? 2 : 1));
            return range;
        }
        return null;
    }

    navigateProgressMarker(kind: string, id: string, locator: string): boolean {
        if (this._disposed || !this.initialized) return false;
        const marker = this._getProgressMarkers()?.find(m => m.kind === kind && m.id === id && m.locator === locator);
        if (!marker) return false;
        const options: NavigateOptions = this.flowMode === 'paginated'
            ? { block: 'center', behavior: 'auto' }
            : { block: 'start', behavior: 'auto', offsetBlock: this._options.viewportInsets?.top ?? 0 };
        if (marker.kind === 'chapter') {
            const target = this._getHrefTarget(marker.locator, true);
            if (!target) return false;
            const index = EPUBView.getContainingSectionIndex(target);
            if (index == null) return false;
            this._sectionRenderers[index]?.mount();
            const firstCharacter = this._chapterMarkerRange(target);
            this._onManualNavigation();
            this._lastNavigationTime = Date.now();
            this.flow.scrollIntoView(firstCharacter ?? target, options);
            if (firstCharacter) {
                const selector = this.toSelector(firstCharacter);
                if (selector) this.setSpotlight(SpotlightKey.Navigation, selector);
            }
            return true;
        }
        const annotation = this._annotationsByID.get(marker.id);
        const range = annotation && this._bookmarkProgressRange(annotation, true);
        if (!range || !annotation) return false;
        const start = range.toRange();
        collapseToOneCharacter(start);
        this._onManualNavigation();
        this._lastNavigationTime = Date.now();
        this.flow.scrollIntoView(start, options);
        this.setSpotlight(SpotlightKey.Navigation, annotation.position);
        return true;
    }

    private _screenLayout?: ScreenPageLayout;
    private _screenLayoutFlow?: Flow;
    private _screenLayoutKey?: string;
    private _screenLayoutMarkers?: NonNullable<ViewStats['epubProgressMarkers']>;
    private _screenMarkers?: NonNullable<ViewStats['epubProgressMarkers']>;
    private _screenLayoutRequest = 0;

    private _measureScreenLayout(markers: NonNullable<ViewStats['epubProgressMarkers']>) {
        const doc = this._iframeDocument;
        const key = JSON.stringify([this.flowMode, this.spreadMode, this.scale, this.appearance,
            this._iframe.clientWidth, this._iframe.clientHeight, this._options.viewportInsets]);
        if (this._screenLayoutFlow === this.flow && this._screenLayoutKey === key
                && this._screenLayoutMarkers === markers) return;
        this._screenLayoutFlow = this.flow;
        this._screenLayoutKey = key;
        this._screenLayoutMarkers = markers;
        this._screenLayout = undefined;
        this._screenMarkers = undefined;
        const request = ++this._screenLayoutRequest;
        void doc.fonts.ready.then(() => {
            if (this._disposed || request !== this._screenLayoutRequest) return;
            const targets = markers.flatMap(marker => {
                const target = marker.kind === 'chapter' ? this._getHrefTarget(marker.locator, true) : null;
                const chapterStart = target && this._chapterMarkerRange(target);
                const range = chapterStart ? new PersistentRange(chapterStart)
                    : marker.kind === 'bookmark' ? this.getRange(marker.locator) : null;
                return range ? [{ id: marker.id, range }] : [];
            });
            const measurement = this.flow.measureScreenPages(targets);
            const measure = () => {
                if (this._disposed || request !== this._screenLayoutRequest) return;
                const deadline = this._iframeWindow.performance.now() + 6;
                do {
                    const result = measurement.next();
                    if (result.done) {
                        this._screenLayout = result.value;
                        const divisor = Math.max(1, result.value.count - 1);
                        this._screenMarkers = markers.map(marker => {
                            const page = result.value.markers.get(marker.id);
                            return page === undefined ? marker : { ...marker, fraction: page / divisor };
                        });
                        this._updateViewStats();
                        return;
                    }
                } while (this._iframeWindow.performance.now() < deadline);
                this._iframeWindow.requestAnimationFrame(measure);
            };
            this._iframeWindow.requestAnimationFrame(measure);
        });
    }

    navigateScreenPage(page: number) {
        (this as any)._overview?.close();
        const layout = this._screenLayout;
        if (!layout || !Number.isInteger(page) || page < 0 || page >= layout.count) return false;
        layout.navigate(page);
        return true;
    }

	// View stats provide information about the view
	protected override _updateViewStats() {
		let startRange = this.flow.startRange;
		let pageIndex = startRange && this.pageMapping.getPageIndex(startRange);
		let pageLabel = startRange && this.pageMapping.getPageLabel(startRange);
		let canNavigateToPreviousPage = this.flow.canNavigateToPreviousPage();
		let canNavigateToNextPage = this.flow.canNavigateToNextPage();
        const markers = this._getProgressMarkers();
        if (markers && this.initialized) this._measureScreenLayout(markers);
		let viewStats: ViewStats = {
			pageIndex: pageIndex ?? undefined,
            epubProgressMarkers: this._screenMarkers ?? markers,
            epubScreenPageIndex: this._screenLayout?.current(),
            epubScreenPageCount: this._screenLayout?.count,
			pageLabel: pageLabel ?? '',
			pagesCount: this.pageMapping.length,
			usePhysicalPageNumbers: this.pageMapping.isPhysical,
			canCopy: !!this._selectedAnnotationIDs.length || !(this._iframeWindow.getSelection()?.isCollapsed ?? true),
			canZoomIn: this.scale === undefined || this.scale < this.MAX_SCALE,
			canZoomOut: this.scale === undefined || this.scale > this.MIN_SCALE,
			canZoomReset: this.scale !== undefined && this.scale !== 1,
			canNavigateBack: this._history.canNavigateBack,
			canNavigateForward: this._history.canNavigateForward,
			canNavigateToFirstPage: canNavigateToPreviousPage,
			canNavigateToLastPage: canNavigateToNextPage,
			canNavigateToPreviousPage,
			canNavigateToNextPage,
			canNavigateToPreviousSection: this.canNavigateToPreviousSection(),
			canNavigateToNextSection: this.canNavigateToNextSection(),
			flowMode: this.flowMode,
			spreadMode: this.spreadMode,
			appearance: this.appearance,
			fixedLayout: this._isFixedLayout,
			outlinePath: Date.now() - this._lastNavigationTime > 1500 ? this._getOutlinePath() : undefined,
		};
		this._options.onChangeViewStats(viewStats);
		this.a11yRecordCurrentPage();
	}

	protected override _handleViewUpdate() {
		if (!this.initialized) {
			return;
		}
		super._handleViewUpdate();
        this.bookmarkColors?.checkAnchor();
		this.flow.invalidate();
	}

	protected _openFootnoteOverlayPopup(link: HTMLAnchorElement, element: Element) {
		let doc = document.implementation.createHTMLDocument();

		doc.documentElement.dataset.colorScheme = this._iframeDocument.documentElement.dataset.colorScheme;

		let css = '';
		for (let sheet of [...this._iframeDocument.styleSheets, ...this._iframeDocument.adoptedStyleSheets]) {
			for (let rule of sheet.cssRules) {
				css += rule.cssText + '\n\n';
			}
		}
		css += `
			:root {
				--content-scale: ${this.scale};
				--content-font-family: ${this._iframeDocument.documentElement.style.getPropertyValue('--content-font-family')};
				--selection-color: ${this._iframeDocument.documentElement.style.getPropertyValue('--selection-color')};
				--background-color: ${this._iframeDocument.documentElement.style.getPropertyValue('--background-color')};
				--text-color: ${this._iframeDocument.documentElement.style.getPropertyValue('--text-color')};
			}
		`;

		let cspMeta = doc.createElement('meta');
		cspMeta.setAttribute('http-equiv', 'Content-Security-Policy');
		cspMeta.setAttribute('content', this._getCSP());
		doc.head.prepend(cspMeta);

		let container = doc.createElement('div');

		let handledIbid = false;
		let ibidRe = /\bIbid\b/;

		let current = element;
		let currentClone = current.cloneNode(true) as HTMLElement;
		while (!current.classList.contains('section-container')) {
			let parent = current.parentElement;
			if (!parent) {
				break;
			}
			let parentClone = parent.cloneNode(false) as HTMLElement;
			parentClone.appendChild(currentClone);

			// If the current footnote contains "Ibid", keep prepending previous siblings
			// until we find one that doesn't
			if (!handledIbid
					&& current.previousElementSibling
					&& current.textContent
					&& ibidRe.test(current.textContent)) {
				do {
					current = current.previousElementSibling;
					let currentClone = current.cloneNode(true) as HTMLElement;
					parentClone.prepend(currentClone);
				}
				while (current.previousElementSibling?.textContent
					&& ibidRe.test(current.previousElementSibling.textContent));
				handledIbid = true;
			}

			currentClone = parentClone;
			current = parent;
		}
		container.append(currentClone);

		for (let link of container.querySelectorAll('a')) {
			if (!this._isExternalLink(link)) {
				link.removeAttribute('href');
			}
		}

		doc.body.append(container);
		let content = new XMLSerializer().serializeToString(doc);

		let domRect = link.getBoundingClientRect();
		let rect: ArrayRect = [domRect.left, domRect.top, domRect.right, domRect.bottom];

		let overlayPopup = {
			type: 'footnote',
			content,
			css,
			rect,
			ref: link
		} satisfies OverlayPopupParams;
		this._options.onSetOverlayPopup(overlayPopup);
	}

	protected _isFootnoteLink(link: HTMLAnchorElement, target: Element): boolean {
		// Modeled on Calibre's heuristic
		// https://github.com/kovidgoyal/calibre/blob/87f4c08c16b07058dd25733eb5c30022246a66f2/src/pyj/read_book/footnotes.pyj#L32

		if (link.getAttributeNS('http://www.idpf.org/2007/ops', 'type') === 'noteref') {
			return true;
		}
		let roles = link.role?.split(' ') ?? [];
		if (roles.includes('doc-noteref') || roles.includes('doc-biblioref') || roles.includes('doc-glossref')) {
			return true;
		}
		if (roles.includes('doc-link')) {
			return false;
		}

		// Check if element has super/subscript alignment
		let elem: HTMLElement | null = link;
		let remainingDepth = 3;
		while (elem && remainingDepth > 0) {
			let style = getComputedStyle(elem);
			if (!['inline', 'inline-block'].includes(style.display)) {
				break;
			}
			if (['sub', 'super', 'top', 'bottom'].includes(style.verticalAlign)) {
				return true;
			}

			elem = elem.parentElement;
			remainingDepth--;
		}

		// Check if it has a single child with super/subscript alignment
		if (link.innerText.trim() && link.children.length === 1) {
			let style = getComputedStyle(link.children[0]);
			if (['inline', 'inline-block'].includes(style.display)
					&& ['sub', 'super', 'top', 'bottom'].includes(style.verticalAlign)) {
				return true;
			}
		}

		// Check if it has a link back to the original link
		let sectionIndex = link.closest('[data-section-index]')?.getAttribute('data-section-index');
		let section = sectionIndex && this.book.spine.get(sectionIndex);
		if (!section) {
			return false;
		}
		for (let linkInTarget of target.querySelectorAll('a')) {
			let linkInTargetHref = this._getInternalLinkHref(linkInTarget);
			if (!linkInTargetHref) {
				continue;
			}
			let [pathname, hash] = this._splitHref(linkInTargetHref);
			if (pathname === section.href && hash === link.id) {
				return true;
			}
		}

		return false;
	}

	protected _getFootnoteTargetElement(link: HTMLAnchorElement) {
		let href = this._getInternalLinkHref(link);
		if (!href) {
			return null;
		}
		let [pathname, hash] = this._splitHref(href);
		if (!pathname || !hash) {
			return null;
		}
		let section = this.book.spine.get(pathname);
		if (!section) {
			return null;
		}
		let target = this._sectionRenderers[section.index].container
			.querySelector('[id="' + CSS.escape(hash) + '"]');
		if (!target) {
			return null;
		}

		let epubType = target.getAttributeNS('http://www.idpf.org/2007/ops', 'type');
		if (!epubType || !['footnote', 'rearnote', 'note'].includes(epubType)) {
			target = getContainingBlock(target) || target;
		}

		if (!this._isFootnoteLink(link, target)) {
			return null;
		}
		return target;
	}

	// ***
	// Setters that get called once there are changes in reader._state
	// ***

	// Unlike annotation, selection and overlay popups, find popup open state is determined
	// with .open property. All popup properties are preserved even when it's closed
	async setFindState(state: FindState, selectAgain = false) {
		let previousState = this._findState;
		this._findState = state;
		if (!state.active && previousState && previousState.active !== state.active) {
			console.log('Closing find popup');
			if (this._find) {
				this._find.cancel();
				this._find = null;
				this._handleViewUpdate();
			}
		}
		else if (state.active) {
			if (!this._find
					|| !previousState
					|| previousState.query !== state.query
					|| previousState.caseSensitive !== state.caseSensitive
					|| previousState.entireWord !== state.entireWord
					|| previousState.active !== state.active) {
				console.log('Initiating new search', state);
				this._find?.cancel();
				this._find = new EPUBFindProcessor({
					view: this,
					findState: { ...state },
					onSetFindState: (result) => {
						this._options.onSetFindState({
							...state,
							result: {
								total: result.total,
								index: result.index,
								snippets: result.snippets,
								annotation: (
									result.range
									&& this.getAnnotationFromRange(result.range.toRange(), 'highlight')
								) ?? undefined,
								currentPageLabel: result.range ? this.pageMapping.getPageLabel(result.range.toRange()) : null,
								currentSnippet: result.snippets[result.index]
							}
						});
						if (result.range) {
							// Record the result that screen readers should focus on after search popup is closed
							this._a11yVirtualCursorTarget = getStartElement(result.range);
						}
					},
				});
				let startRange = (this.flow.startRange && new PersistentRange(this.flow.startRange)) ?? undefined;
				let onFirstResult = () => this.findNext();
				await this._find.run(startRange, onFirstResult);
			}
			else {
				if (previousState && previousState.highlightAll !== state.highlightAll) {
					this._find.findState.highlightAll = state.highlightAll;
					this._find.updateFindState();
					this._renderAnnotations();
				}
				if (previousState && state.index !== null && (selectAgain || previousState.index !== state.index)) {
					console.log('Navigate to result', state.index);
					let result = await this._find.setPosition(state.index);
					if (result) {
						this.flow.scrollIntoView(result.range);
					}
					this._renderAnnotations();
				}
			}
		}
	}

	setFlowMode(flowMode: FlowMode) {
        (this as any)._overview?.close();
		if (flowMode == this.flowMode) {
			return;
		}

		this._keepPosition(() => {
			if (this.flow) {
				this.flow.destroy();
			}
			this.flowMode = flowMode;
			this.flow = new (flowMode == 'paginated' ? PaginatedFlow : ScrolledFlow)({
				view: this,
				iframe: this._iframe,
				onUpdateViewState: () => this._updateViewState(),
				onUpdateViewStats: () => this._updateViewStats(),
				onViewUpdate: () => this._handleViewUpdate(),
				onPushHistoryPoint: (transient) => {
					this._pushHistoryPoint(transient);
				},
				onManualNavigation: () => this._onManualNavigation(),
			});
			this.flow.setSpreadMode(this.spreadMode);
		});
		this._handleViewUpdate();
	}

	setSpreadMode(spreadMode: SpreadMode) {
		if (spreadMode !== SpreadMode.None && spreadMode !== SpreadMode.Odd) {
			throw new Error('Unsupported spread mode');
		}
		if (this._isFixedLayout && spreadMode !== SpreadMode.None) {
			console.error('Unsupported spread mode in fixed-layout book');
			return;
		}

		if (spreadMode == this.spreadMode) {
			return;
		}

		this._keepPosition(() => {
			this.spreadMode = spreadMode;
			this.flow?.setSpreadMode(spreadMode);
		});
		this._handleViewUpdate();
	}

    private _balancePageFrame() {
        const root = this._iframeDocument.documentElement;
        root.style.setProperty('--reader-line-balance', '0px');
        if (this._options.platform !== 'android' || this._isFixedLayout || !this._iframeWindow.getComputedStyle(this._iframeDocument.body).writingMode.startsWith('horizontal') || this.flowMode !== 'paginated') return;
        const paragraph = this._iframeDocument.querySelector('replaced-body p');
        if (!paragraph) return;
        const style = this._iframeWindow.getComputedStyle(this._iframeDocument.body);
        const margin = parseFloat(style.marginTop), bottom = parseFloat(style.marginBottom);
        const lineHeight = parseFloat(this._iframeWindow.getComputedStyle(paragraph).lineHeight);
        const balance = Math.max(0, pageLineBalance(this._iframeWindow.innerHeight, margin, lineHeight, bottom));
        root.style.setProperty('--reader-line-balance', balance + 'px');
    }

    override setAppearance(partialAppearance: Partial<ReflowableAppearance>) {
        if (Object.entries(partialAppearance).every(([key,value]) => value === (this.appearance as any)?.[key])) return;
        const fontChanged = Object.prototype.hasOwnProperty.call(partialAppearance,'fontFamily')
            && partialAppearance.fontFamily !== this.appearance?.fontFamily;
        const cfi = this.flow?.startCFI?.toString(), offset = this.flow?.startCFIOffset;
        const revision = ++this._appearanceRevision;
        this._keepPosition(() => { super.setAppearance(partialAppearance); this._balancePageFrame(); });
        if (fontChanged && cfi && this._options.platform === 'android') {
            this._iframeWindow.requestAnimationFrame(() => {
                this._iframeDocument.fonts.ready.then(() => {
                    if (!this._disposed && revision === this._appearanceRevision) this.navigate(
                        {pageNumber:cfi}, {skipHistory:true,behavior:'auto',offsetBlock:offset ?? undefined,keepAnchor:true});
                });
            });
        }
    }

    protected override _onManualNavigation() {
        this._appearanceRevision++;
        super._onManualNavigation();
    }

    override destroy() {
        this._disposed = true; this._appearanceRevision++;
        this.bookmarkColors?.destroy();
        this._resizeIframeTrailing.cancel();
        this._iframeDocument?.removeEventListener('visibilitychange', this._onFocusReturn);
        this._iframeWindow?.removeEventListener('focus', this._onFocusReturn);
        window.removeEventListener('focus', this._onFocusReturn);
        super.destroy();
    }

	// ***
	// Public methods to control the view from the outside
	// ***

	async findNext() {
		console.log('Find next');
		if (this._find) {
			let processor = this._find;
			let result = await processor.next();
			if (result) {
				this.flow.scrollIntoView(result.range);
			}
			this._renderAnnotations();
		}
	}

	async findPrevious() {
		console.log('Find previous');
		if (this._find) {
			let processor = this._find;
			let result = await processor.prev();
			if (result) {
				this.flow.scrollIntoView(result.range);
			}
			this._renderAnnotations();
		}
	}

	// Place virtual cursor to the top of the current page.
	// Debounce to not run this on every view stats update.
	protected a11yRecordCurrentPage = debounce(() => {
		if (!this.flow.startRange) return;
		// Do not interfere with marking search results as virtual cursor targets
		if (this._findState?.active) return;
		let node = this.flow.startRange.startContainer;
		this._a11yVirtualCursorTarget = closestElement(node);
		if (this._a11yShouldFocusVirtualCursorTarget) {
			this._a11yShouldFocusVirtualCursorTarget = false;
			placeA11yVirtualCursor(this._a11yVirtualCursorTarget);
		}
	}, A11Y_VIRT_CURSOR_DEBOUNCE_LENGTH);

	protected _setScale(scale: number) {
		this._keepPosition(() => {
			this.scale = scale;
			this._iframeDocument.documentElement.style.setProperty('--content-scale', String(scale));
			this.flow?.setScale(scale);
		});
	}

	override navigate(location: NavLocation, options: NavigateOptions = {}) {
		console.log('Navigating to', location);
		this._lastNavigationTime = Date.now();

		options.behavior ||= 'smooth';

		if (location.pageNumber) {
			options.block ||= 'start';

			let range;
			if (location.pageNumber.startsWith('epubcfi(')) {
				range = this.getRange(location.pageNumber, true);
			}
			else {
				if (this.flow.startRange && this.pageMapping.getPageLabel(this.flow.startRange) === location.pageNumber) {
					console.log('Already on page', location.pageNumber);
					return;
				}
				range = this.pageMapping.getRange(location.pageNumber);
			}

			if (!range) {
				console.error('Unable to find range');
				return;
			}
			options.offsetBlock ??= location.cfiElementOffset;
			this.flow.scrollIntoView(range, options);
		}
		else if (typeof location.pageIndex === 'number') {
			options.block ||= 'start';

			if (this.flow.startRange && this.pageMapping.getPageIndex(this.flow.startRange) === location.pageIndex) {
				console.log('Already on page', location.pageNumber);
				return;
			}
			let range = Array.from(this.pageMapping.ranges())[location.pageIndex];
			if (!range) {
				console.error('Unable to find range');
				return;
			}
			this.flow.scrollIntoView(range, options);
		}
		else if (location.href) {
			options.block ||= 'start';

			let target = this._getHrefTarget(location.href);
			if (target) {
				this.flow.scrollIntoView(target, options);
				if (target !== target.closest('.section-container')) {
					let range = this._iframeDocument.createRange();
					// Rough, but try not to highlight a huge area
					if (target.firstElementChild && target.innerHTML.length > 1000) {
						range.selectNode(target.firstElementChild || target.firstChild);
					}
					else {
						range.selectNode(target);
					}
					let selector = this.toSelector(range);
					if (selector) {
						this.setSpotlight(SpotlightKey.Navigation, selector);
					}
				}
			}
		}
		else {
			super.navigate(location, options);
		}
	}

	navigateToFirstPage() {
		this._onManualNavigation();
		this.flow.navigateToFirstPage();
	}

	navigateToLastPage() {
		this._onManualNavigation();
		this.flow.navigateToLastPage();
	}

	// Top-level SDT block index for whatever's currently visible, or null.
	// Used to pick the Read Aloud starting segment.
	getVisibleBlockIndex(sdtData: StructuredDocumentText | null): number | null {
		let cfi = this.flow.startCFI?.toString(true);
		if (!cfi || !sdtData) return null;
		// Walk back-to-front so we land on the latest block whose anchor's
		// CFI is contained in the current page CFI range.
		for (let i = sdtData.content.length - 1; i >= 0; i--) {
			let block = sdtData.content[i];
			if (block.flowClass === 'excluded' || !block.anchor
					|| !('selectorMap' in block.anchor)
					|| typeof block.anchor.selectorMap !== 'string') {
				continue;
			}
			if (cfiStartsWithSelectorMap(cfi, block.anchor.selectorMap)) {
				return i;
			}
		}
		return null;
	}

	canNavigateToPreviousPage() {
		return this.flow.canNavigateToPreviousPage();
	}

	canNavigateToNextPage() {
		return this.flow.canNavigateToNextPage();
	}

	navigateToPreviousPage() {
		this._onManualNavigation();
		this.flow.navigateToPreviousPage();
	}

	navigateToNextPage() {
		this._onManualNavigation();
		this.flow.navigateToNextPage();
	}

	canNavigateToPreviousSection() {
		return !!this.flow.startSection?.prev();
	}

	canNavigateToNextSection() {
		return !!this.flow.startSection?.next();
	}

	navigateToPreviousSection() {
		let section = this.flow.startSection?.prev();
		if (section) {
			this.navigate({ href: section.href });
		}
	}

	navigateToNextSection() {
		let section = this.flow.startSection?.next();
		if (section) {
			this.navigate({ href: section.href });
		}
	}

	async print() {
		// It's going to get ugly in here, so hide the iframe
		this._iframe.classList.remove('loaded');

		// Mount all views
		let renderersToMount = this._sectionRenderers.filter(view => !view.mounted);
		for (let renderer of renderersToMount) {
			renderer.mount();
		}

		// Wait for all images to load
		await Promise.allSettled(
			Array.from(this._iframeDocument.images)
				.map(image => image.decode())
		);

		if (typeof this._iframeWindow.zoteroPrint === 'function') {
			await this._iframeWindow.zoteroPrint({
				overrideSettings: {
					// Set title based on the book's title
					title: this.book.packaging.metadata.title || '',
					// Remove the frame's URL
					docURL: '',
					// And disable printing either of those things in the margins by default
					headerStrLeft: '',
					headerStrCenter: '',
					headerStrRight: '',
					footerStrLeft: '',
					footerStrCenter: '',
					footerStrRight: '',
				}
			});
		}
		else {
			this._iframeWindow.print();
		}

		// Unmount the views that weren't mounted before
		for (let view of renderersToMount) {
			view.unmount();
		}

		this._iframe.classList.add('loaded');
	}

	setSidebarOpen(_sidebarOpen: boolean) {
		window.dispatchEvent(new Event('resize'));
	}

	get renderers(): SectionRenderer[] {
		return this._sectionRenderers;
	}

	static getContainingSectionIndex(rangeOrNode: Range | PersistentRange | Node): number | null {
		let elem;
		if ('nodeType' in rangeOrNode) {
			elem = closestElement(rangeOrNode);
		}
		else {
			elem = closestElement(rangeOrNode.startContainer.childNodes[rangeOrNode.startOffset] || rangeOrNode.startContainer);
		}
		elem = elem?.closest('[data-section-index]');
		if (!elem) {
			return null;
		}
		return parseInt(elem.getAttribute('data-section-index')!);
	}

	private static _compareSectionIndices(a: Range | PersistentRange | Node, b: Range | PersistentRange | Node): number {
		let aSectionIndex = this.getContainingSectionIndex(a);
		if (aSectionIndex === null) {
			throw new Error('a is not inside a section');
		}
		let bSectionIndex = this.getContainingSectionIndex(b);
		if (bSectionIndex === null) {
			throw new Error('b is not inside a section');
		}
		return aSectionIndex - bSectionIndex;
	}

	static compareBoundaryPoints(how: number, a: Range | PersistentRange, b: Range | PersistentRange): number {
		if (a.startContainer.getRootNode() !== b.startContainer.getRootNode()) {
			return this._compareSectionIndices(a, b) || -1;
		}
		return a.compareBoundaryPoints(how, b as Range);
	}

	static compareRangeToPoint(a: Range, b: Node, bOffset: number): number {
		if (a.startContainer.getRootNode() !== b.getRootNode()) {
			return this._compareSectionIndices(a, b) || -1;
		}
		return -a.comparePoint(b, bOffset);
	}

	static compareDocumentPositions(a: Node, b: Node): number {
		if (a.getRootNode() !== b.getRootNode()) {
			return this._compareSectionIndices(a, b) || -1;
		}
		return a.compareDocumentPosition(b);
	}
}

// Does `cfi` (assertion-free, with the `epubcfi(...)` wrapper) reach into the
// path described by `selectorMap`? Treats selectorMap as a step-aligned prefix
// so a different sibling step doesn't accidentally match via substring overlap.
function cfiStartsWithSelectorMap(cfi: string, selectorMap: string): boolean {
	let prefix = 'epubcfi(' + selectorMap;
	if (!cfi.startsWith(prefix)) return false;
	let next = cfi.charAt(prefix.length);
	// '/' continues into a deeper step; ':' introduces an offset; ',' starts a
	// CFI range; ')' closes the wrapper for an exact match.
	return next === '' || next === '/' || next === ':' || next === ',' || next === ')';
}

type FlowMode = 'paginated' | 'scrolled';

export const enum SpreadMode {
	Unknown = -1,
	None = 0,
	Odd = 1,
	Even = 2
}

export interface EPUBViewState extends DOMViewState {
	cfi?: string;
	cfiElementOffset?: number;
	savedPageMapping?: string;
	flowMode?: FlowMode;
	spreadMode?: SpreadMode;
}

export interface EPUBViewData {
	book?: Book;
}

export default EPUBView;
