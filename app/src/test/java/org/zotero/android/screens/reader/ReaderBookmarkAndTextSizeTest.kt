package org.zotero.android.screens.reader

import com.google.gson.Gson
import com.google.gson.JsonObject
import com.google.gson.JsonPrimitive
import org.junit.Assert.*
import org.junit.Test
import org.zotero.android.database.objects.AnnotationType
import org.zotero.android.screens.reader.data.NewReaderAnnotation
import org.zotero.android.screens.reader.data.BOOKMARK_TAG
import org.zotero.android.sync.Tag
import org.zotero.android.screens.reader.data.bookmarkDetails
import org.zotero.android.screens.reader.data.isReaderBookmark
import org.zotero.android.screens.reader.data.pdfBookmarkMarker
import org.zotero.android.screens.reader.settings.data.ReaderSettings
import java.util.Date

class ReaderBookmarkAndTextSizeTest {
    private fun annotation(comment: String, color: String = "#aaaaaa", type: AnnotationType = AnnotationType.note, tags: List<Tag> = emptyList()) =
        NewReaderAnnotation("ABC123", type, "XXIV", JsonObject(), "Author", true, color, comment,
            null, "00023|00001", Date(0), Date(0), tags)

    @Test fun `bookmark filtering recognizes saved languages and edited colors`() {
        for (label in listOf("Bookmark", "Lesezeichen")) for (color in listOf("#aaaaaa", "#2ea8e5", "#ff6666")) {
            val bookmark = annotation("$label · 07.11.26, 20:15\nSeminar", color)
            assertTrue(bookmark.isReaderBookmark())
            assertEquals("07.11.26, 20:15\nSeminar", bookmark.bookmarkDetails())
            assertEquals("XXIV", bookmark.pageLabel)
        }
    }

    @Test fun `ordinary notes and highlighted bookmark text do not become bookmarks`() {
        assertFalse(annotation("A note about Bookmark · navigation").isReaderBookmark())
        assertFalse(annotation("Bookmark", "#2ea8e5").isReaderBookmark())
        assertFalse(annotation("Bookmark · 07.11.26", type = AnnotationType.highlight).isReaderBookmark())
    }


    @Test fun `tagged notes are bookmarks regardless of comment or color`() {
        assertTrue(annotation("Important research detail", "#ff6666",
            tags = listOf(Tag(BOOKMARK_TAG, ""))).isReaderBookmark())
        assertTrue(annotation("", "#2ea8e5",
            tags = listOf(Tag("bookmark", ""))).isReaderBookmark())
        assertFalse(annotation("No tags", "#000000").isReaderBookmark())
        assertFalse(annotation("Own highlight", "#2ea8e5",
            type = AnnotationType.highlight, tags = listOf(Tag(BOOKMARK_TAG, ""))).isReaderBookmark())
        assertEquals("Own text", annotation("Own text", tags = listOf(Tag(BOOKMARK_TAG, ""))).bookmarkDetails())
    }

    @Test fun `a saved PDF bookmark uses its position and not its printed page label`() {
        val saved = annotation("Lesezeichen · Kapitel", color = "2ea8e5")
        saved.position.addProperty("pageIndex", 8)

        val marker = requireNotNull(saved.pdfBookmarkMarker(9))
        assertEquals(saved.key, marker.id)
        assertEquals("bookmark", marker.kind)
        assertEquals("Kapitel", marker.title)
        assertEquals("#2ea8e5", marker.color)
        assertEquals(8, marker.pageIndex)
        assertEquals(1f, marker.fraction, 0f)

        saved.position.addProperty("pageIndex", 0)
        assertEquals(0, saved.pdfBookmarkMarker(1)?.pageIndex)
        assertNull(saved.copy(comment = "Ordinary note").pdfBookmarkMarker(1))
    }

    @Test fun `malformed or out of range positions do not produce PDF markers`() {
        val saved = annotation("", tags = listOf(Tag(BOOKMARK_TAG, "")))
        assertNull(saved.pdfBookmarkMarker(9))
        for (page in listOf(JsonPrimitive(-1), JsonPrimitive(9), JsonPrimitive(1.5), JsonPrimitive("foo"), JsonObject())) {
            saved.position.add("pageIndex", page)
            assertNull(saved.pdfBookmarkMarker(9))
        }
    }

    @Test fun `bookmark color remains global with a yellow default`() {
        val settings = ReaderSettings.default()
        assertEquals("#ffd400", settings.effectiveBookmarkColor())
        settings.bookmarkColor = "#2ea8e5"
        val restored = Gson().fromJson(Gson().toJson(settings), ReaderSettings::class.java)
        assertEquals("#2ea8e5", restored.effectiveBookmarkColor())
        settings.bookmarkColor = "#000000"
        assertEquals("#000000", settings.effectiveBookmarkColor())
        settings.bookmarkColor = "red"
        assertEquals("#ffd400", settings.effectiveBookmarkColor())
        settings.bookmarkColor = "javascript:invalid"
        assertEquals("#ffd400", settings.effectiveBookmarkColor())
    }

    @Test fun `old saved typography migrates to one hundred percent without changing other settings`() {
        val old = Gson().fromJson("""{"lineHeight":1.5,"fitToContent":true}""", ReaderSettings::class.java)
        assertEquals(1f, old.effectiveTextScale(), 0f)
        assertEquals(1.5f, old.lineHeight, 0f)
        assertEquals("content", old.pageFitMode())
        assertEquals("#ffd400", old.effectiveBookmarkColor())
    }

    @Test fun `font sizes round trip and invalid persisted values recover safely`() {
        val settings = ReaderSettings.default()
        for (scale in listOf(0.6f, 1f, 1.7f, 1.8f, 3f, 4f)) {
            settings.textScale = scale
            val restored = Gson().fromJson(Gson().toJson(settings), ReaderSettings::class.java)
            assertEquals(scale, restored.effectiveTextScale(), 0f)
        }
        for (invalid in listOf(0f, 0.5f, 4.1f, -1f, Float.NaN, Float.POSITIVE_INFINITY, 20f)) {
            settings.textScale = invalid
            assertEquals(1f, settings.effectiveTextScale(), 0f)
        }
    }
}
