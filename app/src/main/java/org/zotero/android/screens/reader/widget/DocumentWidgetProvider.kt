package org.zotero.android.screens.reader.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.graphics.BitmapFactory
import android.util.Base64
import android.view.View
import android.widget.RemoteViews
import org.zotero.android.R
import org.zotero.android.screens.reader.data.ReaderLaunchTarget
import org.zotero.android.screens.reader.data.widgetYearDigits

internal enum class WidgetSymbol(val title: Int, val icon: Int) {
    STAR(R.string.reader_widget_star, R.drawable.reader_widget_star),
    FLAG(R.string.reader_widget_flag, R.drawable.ic_reader_bookmark),
    TRIANGLE(R.string.reader_widget_triangle, R.drawable.reader_widget_triangle),
    SQUARE(R.string.reader_widget_square, R.drawable.reader_widget_square),
    YEAR(R.string.reader_widget_year, R.drawable.ic_reader_bookmark),
}

internal enum class WidgetImage(val code: Int) {
    PDF_FIRST(1), PDF_SECOND(2), EPUB_COVER(3)
}

internal enum class WidgetLabel(val title: Int) {
    AUTHOR(R.string.reader_widget_author),
    AUTHOR_YEAR(R.string.reader_widget_author_year),
    TITLE(R.string.reader_widget_short_title),
    FULL_TITLE(R.string.title),
}

internal data class DocumentWidget(
    val target: ReaderLaunchTarget,
    val symbol: WidgetSymbol,
    val labelStyle: WidgetLabel,
    val label: String,
    val year: String,
    val image: WidgetImage? = null,
    val preview: String? = null,
) {
    fun save(context: Context, id: Int): Boolean = preferences(context, id).edit()
        .putString("target", target.encode()).putString("symbol", symbol.name).putString("labelStyle", labelStyle.name)
        .putString("label", label).putString("year", year)
        .putInt("pdfPage", image?.code ?: 0).putString("pdfPreview", preview).commit()

    companion object {
        private fun preferences(context: Context, id: Int) =
            context.getSharedPreferences("document-widget-$id", Context.MODE_PRIVATE)

        fun read(context: Context, id: Int): DocumentWidget? {
            val saved = preferences(context, id)
            val target = ReaderLaunchTarget.parse(saved.getString("target", null)) ?: return null
            val symbol = WidgetSymbol.entries.find { it.name == saved.getString("symbol", null) } ?: WidgetSymbol.FLAG
            val style = WidgetLabel.entries.find { it.name == saved.getString("labelStyle", null) } ?: WidgetLabel.TITLE
            return DocumentWidget(target, symbol, style, saved.getString("label", null) ?: target.key,
                saved.getString("year", null).orEmpty(), WidgetImage.entries.firstOrNull { it.code == saved.getInt("pdfPage", 0) },
                saved.getString("pdfPreview", null))
        }

        fun delete(context: Context, id: Int) {
            preferences(context, id).edit().clear().apply()
        }
    }
}

class DocumentWidgetProvider : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        ids.forEach { update(context, manager, it) }
    }

    override fun onDeleted(context: Context, ids: IntArray) {
        ids.forEach { DocumentWidget.delete(context, it) }
    }

    override fun onRestored(context: Context, oldIds: IntArray, newIds: IntArray) {
        val restored = oldIds.map { DocumentWidget.read(context, it) }
        oldIds.forEach { DocumentWidget.delete(context, it) }
        newIds.zip(restored).forEach { (id, widget) -> widget?.save(context, id) }
    }

    companion object {
        internal fun update(context: Context, manager: AppWidgetManager, id: Int) {
            val widget = DocumentWidget.read(context, id)
            val views = RemoteViews(context.packageName, R.layout.reader_document_widget)
            if (widget != null) {
                val preview = widget.preview?.let {
                    val bytes = runCatching { Base64.decode(it, Base64.NO_WRAP) }.getOrNull()
                    bytes?.let { BitmapFactory.decodeByteArray(it, 0, it.size) }
                }
                views.setViewVisibility(R.id.reader_widget_content, if (preview == null) View.VISIBLE else View.GONE)
                views.setViewVisibility(R.id.reader_widget_preview, if (preview == null) View.GONE else View.VISIBLE)
                if (preview != null) {
                    views.setImageViewBitmap(R.id.reader_widget_preview, preview)
                    views.setContentDescription(R.id.reader_widget_preview, widget.label)
                }
                val year = if (widget.symbol == WidgetSymbol.YEAR) widgetYearDigits(widget.year)?.replace("\n", "") else null
                views.setTextViewText(R.id.reader_widget_text, widget.label)
                views.setImageViewResource(R.id.reader_widget_symbol, widget.symbol.icon)
                views.setTextViewText(R.id.reader_widget_year_text, year.orEmpty())
                views.setViewVisibility(R.id.reader_widget_symbol, if (year == null) View.VISIBLE else View.GONE)
                views.setViewVisibility(R.id.reader_widget_year_text, if (year != null) View.VISIBLE else View.GONE)
                val intent = PendingIntent.getActivity(context, id, widget.target.launchIntent(context),
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
                views.setOnClickPendingIntent(R.id.reader_widget_root, intent)
            }
            manager.updateAppWidget(id, views)
        }
    }
}
