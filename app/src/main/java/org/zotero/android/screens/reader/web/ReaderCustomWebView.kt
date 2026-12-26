package org.zotero.android.screens.reader.web

import android.content.Context
import android.util.AttributeSet
import android.view.ActionMode
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.webkit.WebView
import org.zotero.android.ereader.DeviceInput
import kotlin.math.abs

class ReaderCustomWebView(context: Context, attrs: AttributeSet? = null) : WebView(context, attrs) {

    private var readerBackground: Int? = null
    fun setReaderBackground(color: Int) {
        if (readerBackground == color) return
        readerBackground = color
        setBackgroundColor(color)
    }

    var selectionActionModeDelegate: ReaderSelectionActionModeDelegate? = null

    private var activeSelectionActionMode: ActionMode? = null

    var onUserGestureDetected: (() -> Unit)? = null
    var readerPointerMode = false
    var penAsTouch = false
    private var touchContact = false
    var passivePen = false
    var penControlsVisible = false
    var normalizeDrawingButton = false
    private var ignoreContact = false
    private var routePointerStylus = false
    private var gestureDownX = 0f
    private var gestureDownY = 0f
    private var gestureAlreadyReportedThisTouch = false
    private val touchSlop by lazy { ViewConfiguration.get(context).scaledTouchSlop }

    override fun dispatchHoverEvent(event: MotionEvent): Boolean {
        org.zotero.android.ereader.DeviceInput.motion(event)
        return super.dispatchHoverEvent(event)
    }
    override fun dispatchGenericMotionEvent(event: MotionEvent): Boolean {
        // DashboardActivity observes the raw press first. Keep WebView's
        // secondary-button selection path out of the neutral drawing stream.
        if ((readerPointerMode || normalizeDrawingButton) && DeviceInput.isStylusButtonEvent(event)) return true
        return super.dispatchGenericMotionEvent(event)
    }

