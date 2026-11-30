package org.zotero.android.screens.reader.settings.data

data class ReaderSettingsChangeResult(val readerSettings: ReaderSettings, val reapplyFitting: Boolean = false, val startManualCrop: Boolean = false, val cropMode: String? = null) {
    // The appearance dialog does not own either annotation color. Its
    // snapshot may predate an asynchronously saved bookmark palette choice.
    fun withCurrentAnnotationColors(current: ReaderSettings): ReaderSettings =
        readerSettings.copy(
            bookmarkColor = current.bookmarkColor,
            neutralHighlightColor = current.neutralHighlightColor,
        )
}
