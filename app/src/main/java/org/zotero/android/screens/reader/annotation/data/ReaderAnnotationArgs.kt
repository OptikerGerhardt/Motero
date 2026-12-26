package org.zotero.android.screens.reader.annotation.data

import org.zotero.android.screens.reader.data.ReaderAnnotation
import org.zotero.android.sync.Library
import org.zotero.android.sync.LibraryIdentifier

data class ReaderAnnotationArgs(
    val selectedAnnotation: ReaderAnnotation?,
    val library: Library,
    val canEdit: Boolean = true,
    val documentKey: String? = null,
)


internal data class ReaderAnnotationColorCommitted(
    val libraryId: LibraryIdentifier,
    val documentKey: String,
    val annotationKey: String,
    val color: String,
)
