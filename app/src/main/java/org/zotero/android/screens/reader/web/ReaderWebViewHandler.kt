package org.zotero.android.screens.reader.web

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Rect
import android.os.Build
import android.os.SystemClock
import com.google.gson.JsonObject
import android.net.Uri
import android.webkit.ConsoleMessage
import android.webkit.WebChromeClient
import android.webkit.WebMessage
import android.webkit.WebMessagePort
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.webkit.RenderProcessGoneDetail
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewFeature
import androidx.webkit.WebViewAssetLoader
import dagger.hilt.android.scopes.ViewModelScoped
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import org.zotero.android.architecture.coroutines.Dispatchers
import org.zotero.android.files.FileStore
import timber.log.Timber
import javax.inject.Inject

@ViewModelScoped
class ReaderWebViewHandler @Inject constructor(
    dispatchers: Dispatchers,
    private val context: Context,
    private val fileStore: FileStore,
) {
    private val uiMainCoroutineScope = CoroutineScope(dispatchers.main)

    private val javascriptResults = JavascriptResultRegistry()
    private var webViewAlive = false
    private lateinit var webView: WebView
    private lateinit var webViewPort: WebMessagePort

    private var protectReaderEdges = false
    private var edgeState: JsonObject? = null
    private var rangeEditing = false
    private var edgeCancelUntil = 0L
    private val edgeLayoutListener = android.view.View.OnLayoutChangeListener { _, _, _, _, _, _, _, _, _ ->
        applyReaderEdgeExclusion()
    }

    fun setReaderEdgeProtection(enabled: Boolean) {
        protectReaderEdges = enabled
        if (!enabled) {
            rangeEditing = false
            edgeCancelUntil = 0L
        }
        applyReaderEdgeExclusion()
    }

    fun isReaderRangeEditProtected(): Boolean = protectReaderEdges &&
        (rangeEditing || SystemClock.uptimeMillis() < edgeCancelUntil)

    fun updateReaderEdgeState(state: JsonObject) {
        uiMainCoroutineScope.launch {
            edgeState = state
            rangeEditing = state["active"]?.asBoolean == true
            if (state["cancelled"]?.asBoolean == true) {
                // Android can dispatch Back after it has already cancelled the WebView pointer.
                edgeCancelUntil = SystemClock.uptimeMillis() + 350
            }
            applyReaderEdgeExclusion()
        }
    }

    fun setPenControlsVisible(visible: Boolean) {
        uiMainCoroutineScope.launch {
            if (webViewAlive) (webView as? ReaderCustomWebView)?.penControlsVisible = visible
        }
    }

    private var latestRefresh = 0L
    private var lastRefreshTime = -1000L

    fun requestPageKeyRefresh(request: Long) {
        uiMainCoroutineScope.launch {
            if (!::webView.isInitialized || !webViewAlive) return@launch
            val view = webView
            fun acknowledge() {
                if (webViewAlive && view === webView) {
                    evaluateJavascript("window.finishPageKeyRefresh?.($request);") {}
                }
            }
            if (!org.zotero.android.ereader.BooxFullRefresh.available ||
                !org.zotero.android.ereader.DeviceProfileStore.state.value.fullRefreshAfterPageKey ||
                !view.isShown || !view.hasWindowFocus()
            ) {
                acknowledge()
                return@launch
            }
            if (request <= latestRefresh) return@launch
            latestRefresh = request
            val deadline = SystemClock.uptimeMillis() + 1400
            view.postVisualStateCallback(request, object : WebView.VisualStateCallback() {
                override fun onComplete(requestId: Long) {
                    // The callback guarantees that the next WebView draw can show the new state.
                    view.postOnAnimation {
                        view.postOnAnimation {
                            if (webViewAlive && view === webView && view.isShown && view.hasWindowFocus() &&
                                requestId == latestRefresh && SystemClock.uptimeMillis() < deadline &&
                                SystemClock.uptimeMillis() - lastRefreshTime >= 850 &&
                                org.zotero.android.ereader.DeviceProfileStore.state.value.fullRefreshAfterPageKey
                            ) {
                                lastRefreshTime = SystemClock.uptimeMillis()
                                org.zotero.android.ereader.BooxFullRefresh.request(view)
                            }
                            acknowledge()
                        }
                    }
                }
            })
            view.postInvalidateOnAnimation()
        }
    }

    private fun applyReaderEdgeExclusion() {
        if (Build.VERSION.SDK_INT < 29 || !::webView.isInitialized || !webViewAlive) return
        if (!protectReaderEdges || webView.width == 0 || webView.height == 0) {
            webView.systemGestureExclusionRects = emptyList()
            return
        }
        val state = edgeState
        val cssWidth = state?.get("width")?.asFloat?.takeIf { it > 0 }
        val cssHeight = state?.get("height")?.asFloat?.takeIf { it > 0 }
        val density = webView.resources.displayMetrics.density
        val strip = (32 * density).toInt().coerceAtMost(webView.width / 2)
        val mostRecentY = state?.get("y")?.takeUnless { it.isJsonNull }?.asFloat
        val grips = state?.getAsJsonArray("grips")?.map { it.asJsonObject }.orEmpty()
        webView.systemGestureExclusionRects = buildList {
            for (right in listOf(false, true)) {
                val yTargets = when {
                    rangeEditing && mostRecentY != null -> listOf(mostRecentY)
                    cssWidth != null -> grips.filter { (it["x"].asFloat >= cssWidth / 2) == right }.map { it["y"].asFloat }
                    else -> emptyList()
                }.distinct().take(2)
                val half = ((if (yTargets.isEmpty()) 90 else 45) * density).toInt()
                val centers = if (cssHeight == null || yTargets.isEmpty()) listOf(webView.height / 2)
                    else yTargets.map { (it * webView.height / cssHeight).toInt().coerceIn(0, webView.height) }
                for (center in centers) add(Rect(
                    if (right) webView.width - strip else 0,
                    (center - half).coerceAtLeast(0),
                    if (right) webView.width else strip,
                    (center + half).coerceAtMost(webView.height),
                ))
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    fun load(
        webView: WebView,
        url: String,
        onWebViewLoadPage: () -> Unit,
        processWebViewResponses: ((message: WebMessage) -> Unit)? = null,
        onRendererGone: () -> Unit = {},
    ) {
        if (::webView.isInitialized) this.webView.removeOnLayoutChangeListener(edgeLayoutListener)
        latestRefresh = 0L
        this.webView = webView
        this.webViewAlive = false
        edgeState = null
        rangeEditing = false
        edgeCancelUntil = 0L
        webView.addOnLayoutChangeListener(edgeLayoutListener)
        if (::webViewPort.isInitialized) webViewPort.close()
        uiMainCoroutineScope.launch {
            if (this@ReaderWebViewHandler.webView !== webView) return@launch
            javascriptResults.failAll()
            webViewAlive = true
            applyReaderEdgeExclusion()
            webView.settings.javaScriptEnabled = true
            webView.settings.domStorageEnabled = true
            if (WebViewFeature.isFeatureSupported(WebViewFeature.ALGORITHMIC_DARKENING)) {
                WebSettingsCompat.setAlgorithmicDarkeningAllowed(webView.settings, false)
            }
            @Suppress("DEPRECATION")
            if (WebViewFeature.isFeatureSupported(WebViewFeature.FORCE_DARK)) {
                WebSettingsCompat.setForceDark(webView.settings, WebSettingsCompat.FORCE_DARK_OFF)
            }
            webView.settings.allowFileAccess = true
            webView.settings.allowFileAccessFromFileURLs = true
            webView.settings.allowUniversalAccessFromFileURLs = true
            webView.settings.allowContentAccess = true
            webView.settings.javaScriptCanOpenWindowsAutomatically = true
            webView.setFocusable(true);
            webView.setFocusableInTouchMode(true);
            webView.requestFocus()

            webView.webChromeClient = object : WebChromeClient() {
                override fun onConsoleMessage(consoleMessage: ConsoleMessage): Boolean {
                    val log = ("WEBVIEW_LOG_TAG:" +
                            consoleMessage.message() + " -- From line "
                            + consoleMessage.lineNumber() + " of "
                            + consoleMessage.sourceId())
                    Timber.d(log)
                    return super.onConsoleMessage(consoleMessage)
                }
            }
            val assetLoader = WebViewAssetLoader.Builder()
                .addPathHandler("/local/", WebViewAssetLoader.InternalStoragePathHandler(context, fileStore.runningReaderDirectory()))
                .build()
            webView.webViewClient = object : WebViewClient() {
                override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                    if (view !== this@ReaderWebViewHandler.webView) { view.destroy(); return true }
                    webViewAlive = false
                    edgeState = null
                    rangeEditing = false
                    edgeCancelUntil = 0L
                    javascriptResults.failAll()
                    Timber.e("Reader renderer exited; crash=%s", detail.didCrash())
                    if (::webViewPort.isInitialized) webViewPort.close()
                    view.destroy()
                    onRendererGone()
                    return true
                }
                override fun shouldInterceptRequest(
                    view: WebView?,
                    request: WebResourceRequest
                ): WebResourceResponse? {
                    val url = request.url ?: return null
                    return assetLoader.shouldInterceptRequest(url)
                }

                override fun shouldOverrideUrlLoading(
                    view: WebView?,
                    request: WebResourceRequest?
                ): Boolean {
                    return false
                }

                override fun onPageFinished(view: WebView, url: String) {
                    if (!webViewAlive || view !== this@ReaderWebViewHandler.webView) return
                    if (view !== this@ReaderWebViewHandler.webView || !webViewAlive) return
                    webView.requestFocus()
                    val channel = webView.createWebMessageChannel()
                    val port = channel[0]
                    this@ReaderWebViewHandler.webViewPort = port
                    port.setWebMessageCallback(object :
                        WebMessagePort.WebMessageCallback() {
                        override fun onMessage(port: WebMessagePort, message: WebMessage) {
                            processWebViewResponses?.invoke(message)
                        }
                    })

                    //Passing to JS code the handle to our onMessage listener on kotlin side
                    webView.postWebMessage(
                        WebMessage("initPort", arrayOf(channel[1])),
                        Uri.EMPTY
                    )
                    onWebViewLoadPage()
                }
            }
            webView.loadUrl(url)
        }

    }

    fun evaluateJavascript(javascript: String, result: (String) -> Unit) {
        if (!::webView.isInitialized) { result("null"); return }
        val target = webView
        uiMainCoroutineScope.launch {
            if (!webViewAlive || target !== webView) { result("null"); return@launch }
            val complete = javascriptResults.register(result)
            try { target.evaluateJavascript(javascript) { value -> complete(value) } }
            catch (_: IllegalStateException) { complete("null") }
        }
    }

}