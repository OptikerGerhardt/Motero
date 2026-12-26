package org.zotero.android.screens.reader.widget

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.util.Base64
import android.util.Xml
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.net.URI
import java.util.zip.ZipFile
import org.xmlpull.v1.XmlPullParser

private const val MaxMetadataBytes = 2 * 1024 * 1024
private const val MaxCoverBytes = 16 * 1024 * 1024
private const val PreviewSize = 360

internal fun encodeWidgetPreview(bitmap: Bitmap): String {
    val bytes = ByteArrayOutputStream()
    check(bitmap.compress(Bitmap.CompressFormat.PNG, 100, bytes))
    return Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP)
}

private fun ZipFile.readEntry(path: String, limit: Int): ByteArray? {
    val entry = getEntry(path) ?: return null
    if (entry.isDirectory || entry.size !in 1..limit.toLong()) return null
    return getInputStream(entry).use { input ->
        val output = ByteArrayOutputStream()
        val buffer = ByteArray(8192)
        while (true) {
            val count = input.read(buffer)
            if (count < 0) break
            if (output.size() + count > limit) return null
            output.write(buffer, 0, count)
        }
        output.toByteArray()
    }
}

private fun parseElements(bytes: ByteArray, action: (XmlPullParser) -> Unit) {
    val parser = Xml.newPullParser().apply {
        setFeature(XmlPullParser.FEATURE_PROCESS_NAMESPACES, true)
        setInput(ByteArrayInputStream(bytes), null)
    }
    while (parser.next() != XmlPullParser.END_DOCUMENT) {
        if (parser.eventType == XmlPullParser.START_TAG) action(parser)
    }
}

private fun ZipFile.coverPath(): String? {
    val container = readEntry("META-INF/container.xml", MaxMetadataBytes) ?: return null
    var packagePath: String? = null
    parseElements(container) { element ->
        if (element.name == "rootfile" && packagePath == null) {
            packagePath = element.getAttributeValue(null, "full-path")
        }
    }
    val opf = packagePath ?: return null
    val manifest = readEntry(opf, MaxMetadataBytes) ?: return null
    val images = mutableMapOf<String, String>()
    var coverId: String? = null
    var coverHref: String? = null
    parseElements(manifest) { element ->
        if (element.name == "meta" && element.getAttributeValue(null, "name") == "cover") {
            coverId = element.getAttributeValue(null, "content")
        }
        if (element.name == "item" && element.getAttributeValue(null, "media-type")?.startsWith("image/") == true) {
            val href = element.getAttributeValue(null, "href")
            val id = element.getAttributeValue(null, "id")
            if (href != null && id != null) images[id] = href
            if (element.getAttributeValue(null, "properties")?.split(Regex("\\s+"))?.contains("cover-image") == true) {
                coverHref = href
            }
        }
    }
    val href = coverHref ?: coverId?.let(images::get) ?: return null
    val resolved = URI(null, null, opf, null).resolve(URI(href.replace(" ", "%20"))).normalize()
    return resolved.path?.takeIf { !resolved.isAbsolute && resolved.authority == null &&
        !it.startsWith('/') && ".." !in it.split('/') }
}

internal fun widgetEpubCover(file: File): String? = runCatching {
    ZipFile(file).use { zip ->
        val path = zip.coverPath() ?: return null
        val content = zip.readEntry(path, MaxCoverBytes) ?: return null
        val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(content, 0, content.size, options)
        if (options.outWidth <= 0 || options.outHeight <= 0) return null
        val largest = maxOf(options.outWidth, options.outHeight)
        options.inSampleSize = 1
        while (largest / options.inSampleSize > 2 * PreviewSize) options.inSampleSize *= 2
        options.inJustDecodeBounds = false
        val bitmap = BitmapFactory.decodeByteArray(content, 0, content.size, options) ?: return null
        try {
            encodeWidgetPreview(bitmap)
        } finally {
            bitmap.recycle()
        }
    }
}.getOrNull()
