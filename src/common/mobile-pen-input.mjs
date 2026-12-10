// Portable Android input ownership. No stroke/document data is logged or stored.
// Runs in capture before fitting, edge taps, selection and PDF.js touch handling.
export class MobilePenInput {
    constructor(win, { profile = {}, onTakeover = () => {}, onSignal = event => {}, onEraser = () => {}, onRoute = () => false, isReadingPen = () => false, isDrawingPen = () => !isReadingPen(), isPenHighlighting = () => false } = {}) {
        this.win = win; this.profile = profile; this.onTakeover = onTakeover;
        this.onSignal = onSignal; this.onEraser = onEraser; this.onRoute = onRoute; this.isReadingPen = isReadingPen;
        this.isPenHighlighting = isPenHighlighting;
        this.isDrawingPen = isDrawingPen;
        this.contacts = new Set(); this.blocked = new Set(); this.owner = null;
        this.until = 0; this.eraser = false; this.button = false; this.physical = false;
        this.listeners = [];
        for (const name of ['pointerdown','pointermove','pointerup','pointercancel','pointerover']) this.listen(name, e => this.pointer(e));
        for (const name of ['touchstart','touchmove','touchend','touchcancel']) this.listen(name, e => this.touch(e));
        this.listen('blur', event => { if (event.target && event.target !== this.win) return; if (this.owner !== null) this.onTakeover(); this.reset(); });
        this.listen('lostpointercapture', e => {
            if (this.owner !== e.pointerId) return;
            this.onTakeover(); this.owner = null; this.neutralContact = null; this.until = Date.now()+300; this.setEraser(false);
            this.syncReadingSelectionGuard();
        });
        for (const name of ['mousedown', 'click', 'contextmenu']) this.listen(name, event => {
            if (!(this.isReadingPen() || this.isPenHighlighting() || this.suppressPenTap) || this.isControl(event)) return;
            if (event.pointerType === 'pen' || this.guardsReadingSelection()
                    && (event.button !== 0 || event.sourceCapabilities?.firesTouchEvents)) this.stop(event);
        });
        this.listen('selectstart', event => {
            if (this.guardsReadingSelection() && !this.isControl(event)) this.stop(event);
        });
        this.listen('selectionchange', () => this.clearNativeReadingSelection(), win.document);
        this.listen('keydown', event => {
            if (this.guardsReadingSelection() && !this.isControl(event)
                    && (event.ctrlKey || event.metaKey) && event.key?.toLowerCase() === 'a') this.stop(event);
        });
        this.listen('pagehide', () => this.reset());
        this.listen('visibilitychange', () => { if (win.document.hidden) this.reset(); }, win.document);
        this.applyProfile(profile);
    }
    listen(name, fn, target = this.win) {
        target.addEventListener(name, fn, {capture:true,passive:false}); this.listeners.push([target,name,fn]);
    }
    get busy() { return this.owner !== null || Date.now() < this.until; }
    stop(e) { if (e.cancelable) e.preventDefault(); e.stopImmediatePropagation(); }
    isControl(event) {
        const selector = '.boox-highlight-palette, .boox-manual-crop, .motero-bookmark-picker, .motero-reading-progress, button, input, select, [role=toolbar]';
        return event.composedPath?.().some(target => target.matches?.(selector)) || event.target?.closest?.(selector);
    }
    guardsReadingSelection() {
        return ![...this.contacts].some(id => !this.blocked.has(id))
            && (this.neutralContact != null || this.isPenHighlighting());
    }
    clearNativeReadingSelection() {
        if (!this.guardsReadingSelection()) return;
        const selection = this.win.getSelection?.();
        if (selection && !selection.isCollapsed) selection.removeAllRanges();
    }
    syncReadingSelectionGuard() {
        this.win.document.documentElement.toggleAttribute('data-neutral-pen-selection', this.guardsReadingSelection());
        this.clearNativeReadingSelection();
    }
    route(e) {
        if (!this.onRoute(e)) return false;
        if (e.type === 'pointerdown' || e.type === 'pointermove') this.neutralContact = e.pointerId;
        else if (e.type === 'pointerup' || e.type === 'pointercancel') {
            this.neutralContact = null;
            this.suppressPenTap = true;
        }
        this.syncReadingSelectionGuard();
        return true;
    }
    pointer(e) {
        const down = e.type === 'pointerdown', up = e.type === 'pointerup' || e.type === 'pointercancel';
        if (down) this.suppressPenTap = false;
        const control = this.isControl(e);
        if (control && (e.pointerType !== 'pen' || down || this.owner === null)) return;
        if (e.pointerType === 'pen') {
            if (down && this.pendingRelease) this.finishRelease(this.pendingRelease.event);
            this.onSignal(e);
            const epoch = this.penEpoch = (this.penEpoch || 0) + 1;
            const physical = e.button === 5 || !!(e.buttons & 32);
            if (down && (this.isDrawingPen() || this.isPenHighlighting())) {
                // A new drawing contact recovers a lost release from the last pen.
                this.onTakeover();
                this.owner = e.pointerId;
            }
            if (this.owner !== null && this.owner !== e.pointerId) { this.stop(e); return; }
            if (up) {
                if (this.owner !== null) this.until = Date.now() + 300;
                this.owner = null;
                const cancelled = e.type === 'pointercancel';
                // Keep the contact's effective tool through its last sample.
                // Some pen drivers clear all button bits on tip-up.
                if (cancelled) this.button = false;
                this.physical = false;
                if (cancelled) this.toggle = false;
                const held = !cancelled && !!(e.buttons & (this.profile.buttonMask === 4 ? 4 : 2));
                this.pendingRelease = { event: e, epoch, held };
                // Keep a fallback for a release that never reaches the view.
                this.win.setTimeout(() => this.finishRelease(e), 0);
                if (this.route(e)) {
                    this.finishControlRelease(e);
                    this.stop(e);
                }
                return;
            }
            const button = !!(e.buttons & (this.profile.buttonMask === 4 ? 4 : 2));
            if (this.profile.eraserButtonMode === 'toggle') {
                if (button && !this.button) this.toggle = !this.toggle;
            }
            else this.toggle = false;
            this.button = button; this.physical = physical;
            this.setEraser(physical || !!this.toggle || (this.profile.eraserButtonMode !== 'toggle' && button), physical);
            if (down && this.isDrawingPen() || this.isPenHighlighting()
                    && (down || e.type === 'pointermove' && (e.buttons & 1 || e.pressure > 0))) {
                this.owner = e.pointerId;
                for (const id of this.contacts) this.blocked.add(id);
            }
            if (this.route(e)) this.stop(e);
            return;
        }
        if (e.pointerType === 'mouse' && down && this.owner !== null) { this.onTakeover(); this.reset(); }
        if (e.pointerType !== 'touch') return;
        if (down) { this.contacts.add(e.pointerId); if (this.busy) this.blocked.add(e.pointerId); }
        const suppress = this.blocked.has(e.pointerId) || this.busy;
        if (up) { this.contacts.delete(e.pointerId); this.blocked.delete(e.pointerId); }
        if (down || up) this.syncReadingSelectionGuard();
        if (suppress) this.stop(e);
    }
    touch(e) {
        // Suppress a palm through its release; new fingers work normally afterwards.
        const stylusTouch = [...(e.changedTouches || [])].some(touch => touch.touchType === 'stylus');
        if (this.busy || this.blocked.size || stylusTouch && (this.isReadingPen() || this.isPenHighlighting() || this.neutralContact != null)) this.stop(e);
    }
    finishRelease(event) {
        const release = this.pendingRelease;
        if (release?.event !== event) return;
        this.pendingRelease = null;
        if (this.owner !== null || release.epoch !== this.penEpoch) return;
        this.button = release.held;
        this.setEraser(!!this.toggle || (this.profile.eraserButtonMode !== 'toggle' && this.button));
    }
    finishControlRelease(event) {
        if (this.pendingRelease?.event !== event || this.owner !== null) return;
        // Opening a control with the pen is complete. Keep suppressing
        // contacts already classified as palms, while allowing a fresh tap.
        this.until = 0;
        this.finishRelease(event);
    }
    setEraser(active, physical = false) {
        if (this.eraser === active && !!this.reportedPhysical === physical && !!this.reportedHeld === this.button) return;
        this.eraser = active;
        this.reportedPhysical = physical;
        this.reportedHeld = this.button;
        this.onEraser(active, physical, this.button);
    }
    applyProfile(profile) {
        this.profile = profile || {};
        const root = this.win.document.documentElement;
        if (!this.style) {
            this.style = this.win.document.createElement('style');
            this.style.textContent = `
                :root[data-e-reader] *, :root[data-e-reader] *::before, :root[data-e-reader] *::after {
                    animation-duration:0s!important;transition-duration:0s!important;scroll-behavior:auto!important;
                }
                :root[data-pen-active] .textLayer, :root[data-pen-exclusive] .textLayer {touch-action:auto!important;}
                :root[data-neutral-pen-selection] :is(.textLayer, .sections) ::selection {background:transparent!important;color:inherit!important;}
                :root[data-e-reader] button, :root[data-e-reader] input {border-color:currentColor;}
            `;
            this.win.document.head.append(this.style);
        }
        root.toggleAttribute('data-e-reader', !!this.profile.eReader);
        root.toggleAttribute('data-pen-exclusive', !!this.profile.penOnly);
    }
    reset() {
        this.penEpoch = (this.penEpoch || 0) + 1;
        this.pendingRelease = null;
        this.owner = null; this.contacts.clear(); this.blocked.clear(); this.until = 0;
        this.button = false; this.toggle = false; this.physical = false; this.neutralContact = null; this.suppressPenTap = false; this.setEraser(false);
        this.syncReadingSelectionGuard();
    }
    destroy() { this.reset(); for (const [target,name,fn] of this.listeners) target.removeEventListener(name,fn,true); this.listeners = []; this.style?.remove(); }
}

