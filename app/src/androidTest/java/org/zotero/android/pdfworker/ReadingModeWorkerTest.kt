package org.zotero.android.pdfworker

import android.content.Context
import android.graphics.Paint
import android.graphics.pdf.PdfDocument
import androidx.test.core.app.ApplicationProvider
import com.google.gson.Gson
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.zotero.android.architecture.coroutines.QDispatchers
import org.zotero.android.documentworker.DocumentWorkerController
import org.zotero.android.files.DataMarshaller
import org.zotero.android.files.FileStore
import org.zotero.android.helpers.FileHelper
import org.zotero.android.helpers.Unzipper
import java.io.File

class ReadingModeWorkerTest {
    @Test
    fun generatesAndReopensPackFromActualApplicationDirectory() = runBlocking {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val dispatchers = QDispatchers()
        val gson = Gson()
        val store = FileStore(context, dispatchers.io, DataMarshaller(gson), gson).apply { init() }
        val directory = store.documentWorkerDirectory()
        if (!File(directory, "worker.js").isFile) {
            Unzipper().unzipStream(context.assets.open("document-worker/document-worker.zip"), directory.absolutePath)
        }
        val pdf = File.createTempFile("reading mode ", ".pdf", context.cacheDir)
        try {
            val document = PdfDocument()
            try {
                val page = document.startPage(PdfDocument.PageInfo.Builder(400, 600, 1).create())
                page.canvas.drawText(pdf.name, 20f, 60f, Paint().apply { textSize = 14f })
                document.finishPage(page)
                pdf.outputStream().use { document.writeTo(it) }
            } finally {
                document.close()
            }
            val worker = DocumentWorkerController(context, dispatchers, gson, store)
            val pack = withTimeout(90_000) { worker.getOrGenerateSDTPack(pdf) }
            assertTrue(pack.bytes.size > 8)
            assertArrayEquals("SDT".toByteArray(), pack.bytes.copyOfRange(1, 4))
            val cached = worker.getOrGenerateSDTPack(pdf) { error("Unexpected regeneration") }
            assertArrayEquals(pack.bytes, cached.bytes)
        } finally {
            File(store.sdtCacheDirectory(), "${FileHelper.md5(pdf)}.sdt").delete()
            pdf.delete()
        }
        Unit
    }
}
