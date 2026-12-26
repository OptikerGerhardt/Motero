package org.zotero.android.screens.reader.toolbar

import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import org.zotero.android.screens.reader.data.EpubProgressMarker
import kotlin.math.abs
import kotlin.math.roundToInt

internal data class EpubTrackWindow(
    val start: Float,
    val end: Float,
    val markers: List<EpubProgressMarker>,
    val previous: List<EpubProgressMarker> = emptyList(),
    val next: List<EpubProgressMarker> = emptyList(),
    val pageRange: IntRange? = null,
) {
    fun project(fraction: Float): Float =
        if (start == end) .5f else ((fraction - start) / (end - start)).coerceIn(0f, 1f)

    fun unproject(position: Float): Float = start + position.coerceIn(0f, 1f) * (end - start)

    fun projectPage(page: Int): Float {
        val pages = requireNotNull(pageRange)
        return if (pages.first == pages.last) .5f else (page - pages.first).toFloat() / (pages.last - pages.first)
    }

    fun pageAt(position: Float): Int {
        val pages = requireNotNull(pageRange)
        return pages.first + (position.coerceIn(0f, 1f) * (pages.last - pages.first)).roundToInt()
    }

    fun markersAtPage(page: Int): List<EpubProgressMarker> = markers.filter { it.pageIndex == page }

    fun pdfHits(position: Float, width: Float, radius: Float): List<EpubProgressMarker> {
        val closest = markers.minByOrNull { abs(projectPage(requireNotNull(it.pageIndex)) - position) }
            ?: return emptyList()
        val page = requireNotNull(closest.pageIndex)
        return if (abs(projectPage(page) - position) * width <= radius) markersAtPage(page) else emptyList()
    }

    fun hits(at: Float, trackWidth: Float, targetRadius: Float, exactRadius: (EpubProgressMarker) -> Float): List<EpubProgressMarker> {
        fun distance(marker: EpubProgressMarker) = abs(at - trackWidth * project(marker.fraction))
        val nearby = markers.filter { distance(it) <= targetRadius }.sortedBy(::distance)
        val direct = nearby.filter { distance(it) <= exactRadius(it) }
        return direct.ifEmpty { nearby }
    }
}

internal val ReaderTrackPadding = 12.dp
internal val ReaderTrackDotSpacing = 5.dp
internal val ReaderTrackArrowWidth = 48.dp

internal fun pdfTrackWidth(pageCount: Int, availableWidth: Dp): Dp =
    minOf(availableWidth, maxOf(48.dp,
        ReaderTrackPadding * 2 + ReaderTrackDotSpacing * (pageCount - 1).coerceAtLeast(0)))

internal fun pdfTrackArrowWidth(width: Dp): Dp = minOf(ReaderTrackArrowWidth, width / 3)

internal fun pdfTrackWindow(
    pageCount: Int,
    pageIndex: Int,
    width: Dp,
    markers: List<EpubProgressMarker>,
): EpubTrackWindow {
    if (pageCount <= 0) return EpubTrackWindow(0f, 1f, emptyList(), pageRange = IntRange.EMPTY)
    val lastPage = pageCount - 1
    val current = pageIndex.coerceIn(0, lastPage)
    val arrow = pdfTrackArrowWidth(width)
    fun capacity(reserved: Dp): Int =
        (((width - reserved + .5.dp) / ReaderTrackDotSpacing).toInt() + 1).coerceIn(1, pageCount)
    val fullCapacity = capacity(ReaderTrackPadding * 2)
    val edgeCapacity = capacity(ReaderTrackPadding + arrow)
    val pagesBeforeCurrent = (edgeCapacity - 1) / 3
    val range = when {
        fullCapacity == pageCount -> 0..lastPage
        current <= pagesBeforeCurrent -> 0 until edgeCapacity
        lastPage - current <= edgeCapacity - 1 - pagesBeforeCurrent -> (pageCount - edgeCapacity)..lastPage
        else -> {
            val count = capacity(arrow * 2)
            val first = (current - (count - 1) / 3).coerceIn(0, pageCount - count)
            first until first + count
        }
    }
    val divisor = lastPage.coerceAtLeast(1)
    fun fraction(page: Int) = page.toFloat() / divisor
    fun pageEntry(page: Int) = EpubProgressMarker(
        kind = "page", locator = page.toString(), title = "", fraction = fraction(page), color = null, pageIndex = page,
    )
    val outline = epubTrackWindow(markers, fraction(current), visibleRange = fraction(range.first)..fraction(range.last))
    return outline.copy(
        markers = markers.filter { it.pageIndex?.let { page -> page in range } == true },
        previous = if (range.first > 0) listOf(pageEntry(range.first - 1)) + outline.previous else emptyList(),
        next = if (range.last < lastPage) listOf(pageEntry(range.last + 1)) + outline.next else emptyList(),
        pageRange = range,
    )
}