const penTapSlop = 8;
const penMoved = (start, event) => Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) > penTapSlop;

/** Route passive and barrel-button contacts before document tap handlers. */
export function routeReadingPen(view, event) {
    const options = view._options;
    const gesture = view._directHighlight?.gesture;
    const armed = options.isPenHighlighting?.();
    if (event.type === 'pointerdown') {
        view._readingPen = null;
        if (!options.isPointerPen?.() || armed && view._directHighlight?.isRangeHandle?.(event)) return false;
        // The normal PDF/EPUB outside-tap handler owns the whole contact
        // while a quick palette is open and the barrel button is released.
        if (!armed && (view._booxReader?.palette || view._directHighlight?.host?.palette)) return false;
        const consumed = options.isReadingPen?.();
        // A passive pen tap can clear a selected range after its resize
        // handles have closed the quick palette.
        const dismissTap = consumed && !armed && event.isPrimary && event.button === 0
            && view._canDismissRangeWithPenTap?.(event) ? event : null;
        view._readingPen = { id: event.pointerId, consumed, dismissTap, start: null, moved: false };
    }
    const contact = view._readingPen;
    if (!contact || contact.id !== event.pointerId) return false;
    if (event.type === 'pointercancel' || !options.isPointerPen?.()) {
        gesture?.interrupted(event);
        view._readingPen = null;
        return contact.consumed;
    }
    if (event.type === 'pointerup') {
        if (contact.start && !gesture?.active && !contact.moved && event.timeStamp - contact.start.timeStamp < 350
                && !penMoved(contact.start, event)) {
            gesture?.reset();
            view._handleBarrelTap?.(event);
        }
        else if (contact.start) {
            gesture?.up(event);
        }
        else if (contact.dismissTap && event.timeStamp - contact.dismissTap.timeStamp < 350
                && !penMoved(contact.dismissTap, event) && view._canDismissRangeWithPenTap?.(event)) {
            options.onSelectAnnotations([], event);
        }
        view._readingPen = null;
    }
    else if ((event.type === 'pointermove' || event.type === 'pointerdown') && (armed || contact.start)) {
        // The barrel button starts highlighting. The same pen contact owns
        // the range until pointerup or cancellation, even after key release.
        if (!contact.start) {
            if (!contact.consumed && event.type === 'pointermove') view._penInput?.onTakeover();
            contact.consumed = true;
            contact.start = event;
            gesture?.reset();
            contact.waitingOnHighlight = !!view._directHighlight?.editableHighlightAt?.(event);
            gesture?.down(event, !contact.waitingOnHighlight, true);
        }
        else {
            contact.moved ||= penMoved(contact.start, event);
            if (contact.waitingOnHighlight && contact.moved && !gesture?.active) {
                contact.waitingOnHighlight = false;
                gesture?.reset();
                gesture?.down(contact.start, true, true);
            }
            gesture?.move(event);
        }
    }
    if (event.type === 'pointermove' && contact.dismissTap && penMoved(contact.dismissTap, event)) {
        contact.dismissTap = null;
    }
    return contact.consumed;
}
