package org.zotero.android.screens.reader.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.pdf.PdfDocument
import android.util.Base64
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.zotero.android.screens.reader.data.ReaderLaunchTarget

@RunWith(AndroidJUnit4::class)
class DocumentWidgetInstrumentedTest {
    @Test
    fun pdfPreviewOptionsMatchTheAvailablePagesAndPreserveTheirAspectRatios() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val file = File.createTempFile("widget-preview", ".pdf", context.cacheDir)
        try {
            for (count in 1..2) {
                val document = PdfDocument()
                try {
                    repeat(count) { index ->
                        val width = if (index == 0) 300 else 500
                        val height = if (index == 0) 500 else 300
                        val page = document.startPage(PdfDocument.PageInfo.Builder(width, height, index + 1).create())
                        document.finishPage(page)
                    }
                    file.outputStream().use(document::writeTo)
                } finally {
                    document.close()
                }
                val previews = widgetPdfPreviews(file)
                assertEquals(count, previews.size)
                val dimensions = previews.map {
                    val bytes = Base64.decode(it, Base64.NO_WRAP)
                    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
                    bounds.outWidth to bounds.outHeight
                }
                assertEquals(listOf(216 to 360, 360 to 216).take(count), dimensions)
            }
        } finally {
            file.delete()
        }
    }

    @Test
    fun epubCoverUsesTheEmbeddedManifestImageAndFallsBackWhenUnavailable() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val file = File.createTempFile("widget-cover", ".epub", context.cacheDir)
        try {
            val image = Bitmap.createBitmap(40, 60, Bitmap.Config.ARGB_8888)
            val bytes = ByteArrayOutputStream().use { output ->
                image.eraseColor(Color.BLUE)
                image.compress(Bitmap.CompressFormat.PNG, 100, output)
                image.recycle()
                output.toByteArray()
            }
            fun writeEpub(metadata: String, properties: String) {
                ZipOutputStream(file.outputStream()).use { zip ->
                    fun entry(name: String, content: ByteArray) {
                        zip.putNextEntry(ZipEntry(name))
                        zip.write(content)
                        zip.closeEntry()
                    }
                    entry("META-INF/container.xml", """
                        <container xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
                          <rootfiles><rootfile full-path="OPS/book.opf"/></rootfiles>
                        </container>
                    """.trimIndent().toByteArray())
                    entry("OPS/book.opf", """
                        <package xmlns="http://www.idpf.org/2007/opf">
                          <metadata>$metadata</metadata>
                          <manifest><item id="jacket" href="art/cover%20image.png" media-type="image/png" $properties/></manifest>
                        </package>
                    """.trimIndent().toByteArray())
                    entry("OPS/art/cover image.png", bytes)
                }
            }

            writeEpub("", "properties=\"cover-image\"")
            val epub3 = requireNotNull(widgetEpubCover(file))
            val bitmap = Base64.decode(epub3, Base64.NO_WRAP).let {
                BitmapFactory.decodeByteArray(it, 0, it.size)
            }
            assertEquals(40, bitmap.width)
            assertEquals(60, bitmap.height)
            assertEquals(Color.BLUE, bitmap.getPixel(20, 30))
            bitmap.recycle()

            writeEpub("""<meta name="cover" content="jacket"/>""", "")
            assertEquals(epub3, widgetEpubCover(file))
            writeEpub("", "")
            assertEquals(null, widgetEpubCover(file))
        } finally {
            file.delete()
        }
    }

    @Test
    fun widgetConfigurationsRemainIndependentAcrossEditRestoreAndDelete() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        // Synthetic widget IDs, not allocated through a live launcher.
        val firstId = 1_900_000_001
        val secondId = 1_900_000_002
        val restoredFirst = 1_900_000_003
        val restoredSecond = 1_900_000_004
        val ids = listOf(firstId, secondId, restoredFirst, restoredSecond)
        fun clear() = ids.forEach { DocumentWidget.delete(context, it) }
        clear()
        try {
            // Same attachment key in different libraries must not alias.
            val first = DocumentWidget(ReaderLaunchTarget(123L, null, "ABCD1234"),
                WidgetSymbol.YEAR, WidgetLabel.AUTHOR, "First author", "2023")
            val second = DocumentWidget(ReaderLaunchTarget(123L, 45, "ABCD1234"),
                WidgetSymbol.STAR, WidgetLabel.TITLE, "Second title", "1998", image = WidgetImage.PDF_SECOND, preview = "cGFnZQ==")
            assertTrue(first.save(context, firstId))
            assertTrue(second.save(context, secondId))
            assertEquals(first, DocumentWidget.read(context, firstId))
            assertEquals(second, DocumentWidget.read(context, secondId))

            val edited = first.copy(target = ReaderLaunchTarget(123L, null, "WXYZ9876"),
                symbol = WidgetSymbol.TRIANGLE, labelStyle = WidgetLabel.AUTHOR_YEAR,
                label = "Edited 2001", year = "2001")
            assertTrue(edited.save(context, firstId))
            assertEquals(edited, DocumentWidget.read(context, firstId))
            assertEquals(second, DocumentWidget.read(context, secondId))

            val provider = DocumentWidgetProvider()
            provider.onRestored(context, intArrayOf(firstId, secondId),
                intArrayOf(restoredSecond, restoredFirst))
            assertNull(DocumentWidget.read(context, firstId))
            assertNull(DocumentWidget.read(context, secondId))
            assertEquals(edited, DocumentWidget.read(context, restoredSecond))
            assertEquals(second, DocumentWidget.read(context, restoredFirst))

            // Verify each persisted target creates its own explicit launch intent.
            for ((id, expected) in listOf(restoredSecond to edited, restoredFirst to second)) {
                val actual = requireNotNull(DocumentWidget.read(context, id))
                val intent = actual.target.launchIntent(context)
                assertEquals(ReaderLaunchTarget.ACTION, intent.action)
                assertEquals(expected.target, ReaderLaunchTarget.parse(
                    intent.getStringExtra(ReaderLaunchTarget.EXTRA)))
                assertNull(intent.data)
            }

            provider.onDeleted(context, intArrayOf(restoredSecond))
            assertNull(DocumentWidget.read(context, restoredSecond))
            assertEquals(second, DocumentWidget.read(context, restoredFirst))
        } finally {
            clear()
        }
    }

    @Test
    fun providerUsesDistinctPendingIntentTokensAndKeepsIdentityWhenReconfigured() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val manager = AppWidgetManager.getInstance(context)
        // Separate synthetic IDs: no launcher allocation or activity launch.
        val firstId = 1_900_000_011
        val secondId = 1_900_000_012
        val first = DocumentWidget(ReaderLaunchTarget(123L, null, "ABCD1234"),
            WidgetSymbol.YEAR, WidgetLabel.AUTHOR, "First", "2023")
        val second = DocumentWidget(ReaderLaunchTarget(123L, 45, "ABCD1234"),
            WidgetSymbol.STAR, WidgetLabel.TITLE, "Second", "1998")
        val edited = first.copy(target = ReaderLaunchTarget(123L, null, "WXYZ9876"),
            label = "Edited")
        fun existing(id: Int, target: ReaderLaunchTarget): PendingIntent? =
            PendingIntent.getActivity(context, id, target.launchIntent(context),
                PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE)
        fun clear() {
            existing(firstId, first.target)?.cancel()
            existing(secondId, second.target)?.cancel()
            DocumentWidget.delete(context, firstId)
            DocumentWidget.delete(context, secondId)
        }

        clear()
        try {
            // Intent extras do not distinguish PendingIntent identities. Both
            // targets deliberately share action, component, data and categories.
            assertTrue(first.target.launchIntent(context).filterEquals(second.target.launchIntent(context)))
            assertNull(existing(firstId, first.target))
            assertNull(existing(secondId, second.target))
            assertTrue(first.save(context, firstId))
            assertTrue(second.save(context, secondId))

            // Exercise the production RemoteViews update and its actual
            // framework PendingIntent creation, not a copy of its algorithm.
            val provider = DocumentWidgetProvider()
            provider.onUpdate(context, manager, intArrayOf(firstId, secondId))
            val firstToken = requireNotNull(existing(firstId, first.target))
            val secondToken = requireNotNull(existing(secondId, second.target))
            assertNotEquals(firstToken, secondToken)

            assertTrue(edited.save(context, firstId))
            provider.onUpdate(context, manager, intArrayOf(firstId))
            assertEquals(firstToken, existing(firstId, edited.target))
            assertEquals(secondToken, existing(secondId, second.target))
            assertNotEquals(existing(firstId, edited.target), existing(secondId, second.target))
            assertEquals(edited, DocumentWidget.read(context, firstId))
            assertEquals(second, DocumentWidget.read(context, secondId))

            // Repeated refresh of either widget must not collapse the tokens.
            provider.onUpdate(context, manager, intArrayOf(secondId, firstId))
            assertEquals(firstToken, existing(firstId, edited.target))
            assertEquals(secondToken, existing(secondId, second.target))
        } finally {
            clear()
        }
    }
}
