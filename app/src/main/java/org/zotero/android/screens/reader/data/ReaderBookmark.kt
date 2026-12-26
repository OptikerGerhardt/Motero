package org.zotero.android.screens.reader.data

import org.zotero.android.database.objects.AnnotationType
import org.zotero.android.pdf.data.PDFDocumentAnnotation

// Tag membership identifies a bookmark. Keep the legacy prefix recognizer to
// preserve pre-migration bookmarks without rewriting users' note content.
private val bookmarkPrefix = Regex("^(?:Bookmark|Lesezeichen)\\s*·\\s*", RegexOption.IGNORE_CASE)
const val BOOKMARK_TAG = "Bookmark"

fun ReaderAnnotation.isReaderBookmark(): Boolean =
    type == AnnotationType.note &&
        (tags.any { it.name.trim().equals(BOOKMARK_TAG, ignoreCase = true) } ||
            bookmarkPrefix.containsMatchIn(comment))

fun ReaderAnnotation.bookmarkDetails(): String = comment.replaceFirst(bookmarkPrefix, "")

internal fun ReaderAnnotation.pdfBookmarkMarker(pageCount: Int): EpubProgressMarker? {
    if (!isReaderBookmark()) return null
    // The WebView writes PDFDocumentAnnotation. Subsequent Realm reads use
    // NewReaderAnnotation and keep the same zero-based page in position.
    val page = when (this) {
        is PDFDocumentAnnotation -> page
        is NewReaderAnnotation -> position["pageIndex"]?.takeIf { it.isJsonPrimitive }
            ?.asString?.toDoubleOrNull()?.takeIf { it >= 0 && it < pageCount && it % 1 == 0.0 }?.toInt()
        else -> null
    } ?: return null
    if (page !in 0 until pageCount) return null
    return EpubProgressMarker(
        kind = "bookmark",
        locator = key,
        title = bookmarkDetails(),
        fraction = page.toFloat() / (pageCount - 1).coerceAtLeast(1),
        color = displayColor,
        pageIndex = page,
    )
}
