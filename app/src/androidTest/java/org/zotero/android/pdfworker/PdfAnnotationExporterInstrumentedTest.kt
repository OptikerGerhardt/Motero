package org.zotero.android.pdfworker

import android.graphics.Bitmap
import android.graphics.pdf.PdfDocument
import android.graphics.pdf.PdfRenderer
import android.os.ParcelFileDescriptor
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.google.gson.Gson
import com.google.gson.JsonArray
import com.google.gson.JsonParser
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.zotero.android.architecture.coroutines.QDispatchers
import org.zotero.android.files.DataMarshaller
import org.zotero.android.files.FileStore
import org.zotero.android.helpers.Unzipper
import java.io.File
import java.io.IOException
import kotlin.random.Random

@RunWith(AndroidJUnit4::class)
class PdfAnnotationExporterInstrumentedTest {
    @Test
    fun exportsSeveralChunksAndLeavesTheOriginalIntact() = runBlocking {
        val context = ApplicationProvider.getApplicationContext<android.content.Context>()
        val dispatchers = QDispatchers()
        val gson = Gson()
        val store = FileStore(context, dispatchers.io, DataMarshaller(gson), gson).apply { init() }
        val workerDir = store.pdfWorkerDirectory()
        if (!File(workerDir, "worker.js").isFile) {
            Unzipper().unzipStream(context.assets.open("pdf-worker.zip"), workerDir.absolutePath)
        }
        val original = File.createTempFile("motero-export-fixture-", ".pdf", context.cacheDir)
        val invalid = File.createTempFile("motero-invalid-export-", ".pdf", context.cacheDir)
        val exports = File(context.filesDir, "pdf-exports")
        var exported: File? = null
        try {
            createPdf(original)
            val before = original.readBytes()
            val annotations = JsonParser.parseString("""
                [
                    {"id":"EXPORT01","type":"highlight","color":"#ffd400","authorName":"Test",
                     "comment":"Highlight copied to the export","dateModified":"2026-01-03T00:00:00Z",
                     "tags":[],"position":{"pageIndex":0,"rects":[[25,480,100,495]]}},
                    {"id":"EXPORT02","type":"note","color":"#2ea8e5","authorName":"Test",
                     "comment":"Note copied to the export","dateModified":"2026-01-03T00:00:00Z",
                     "tags":[],"position":{"pageIndex":0,"rects":[[150,440,175,465]]}}
                ]
            """.trimIndent()).asJsonArray
            val exporter = PdfAnnotationExporter(context, dispatchers, store)
            val result = withTimeout(60_000) { exporter.export(original, annotations) }
            exported = result

            assertNotEquals(original.canonicalFile, result.canonicalFile)
            assertTrue(result.length() > 384 * 1024)
            assertArrayEquals(before, original.readBytes())
            val content = result.readText(Charsets.ISO_8859_1)
            assertTrue(Regex("/Subtype\\s*/Highlight").containsMatchIn(content))
            assertTrue(Regex("/Subtype\\s*/Text").containsMatchIn(content))
            val descriptor = ParcelFileDescriptor.open(result, ParcelFileDescriptor.MODE_READ_ONLY)
            PdfRenderer(descriptor).use { assertEquals(1, it.pageCount) }

            val beforeFailure = exports.list().orEmpty().toSet()
            invalid.writeText("Truncated PDF fixture")
            try {
                withTimeout(30_000) { exporter.export(invalid, JsonArray()) }
                throw AssertionError("Invalid input unexpectedly exported")
            } catch (_: IOException) {
                assertEquals(beforeFailure, exports.list().orEmpty().toSet())
            }
        } finally {
            exported?.parentFile?.deleteRecursively()
            original.delete()
            invalid.delete()
        }
    }

    private fun createPdf(file: File) {
        val random = Random(347)
        val size = 520
        val pixels = IntArray(size * size) { random.nextInt() or 0xff000000.toInt() }
        val bitmap = Bitmap.createBitmap(pixels, size, size, Bitmap.Config.ARGB_8888)
        val document = PdfDocument()
        try {
            val page = document.startPage(PdfDocument.PageInfo.Builder(size, size, 1).create())
            page.canvas.drawBitmap(bitmap, 0f, 0f, null)
            document.finishPage(page)
            file.outputStream().use(document::writeTo)
        } finally {
            document.close()
            bitmap.recycle()
        }
    }
}
