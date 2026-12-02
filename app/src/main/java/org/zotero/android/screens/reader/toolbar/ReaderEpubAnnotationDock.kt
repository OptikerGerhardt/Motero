package org.zotero.android.screens.reader.toolbar

import androidx.compose.animation.core.animateDpAsState
import androidx.compose.foundation.Canvas
import android.os.SystemClock
import android.view.HapticFeedbackConstants
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.drag
import androidx.compose.foundation.gestures.waitForUpOrCancellation
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntRect
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Popup
import androidx.compose.ui.window.PopupPositionProvider
import androidx.compose.ui.window.PopupProperties
import org.zotero.android.R
import org.zotero.android.ereader.DeviceProfileStore
import org.zotero.android.ereader.deviceTween
import org.zotero.android.ereader.rejectPenPalms
import org.zotero.android.screens.reader.ReaderViewModel
import org.zotero.android.screens.reader.ReaderViewState
import org.zotero.android.screens.reader.data.EpubProgressMarker
import kotlin.math.roundToInt

@Composable
internal fun ReaderEpubAnnotationDock(viewModel: ReaderViewModel, state: ReaderViewState) {
    val tools = state.showCreationToolbar
    BoxWithConstraints(Modifier.fillMaxWidth().windowInsetsPadding(WindowInsets.navigationBarsIgnoringVisibility)
        .padding(horizontal = 8.dp, vertical = 12.dp), contentAlignment = Alignment.BottomCenter) {
        val layout = readerToolDockLayout(maxWidth.value, epub = true)
        val previewWidth = minOf(maxWidth * .8f, 560.dp)
        val toolWidth = layout.width.dp
        val (width, slide) = readerDockTransition(if (tools) toolWidth else previewWidth, tools)
        val optionsHeight by animateDpAsState(
            if (tools && state.pdfToolOptionsVisible) 48.dp else 0.dp,
            deviceTween(180), label = "epub tool options",
        )
        val travelPx = with(LocalDensity.current) { 60.dp.toPx() }
        Surface(Modifier.width(width).rejectPenPalms(),
            shape = RoundedCornerShape(16.dp), color = MaterialTheme.colorScheme.surfaceContainer) {
            Column {
                Box(Modifier.fillMaxWidth().height(optionsHeight).clipToBounds()) {
                    if (optionsHeight > 0.dp) ReaderPdfToolOptions(viewModel, state, Modifier.fillMaxWidth().height(48.dp))
                }
                Box(Modifier.fillMaxWidth().height(60.dp).clipToBounds()) {
                    EpubProgressTrack(state, !tools && state.isTopBarVisible,
                        Modifier.align(Alignment.Center).width(previewWidth).height(60.dp)
                            .graphicsLayer { translationY = -travelPx * slide },
                        onNavigate = viewModel::navigateEpubProgress,
                        onNavigateScreenPage = viewModel::navigateEpubScreenPage)
                    if (slide > 0f || tools) ReaderPdfAnnotationToolbar(viewModel, state,
                        Modifier.align(Alignment.Center).width(minOf(width, toolWidth)).height(60.dp)
                            .graphicsLayer { translationY = travelPx * (1 - slide) },
                        enabled = tools, showRedo = layout.redo && width >= toolWidth)
                }
            }
        }
    }
}

