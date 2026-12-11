package org.zotero.android.pdfworker

import android.annotation.SuppressLint
import android.content.Context
import android.net.Uri
import android.util.Base64
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebMessage
import android.webkit.WebMessagePort
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import com.google.gson.JsonArray
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.zotero.android.architecture.coroutines.Dispatchers
import org.zotero.android.files.FileStore
import java.io.DataInputStream
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.util.UUID
import javax.inject.Inject

class PdfAnnotationExporter @Inject constructor(
    private val context: Context,
    private val dispatchers: Dispatchers,
    private val fileStore: FileStore,
) {
    suspend fun export(source: File, annotations: JsonArray): File = withContext(dispatchers.io) {
        require(source.isFile) { "PDF export source missing" }
        val exports = File(fileStore.getRootDirectory(), "pdf-exports")
        val expiry = System.currentTimeMillis() - 24 * 60 * 60 * 1000L
        exports.listFiles()?.filter { it.lastModified() < expiry }?.forEach { it.deleteRecursively() }
        val directory = File(exports, UUID.randomUUID().toString())
        check(directory.mkdirs()) { "Could not create PDF export directory" }
        val output = File(directory, source.name)
        var completed = false
        try {
            withTimeoutOrNull(3 * 60 * 1000L) {
                writePdf(source, annotations.toString(), output)
            } ?: throw IOException("PDF export timed out")
            val header = ByteArray(5)
            DataInputStream(output.inputStream()).use { it.readFully(header) }
            if (!header.contentEquals("%PDF-".toByteArray())) throw IOException("PDF export returned invalid data")
            completed = true
            output
        } finally {
            if (!completed) directory.deleteRecursively()
        }
    }

    private suspend fun writePdf(source: File, annotations: String, output: File) {
        val replies = Channel<String>(capacity = 1)
        val worker = fileStore.pdfWorkerDirectory()
        var page: PdfExportPage? = null
        try {
            withContext(dispatchers.main) {
                PdfExportPage(context, source, annotations, worker, replies).also {
                    page = it
                    it.load()
                }
            }
            val size = replies.receive().removePrefix("size:").toLongOrNull()?.takeIf { it > 0 }
                ?: throw IOException("PDF worker failed to export")
            output.outputStream().buffered().use { stream ->
                var remaining = size
                while (remaining > 0) {
                    withContext(dispatchers.main) { requireNotNull(page).requestChunk() }
                    val reply = replies.receive()
                    if (!reply.startsWith("chunk:")) throw IOException("Missing PDF export chunk")
                    val bytes = Base64.decode(reply.substringAfter(':'), Base64.DEFAULT)
                    if (bytes.size.toLong() != minOf(remaining, 384 * 1024L)) {
                        throw IOException("Invalid PDF export chunk size")
                    }
                    stream.write(bytes)
                    remaining -= bytes.size
                }
            }
        } finally {
            withContext(NonCancellable + dispatchers.main) { page?.close() }
            replies.cancel()
        }
    }
}

/** A local, single-use document context with only the source and worker resources. */
private class PdfExportPage @SuppressLint("SetJavaScriptEnabled") constructor(
    context: Context,
    private val source: File,
    private val annotations: String,
    private val worker: File,
    private val replies: Channel<String>,
) {
    private companion object {
        val resourceName = Regex("[A-Za-z0-9][A-Za-z0-9._-]*")
    }

    private val assets = context.assets
    private val view = WebView(context)
    private val host = "export-${UUID.randomUUID()}.motero.invalid"
    private val origin = Uri.parse("https://$host")
    private val start = "$origin/index.html"
    private var port: WebMessagePort? = null

    init {
        view.settings.javaScriptEnabled = true
        view.settings.allowFileAccess = false
        view.settings.allowContentAccess = false
        view.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true

            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse {
                val url = request.url
                if (url.scheme != "https" || url.encodedAuthority != host || request.method != "GET") return missing()
                return try {
                    when (url.path) {
                        "/index.html" -> resource("text/html", "UTF-8", assets.open("pdf-export/index.html"))
                        "/export.js" -> resource("text/javascript", "UTF-8", assets.open("pdf-export/export.js"))
                        "/annotations.json" -> resource("application/json", "UTF-8", annotations.byteInputStream())
                        "/source.pdf" -> resource("application/pdf", null, source.inputStream())
                        "/worker.js" -> resource("text/javascript", "UTF-8", File(worker, "worker.js").inputStream())
                        else -> workerResource(url.pathSegments)
                    }
                } catch (_: IOException) {
                    missing()
                }
            }

            override fun onPageFinished(view: WebView, url: String) {
                if (url != start || port != null) return
                try {
                    val channel = view.createWebMessageChannel()
                    port = channel[0]
                    channel[0].setWebMessageCallback(object : WebMessagePort.WebMessageCallback() {
                        override fun onMessage(port: WebMessagePort, message: WebMessage) {
                            if (!replies.trySend(message.data.orEmpty()).isSuccess) {
                                replies.close(IOException("Unexpected PDF export response"))
                            }
                        }
                    })
                    view.postWebMessage(WebMessage("export", arrayOf(channel[1])), origin)
                } catch (error: RuntimeException) {
                    replies.close(error)
                }
            }

            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (request.isForMainFrame) replies.close(IOException("PDF export page could not load"))
            }

            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                replies.close(IOException("PDF export renderer stopped"))
                return true
            }
        }
    }

    private fun workerResource(segments: List<String>): WebResourceResponse {
        if (segments.size != 2 || segments[0] !in listOf("cmaps", "standard_fonts") ||
            !resourceName.matches(segments[1])) return missing()
        val file = File(File(worker, segments[0]), segments[1])
        return resource("application/octet-stream", null, file.inputStream())
    }

    private fun resource(type: String, encoding: String?, body: InputStream) =
        WebResourceResponse(type, encoding, 200, "OK", mapOf("Cache-Control" to "no-store"), body)

    private fun missing() = WebResourceResponse(
        "text/plain", "UTF-8", 404, "Not Found", emptyMap(), "".byteInputStream()
    )

    fun load() = view.loadUrl(start)

    fun requestChunk() = requireNotNull(port).postMessage(WebMessage("next"))

    fun close() {
        try {
            port?.close()
        } finally {
            view.destroy()
        }
    }
}