    override fun dispatchTouchEvent(ev: MotionEvent): Boolean {
        if ((readerPointerMode || normalizeDrawingButton) && DeviceInput.isStylusButtonEvent(ev)) return true
        when (ev.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                val stylus = DeviceInput.isStylusMotion(ev, 0)
                touchContact = stylus && penAsTouch && !DeviceInput.isEraserButtonHeld
                ignoreContact = stylus && passivePen && !penControlsVisible && !DeviceInput.isEraserButtonHeld
                routePointerStylus = stylus && (readerPointerMode ||
                    normalizeDrawingButton && ev.getToolType(0) != MotionEvent.TOOL_TYPE_ERASER)
                gestureDownX = ev.x
                gestureDownY = ev.y
                gestureAlreadyReportedThisTouch = false
            }

            MotionEvent.ACTION_POINTER_DOWN -> {
                // Resizing the WebView during a pinch interrupts PDF.js zoom.
                gestureAlreadyReportedThisTouch = true
            }

            MotionEvent.ACTION_MOVE -> {
                // The Reader starts hold-and-drag highlighting after 250 ms.
                // Keep the layout stable for that gesture and native long-press selection.
                if (!gestureAlreadyReportedThisTouch && ev.pointerCount == 1 &&
                    (touchContact || ev.getToolType(0) == MotionEvent.TOOL_TYPE_FINGER) &&
                    (!touchContact || !DeviceInput.isEraserButtonHeld) &&
                    ev.eventTime - ev.downTime < 200L &&
                    (abs(ev.x - gestureDownX) > touchSlop || abs(ev.y - gestureDownY) > touchSlop)
                ) {
                    gestureAlreadyReportedThisTouch = true
                    onUserGestureDetected?.invoke()
                }
            }
        }
        // Keep Chromium on one input type throughout a contact. If the barrel
        // is pressed mid-drag, cancel touch before starting the pen selection.
        if (touchContact) {
            val takeover = ev.actionMasked == MotionEvent.ACTION_MOVE &&
                ev.pointerCount == 1 && DeviceInput.isEraserButtonHeld
            val touch = pointerPenEvent(ev, asTouch = true)
            if (takeover) touch.action = MotionEvent.ACTION_CANCEL
            val handled = try { super.dispatchTouchEvent(touch) } finally { touch.recycle() }
            if (takeover || ev.actionMasked == MotionEvent.ACTION_UP || ev.actionMasked == MotionEvent.ACTION_CANCEL) {
                touchContact = false
                routePointerStylus = takeover
            }
            if (!takeover) return handled
            ignoreContact = true
        }
        if (ignoreContact) {
            if (ev.actionMasked == MotionEvent.ACTION_MOVE && DeviceInput.isEraserButtonHeld && ev.pointerCount == 1) {
                // Start a real selection at the first held sample, never replay the passive trail.
                ignoreContact = false
                val down = pointerPenEvent(ev)
                down.action = MotionEvent.ACTION_DOWN
                try { super.dispatchTouchEvent(down) } finally { down.recycle() }
            }
            if (ev.actionMasked == MotionEvent.ACTION_UP || ev.actionMasked == MotionEvent.ACTION_CANCEL) {
                ignoreContact = false
                routePointerStylus = false
            }
            return true
        }
        if (!routePointerStylus) return super.dispatchTouchEvent(ev)
        // The native bridge carries the barrel state without exposing a secondary
        // mouse button to Chromium in either toolbar state.
        val contact = if (ev.buttonState and DeviceInput.stylusButtonBits != 0
            || ev.getToolType(0) != MotionEvent.TOOL_TYPE_STYLUS
        ) pointerPenEvent(ev) else ev
        if (ev.actionMasked == MotionEvent.ACTION_UP || ev.actionMasked == MotionEvent.ACTION_CANCEL) {
            routePointerStylus = false
        }
        return try { super.dispatchTouchEvent(contact) } finally {
            if (contact !== ev) contact.recycle()
        }
    }

    private fun pointerPenEvent(event: MotionEvent, asTouch: Boolean = false): MotionEvent {
        val pointers = Array(event.pointerCount) { index ->
            MotionEvent.PointerProperties().also {
                event.getPointerProperties(index, it)
                if (DeviceInput.isStylusMotion(event, index)) it.toolType =
                    if (asTouch) MotionEvent.TOOL_TYPE_FINGER else MotionEvent.TOOL_TYPE_STYLUS
            }
        }
        val positions = Array(event.pointerCount) { index ->
            MotionEvent.PointerCoords().also { event.getPointerCoords(index, it) }
        }
        return MotionEvent.obtain(event.downTime, event.eventTime, event.action, event.pointerCount, pointers, positions,
            event.metaState, event.buttonState and DeviceInput.stylusButtonBits.inv(), event.xPrecision, event.yPrecision,
            event.deviceId, event.edgeFlags,
            if (asTouch) android.view.InputDevice.SOURCE_TOUCHSCREEN else event.source, event.flags)
    }

    fun invalidateSelectionActionMode() {
        activeSelectionActionMode?.invalidate()
    }

    override fun startActionModeForChild(
        originalView: View,
        callback: ActionMode.Callback
    ): ActionMode {
        return super.startActionModeForChild(originalView, callback)
    }

    override fun startActionModeForChild(
        originalView: View,
        callback: ActionMode.Callback,
        type: Int
    ): ActionMode {
        return super.startActionModeForChild(originalView, callback, type)
    }

    public override fun startActionMode(callback: ActionMode.Callback): ActionMode {
        val actionMode = startActionModeForChild(this, wrapSelectionCallback(callback))
        activeSelectionActionMode = actionMode
        return actionMode
    }

    public override fun startActionMode(callback: ActionMode.Callback, type: Int): ActionMode {
        val actionMode = startActionModeForChild(this, wrapSelectionCallback(callback), type)
        activeSelectionActionMode = actionMode
        return actionMode
    }

    private fun wrapSelectionCallback(callback: ActionMode.Callback): ActionMode.Callback {
        return ReaderWevViewSelectActionModeCallback(
            context = context,
            original = callback,
            delegate = { selectionActionModeDelegate },
            onDestroyed = { activeSelectionActionMode = null }
        )
    }

    override fun showContextMenu(): Boolean {
        return super.showContextMenu()
    }
}
