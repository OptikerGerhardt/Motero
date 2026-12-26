package org.zotero.android.screens.reader.data

import org.zotero.android.androidx.text.strippedRichTextTags
import org.zotero.android.database.objects.RItem

internal data class ReaderLauncherMetadata(val title: String, val author: String, val year: String)

internal fun RItem.launcherMetadata(fallbackTitle: String): ReaderLauncherMetadata {
    val metadata = parent ?: this
    val title = metadata.displayTitle.strippedRichTextTags.ifBlank {
        displayTitle.strippedRichTextTags.ifBlank { fallbackTitle }
    }
    val shortTitle = metadata.fields.firstOrNull { it.key == "shortTitle" }?.value.orEmpty()
        .strippedRichTextTags.ifBlank { title }
    return ReaderLauncherMetadata(shortTitle, metadata.creatorSummary.orEmpty().strippedRichTextTags,
        metadata.parsedYear.takeIf { it > 0 }?.toString().orEmpty())
}

internal fun widgetYearDigits(year: String): String? {
    val digits = year.trim().takeIf { it.length in 1..4 && it.all { digit -> digit in '0'..'9' } } ?: return null
    return digits.padStart(4, '0').chunked(2).joinToString("\n")
}
