package org.zotero.android.documentworker.web

import android.content.Context
import android.webkit.WebMessage
import android.util.Base64
import com.google.gson.Gson
import com.google.gson.reflect.TypeToken
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.cancel
import org.zotero.android.architecture.coroutines.Dispatchers
import org.zotero.android.files.FileStore
import org.zotero.android.pdfworker.web.PdfWorkerWebViewHandler
import org.zotero.android.translator.data.WebPortResponse
import timber.log.Timber
import java.io.File

class DocumentWorkerWebCallChainExecutor(
    private val context: Context,
    private val dispatchers: Dispatchers,
    private val gson: Gson,
    private val fileStore: FileStore,
) {
    class SDTGenerationException(message: String) : Exception(message)

    private var webViewHandler: PdfWorkerWebViewHandler? = null

    private val limitedParallelismDispatcher =
        kotlinx.coroutines.Dispatchers.IO.limitedParallelism(1)
    private val webViewExecutorScope = CoroutineScope(limitedParallelismDispatcher)

    private val pageLoaded = CompletableDeferred<Unit>()
    private val result = CompletableDeferred<ByteArray>()
    private val requestId = "sdt_1"
    @Volatile private var currentOnProgress: ((Int) -> Unit)? = null

    fun start() {
        webViewExecutorScope.launch {
            try {
                webViewHandler = PdfWorkerWebViewHandler(
                    dispatchers = dispatchers,
                    context = context,
                )
                val file = File(fileStore.documentWorkerDirectory(), "index.html")
                val filePath = "file://" + file.absolutePath
                webViewHandler?.load(
                    url = filePath,
                    onWebViewLoadPage = ::onIndexHtmlLoaded,
                    processWebViewResponses = ::receiveMessage
                )
                Timber.i("DocumentWorkerWebCallChainExecutor: initialization started")
            } catch (e: Exception) {
                Timber.e(e, "DocumentWorkerWebCallChainExecutor: initialization failed")
                pageLoaded.completeExceptionally(e)
            }
        }
    }

    private fun onIndexHtmlLoaded() {
        // The bundled initializer assumes Zotero's package ID. Resolve both the
        // script and its model files beside the actual extracted index.html.
        webViewHandler?.evaluateJavascript(
            """
            (() => {
                function start() {
                    try {
                        assetBaseURL = new URL('./', document.baseURI).href;
                        documentWorker = new Worker(assetBaseURL + 'worker.js');
                        documentWorker.onmessage = handleWorkerMessage;
                        documentWorker.onerror = e => sendToPort('documentWorkerError', {message: e.message || 'Worker failed'});
                        sendToPort('documentWorkerReady', {});
                    } catch (error) {
                        sendToPort('documentWorkerError', {message: String(error)});
                    }
                }
                if (window.port) start();
                else window.addEventListener('message', function ready(event) {
                    if (event.data !== 'initPort') return;
                    window.removeEventListener('message', ready);
                    start();
                });
            })();
            """.trimIndent()
        ) {}
    }

    fun close() {
        webViewExecutorScope.cancel()
        webViewHandler?.destroy()
    }

    suspend fun generateSDT(
        file: File,
        contentType: String,
        sourceHash: String,
        password: String?,
        onProgress: (Int) -> Unit,
    ): ByteArray {
        withTimeout(20_000) { pageLoaded.await() }
        currentOnProgress = onProgress
        val args = listOf(requestId, file.toURI().toASCIIString(), contentType, sourceHash, password)
            .joinToString(",") { gson.toJson(it) }
        requireNotNull(webViewHandler).evaluateJavascript("generateSDT($args)") {}
        return result.await()
    }

    private fun receiveMessage(message: WebMessage) {
        webViewExecutorScope.launch {
            try {
                handleMessage(message)
            } catch (error: Exception) {
                pageLoaded.completeExceptionally(error)
                result.completeExceptionally(error)
            }
        }
    }

    private fun handleMessage(message: WebMessage) {
        val data = message.data
        val mapType = object : TypeToken<WebPortResponse>() {}.type
        val decodedBody: WebPortResponse = gson.fromJson(data, mapType)
        val handlerName = decodedBody.handlerName
        val bodyElement = decodedBody.message
        when (handlerName) {
            "documentWorkerReady" -> {
                if (!pageLoaded.isCompleted) {
                    pageLoaded.complete(Unit)
                }
            }

            "documentWorkerError" -> {
                Timber.e("DocumentWorkerWebCallChainExecutor: worker error: $bodyElement")
                if (!pageLoaded.isCompleted) {
                    pageLoaded.completeExceptionally(SDTGenerationException(bodyElement.toString()))
                }
                result.completeExceptionally(SDTGenerationException("Document worker error"))
            }

            "sdtProgress" -> {
                val jsonObject = bodyElement.asJsonObject
                val responseId = jsonObject["requestId"].asString
                val progress = jsonObject["progress"].asInt
                if (responseId == requestId) {
                    currentOnProgress?.invoke(progress)
                }
            }

            "sdtResult" -> {
                val jsonObject = bodyElement.asJsonObject
                val responseId = jsonObject["requestId"].asString
                if (responseId == requestId) {
                    val bytesBase64 = jsonObject["bytes"].asString
                    val bytes = Base64.decode(bytesBase64, Base64.DEFAULT)
                    result.complete(bytes)
                }
            }

            "sdtError" -> {
                val jsonObject = bodyElement.asJsonObject
                val responseId = jsonObject["requestId"].asString
                if (responseId == requestId) {
                    val errorMessage =
                        jsonObject["message"]?.asString ?: "Failed to generate SDT"
                    result.completeExceptionally(SDTGenerationException(errorMessage))
                }
            }

            "logHandler" -> {
                Timber.d("JSLOG(document-worker): $bodyElement")
            }
        }
    }
}