internal fun epubTrackWindow(
    markers: List<EpubProgressMarker>,
    current: Float,
    markerBudget: Int = 7,
    visibleRange: ClosedFloatingPointRange<Float>? = null,
): EpubTrackWindow {
    if (visibleRange != null) {
        val chapters = markers.filter { it.kind == "chapter" }
        val roots = chapters.groupBy { it.rootId ?: it.id }
        val activeRoot = chapters.lastOrNull { it.fraction <= current }?.let { it.rootId ?: it.id }
        fun edgeEntry(marker: EpubProgressMarker): Boolean {
            if (marker.kind == "bookmark") return true
            if (marker.kind != "chapter") return false
            val root = marker.rootId ?: marker.id
            return root == activeRoot || marker.depth == roots.getValue(root).minOf { it.depth }
        }
        return EpubTrackWindow(visibleRange.start, visibleRange.endInclusive,
            markers.filter { it.fraction in visibleRange },
            markers.filter { it.fraction < visibleRange.start && edgeEntry(it) },
            markers.filter { it.fraction > visibleRange.endInclusive && edgeEntry(it) })
    }
    val chapters = markers.filter { it.kind == "chapter" }
    if (chapters.size <= markerBudget) return EpubTrackWindow(0f, 1f, markers)

    val roots = chapters.groupBy { it.rootId ?: it.id }
    val rootStarts = roots.mapValues { (_, branch) -> branch.minOf { it.fraction } }
    val starts = rootStarts.values.distinct().sorted()
    val currentRootIndex = starts.indexOfLast { it <= current }.coerceAtLeast(0)
    val rootStart = starts[currentRootIndex]
    val localRoots = rootStarts.filterValues { it == rootStart }.keys
    val hasHierarchy = roots.values.any { it.size > 1 }
    val nextRoot = starts.getOrNull(currentRootIndex + 1)
    var start = if (currentRootIndex == 0) 0f else rootStart
    var limit = nextRoot
    if (!hasHierarchy) {
        val count = markerBudget.coerceIn(1, starts.size)
        val from = (currentRootIndex - count / 2).coerceIn(0, starts.size - count)
        start = if (from == 0) 0f else starts[from]
        limit = starts.getOrNull(from + count)
    } else {
        // Within an exceptionally dense branch, zoom into the immediate
        // subdivision containing the reader. Keep all levels in that span.
        var branch = chapters.filter { (it.rootId ?: it.id) in localRoots }
        while (branch.size > markerBudget) {
            val topDepth = branch.minOf { it.depth }
            val breaks = branch.filter { it.depth == topDepth + 1 }.map { it.fraction }
                .distinct().sorted().filter { it >= start && (limit == null || it < limit!!) }
            if (breaks.size < 2) break
            val index = breaks.indexOfLast { it <= current }.coerceAtLeast(0)
            val nextStart = breaks.getOrNull(index + 1) ?: limit
            if (index > 0) start = breaks[index]
            limit = nextStart
            branch = branch.filter { it.fraction >= start && (limit == null || it.fraction < limit!!) }
        }
    }
    val end = limit ?: 1f
    if (end <= start) return EpubTrackWindow(0f, 1f, markers)
    val visible = markers.filter { it.fraction >= start && (limit == null || it.fraction < end) }

    fun edgeMenu(heading: EpubProgressMarker): Boolean {
        val root = heading.rootId ?: heading.id
        // The adjacent part of the active top-level chapter stays expanded.
        // Elsewhere show the closest available heading to the root.
        return root in localRoots || heading.depth == roots.getValue(root).minOf { it.depth }
    }
    return EpubTrackWindow(start, end, visible,
        chapters.filter { it.fraction < start && edgeMenu(it) },
        if (limit == null) emptyList() else chapters.filter { it.fraction >= end && edgeMenu(it) })
}