@Composable
internal fun EpubProgressTrack(
    state: ReaderViewState,
    enabled: Boolean,
    modifier: Modifier,
    onNavigateScreenPage: ((Int) -> Unit)? = null,
    onNavigate: (Float, EpubProgressMarker?) -> Unit,
) {
    val markers = state.epubProgressMarkers
    val color = MaterialTheme.colorScheme.onSurface
    val dots = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = .62f)
    val bookmark = painterResource(R.drawable.ic_reader_bookmark)
    val title = stringResource(R.string.reader_epub_navigation)
    val chapterLabel = stringResource(R.string.reader_epub_chapter)
    val bookmarkLabel = stringResource(R.string.reader_epub_bookmark)
    val previousLabel = stringResource(R.string.reader_epub_previous_chapter)
    val nextLabel = stringResource(R.string.reader_epub_next_chapter)
    fun markerLabel(marker: EpubProgressMarker): String =
        marker.title.ifBlank { if (marker.kind == "bookmark") bookmarkLabel else chapterLabel }

    var choices by remember { mutableStateOf(emptyList<EpubProgressMarker>()) }
    var menu by remember { mutableStateOf<EpubMenu?>(null) }
    LaunchedEffect(enabled, markers) { menu = null }
    val navigate by rememberUpdatedState(onNavigate)
    val screenPageCount = state.epubScreenPageCount
    val pageCount = screenPageCount ?: state.epubPageCount ?: 1
    val pageIndex = state.epubScreenPageIndex ?: state.epubPageIndex ?: 0
    val divisor = (pageCount - 1).coerceAtLeast(1)
    val current = pageIndex.toFloat() / divisor
    val openAt = remember(enabled) { current }
    val screenNavigate by rememberUpdatedState(onNavigateScreenPage)
    val host = LocalView.current
    var preview by remember { mutableStateOf<Int?>(null) }
    var dragTrack by remember { mutableStateOf<EpubTrackWindow?>(null) }

    BoxWithConstraints(modifier) {
        val budget = (maxWidth.value / 42).toInt().coerceIn(4, 9)
        val window = remember(markers, openAt, budget, maxWidth, screenPageCount) {
            if (screenPageCount == null) epubTrackWindow(markers, openAt, budget)
            else {
                val center = (openAt * divisor).roundToInt().coerceIn(0, divisor)
                fun windowFor(width: Float): EpubTrackWindow {
                    val capacity = ((width / 5f).toInt() + 1).coerceIn(2, pageCount.coerceAtLeast(2))
                    val first = (center - (capacity - 1) / 3).coerceIn(0, (pageCount - capacity).coerceAtLeast(0))
                    val last = (first + capacity - 1).coerceAtMost(divisor)
                    return epubTrackWindow(markers, openAt, budget, first.toFloat() / divisor..last.toFloat() / divisor)
                }
                var track = windowFor(maxWidth.value - 24f)
                repeat(2) {
                    val reserved = (if (track.previous.isEmpty()) 12f else 48f) +
                        (if (track.next.isEmpty()) 12f else 48f)
                    track = windowFor(maxWidth.value - reserved)
                }
                track
            }
        }
        val track = dragTrack ?: window
        val latestTrack by rememberUpdatedState(track)
        val latestPageCount by rememberUpdatedState(pageCount)
        val latestScreenPageCount by rememberUpdatedState(screenPageCount)
        Row(Modifier.fillMaxSize(), verticalAlignment = Alignment.CenterVertically) {
            if (track.previous.isNotEmpty()) EpubEdgeButton(enabled, previousLabel, false,
                menu == EpubMenu.Previous, { choices = track.previous; menu = EpubMenu.Previous },
                { menu = null }, choices, ::markerLabel) { marker -> menu = null; navigate(marker.fraction, marker) }
            Box(Modifier.weight(1f).fillMaxHeight()) {
                val interaction = if (enabled) Modifier
                    .semantics {
                        contentDescription = state.pageProgress?.let { "$title. $it" } ?: title
                        customActions = buildList {
                            for (marker in track.markers) {
                                add(CustomAccessibilityAction(markerLabel(marker)) { navigate(marker.fraction, marker); true })
                            }
                        }
                    }
                    .pointerInput(enabled) {
                        val tapSlop = viewConfiguration.touchSlop
                        awaitEachGesture {
                            val down = awaitFirstDown(requireUnconsumed = true)
                            down.consume()
                            val initial = latestTrack
                            val steps = (latestPageCount - 1).coerceAtLeast(1)
                            val left = if (initial.previous.isEmpty()) 12.dp.toPx() else 0f
                            val right = if (initial.next.isEmpty()) 12.dp.toPx() else 0f
                            val trackWidth = (size.width - left - right).coerceAtLeast(1f)
                            fun fraction(x: Float) = initial.unproject((x - left) / trackWidth)
                            val useScreenPages = latestScreenPageCount != null
                            fun goTo(x: Float) {
                                val position = fraction(x)
                                val toScreen = screenNavigate
                                if (useScreenPages && toScreen != null) {
                                    toScreen((position * steps).roundToInt())
                                } else navigate(position, null)
                            }
                            var held = true
                            val up = withTimeoutOrNull(viewConfiguration.longPressTimeoutMillis) {
                                waitForUpOrCancellation().also { held = false }
                            }
                            if (up != null) {
                                up.consume()
                                if (kotlin.math.abs(up.position.x - down.position.x) <= tapSlop) {
                                    val hits = initial.hits(up.position.x - left, trackWidth, 24.dp.toPx()) {
                                        if (it.kind == "bookmark") 7.dp.toPx() else 3.5.dp.toPx()
                                    }
                                    when {
                                        hits.size > 1 -> { choices = hits; menu = EpubMenu.Overlap }
                                        hits.size == 1 -> navigate(hits[0].fraction, hits[0])
                                        else -> goTo(up.position.x)
                                    }
                                }
                            } else if (held && currentEvent.changes.any { it.id == down.id && it.pressed }) {
                                dragTrack = initial
                                var position = currentEvent.changes.first { it.id == down.id }.position.x
                                preview = (fraction(position) * steps).roundToInt()
                                var lastHaptic = 0L
                                try {
                                    val completed = drag(down.id) { change ->
                                        change.consume()
                                        position = change.position.x
                                        val page = (fraction(position) * steps).roundToInt()
                                        if (page != preview) {
                                            preview = page
                                            val now = SystemClock.uptimeMillis()
                                            if (now - lastHaptic >= 45L) {
                                                host.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
                                                lastHaptic = now
                                            }
                                        }
                                    }
                                    if (completed) goTo(position)
                                } finally {
                                    preview = null
                                    dragTrack = null
                                }
                            }
                        }
                    } else Modifier
                Canvas(Modifier.fillMaxSize().then(interaction)) {
                    val left = if (track.previous.isEmpty()) 12.dp.toPx() else 0f
                    val right = if (track.next.isEmpty()) 12.dp.toPx() else 0f
                    val trackWidth = (size.width - left - right).coerceAtLeast(1f)
                    val centerY = size.height / 2
                    fun x(fraction: Float) = left + trackWidth * track.project(fraction)
                    if (screenPageCount != null) {
                        val first = (track.start * divisor).roundToInt()
                        val last = (track.end * divisor).roundToInt().coerceAtMost(pageCount - 1)
                        for (page in first..last) {
                            val dotX = if (pageCount == 1) left + trackWidth / 2 else x(page.toFloat() / divisor)
                            drawCircle(dots, 1.25.dp.toPx(), Offset(dotX, centerY))
                        }
                    } else {
                        val divisions = (trackWidth / 5.dp.toPx()).toInt().coerceAtLeast(1)
                        for (dot in 0..divisions) {
                            drawCircle(dots, 1.25.dp.toPx(), Offset(left + trackWidth * dot / divisions, centerY))
                        }
                    }
                    val markerX = if (screenPageCount == 1) left + trackWidth / 2
                        else x(preview?.let { it.toFloat() / divisor } ?: current)
                    drawCircle(color, 1.75.dp.toPx(), Offset(markerX, centerY))
                    for (marker in track.markers.filter { it.kind == "chapter" }) {
                        drawCircle(dots, 3.5.dp.toPx(), Offset(x(marker.fraction), centerY))
                    }
                    val flagSize = 14.dp.toPx()
                    for (marker in track.markers.filter { it.kind == "bookmark" }) {
                        val tint = marker.bookmarkTint() ?: color
                        translate(x(marker.fraction) - flagSize / 2, centerY - flagSize / 2) {
                            with(bookmark) { draw(Size(flagSize, flagSize), colorFilter = ColorFilter.tint(tint)) }
                        }
                    }
                    val gap = 8.dp.toPx()
                    val tipSize = 3.dp.toPx()
                    for (direction in listOf(-1, 1)) {
                        val tipY = centerY + direction * gap
                        val triangle = Path().apply {
                            moveTo(markerX, tipY)
                            lineTo(markerX - tipSize, tipY + direction * tipSize)
                            lineTo(markerX + tipSize, tipY + direction * tipSize)
                            close()
                        }
                        drawPath(triangle, color)
                    }
                }
                preview?.let { page ->
                    val chapter = markers.lastOrNull { it.kind == "chapter" && it.fraction <= page.toFloat() / divisor }
                    Text(listOfNotNull((page + 1).toString(), chapter?.title?.takeIf { it.isNotBlank() }).joinToString(" · "),
                        Modifier.align(Alignment.TopCenter).padding(horizontal = 12.dp),
                        style = MaterialTheme.typography.labelSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                EpubMarkerMenu(enabled && menu == EpubMenu.Overlap, choices, { menu = null }, ::markerLabel) { marker ->
                    menu = null
                    navigate(marker.fraction, marker)
                }
            }
            if (track.next.isNotEmpty()) EpubEdgeButton(enabled, nextLabel, true,
                menu == EpubMenu.Next, { choices = track.next; menu = EpubMenu.Next },
                { menu = null }, choices, ::markerLabel) { marker -> menu = null; navigate(marker.fraction, marker) }
        }
    }
}

private enum class EpubMenu { Previous, Overlap, Next }

@Composable
private fun EpubEdgeButton(
    enabled: Boolean,
    description: String,
    forward: Boolean,
    expanded: Boolean,
    onOpen: () -> Unit,
    onDismiss: () -> Unit,
    choices: List<EpubProgressMarker>,
    label: (EpubProgressMarker) -> String,
    onSelect: (EpubProgressMarker) -> Unit,
) {
    Box {
        val tint = MaterialTheme.colorScheme.onSurfaceVariant
        IconButton(onClick = onOpen, enabled = enabled, modifier = Modifier.semantics { contentDescription = description }) {
            Canvas(Modifier.size(16.dp)) {
                val tip = 4.dp.toPx()
                val direction = if (forward) 1 else -1
                val point = Offset(center.x + direction * tip, center.y)
                drawLine(tint, Offset(center.x - direction * tip, center.y - tip), point, 1.5.dp.toPx())
                drawLine(tint, Offset(center.x - direction * tip, center.y + tip), point, 1.5.dp.toPx())
            }
        }
        EpubMarkerMenu(enabled && expanded, choices, onDismiss, label, onSelect)
    }
}

@Composable
private fun EpubMarkerMenu(
    expanded: Boolean,
    choices: List<EpubProgressMarker>,
    onDismiss: () -> Unit,
    label: (EpubProgressMarker) -> String,
    onSelect: (EpubProgressMarker) -> Unit,
) {
    val profile by DeviceProfileStore.state.collectAsState()
    val menuShape = RoundedCornerShape(16.dp)
    val menuColor = MaterialTheme.colorScheme.surfaceContainer
    val menuWidth = Modifier.widthIn(min = 160.dp, max = 320.dp)
    val entries: @Composable () -> Unit = {
        val totals = choices.groupingBy(label).eachCount()
        val occurrences = mutableMapOf<String, Int>()
        choices.forEach { marker ->
            val text = label(marker)
            val repeated = totals.getValue(text) > 1
            val occurrence = occurrences.getOrDefault(text, 0) + 1
            occurrences[text] = occurrence
            DropdownMenuItem(
                text = {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        if (marker.kind == "bookmark") {
                            Icon(
                                painter = painterResource(R.drawable.ic_reader_bookmark),
                                contentDescription = stringResource(R.string.reader_epub_bookmark),
                                modifier = Modifier.size(18.dp),
                                tint = marker.bookmarkTint() ?: MaterialTheme.colorScheme.onSurface,
                            )
                            Spacer(Modifier.width(12.dp))
                        }
                        Text(
                            text = if (repeated) "$text ($occurrence)" else text,
                            modifier = Modifier.padding(start = (marker.depth.coerceIn(0, 6) * 12).dp),
                            color = MaterialTheme.colorScheme.onSurface,
                            style = MaterialTheme.typography.bodyLarge,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                },
                onClick = { onSelect(marker) },
            )
        }
    }
    if (!profile.eReader) {
        DropdownMenu(
            expanded = expanded,
            onDismissRequest = onDismiss,
            modifier = menuWidth,
            shape = menuShape,
            containerColor = menuColor,
            tonalElevation = 0.dp,
        ) { entries() }
    } else if (expanded) {
        Popup(epubInstantMenuPosition, onDismissRequest = onDismiss, properties = PopupProperties(focusable = true)) {
            Surface(shape = menuShape, color = menuColor, shadowElevation = 4.dp) {
                Column(menuWidth.heightIn(max = 360.dp)
                    .verticalScroll(rememberScrollState()).padding(vertical = 8.dp)) { entries() }
            }
        }
    }
}

private fun EpubProgressMarker.bookmarkTint(): Color? =
    color?.removePrefix("#")?.takeIf { it.length == 6 }?.toLongOrNull(16)
        ?.let { Color((0xFF000000L or it).toInt()) }

private val epubInstantMenuPosition = object : PopupPositionProvider {
    override fun calculatePosition(
        anchorBounds: IntRect,
        windowSize: IntSize,
        layoutDirection: LayoutDirection,
        popupContentSize: IntSize,
    ): IntOffset {
        val left = if (layoutDirection == LayoutDirection.Ltr) anchorBounds.left
            else anchorBounds.right - popupContentSize.width
        val above = anchorBounds.top - popupContentSize.height
        val top = if (above >= 0) above else anchorBounds.bottom
        return IntOffset(left.coerceIn(0, (windowSize.width - popupContentSize.width).coerceAtLeast(0)),
            top.coerceIn(0, (windowSize.height - popupContentSize.height).coerceAtLeast(0)))
    }
}
