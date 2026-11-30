package org.zotero.android.screens.reader.scrubber

import android.graphics.Bitmap
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.livedata.observeAsState
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.platform.LocalViewConfiguration
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.platform.ViewConfiguration
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import org.zotero.android.R
import org.zotero.android.uicomponents.foundation.safeClickable
import org.zotero.android.uicomponents.theme.CustomTheme
import kotlin.math.roundToInt

private val ScrubberThumbnailHeight = 44.dp
private val ScrubberPreviewWidth = 40.dp
private val ScrubberSelectedBorderWidth = 2.5.dp


@Composable
internal fun ReaderPageIndicatorLabel(
    visible: Boolean,
    viewModel: ReaderScrubberViewModel = viewModel(),
) {
    val viewState by viewModel.viewStates.observeAsState(ReaderScrubberViewState())
    val selectedPage = viewState.selectedPage
    val pageCount = viewState.thumbnailCache.size

    AnimatedVisibility(
        visible = visible && selectedPage != null && pageCount > 0,
        enter = if (org.zotero.android.ereader.DeviceProfileStore.state.value.eReader) androidx.compose.animation.EnterTransition.None else fadeIn(),
        exit = if (org.zotero.android.ereader.DeviceProfileStore.state.value.eReader) androidx.compose.animation.ExitTransition.None else fadeOut(),
    ) {
        if (selectedPage != null && pageCount > 0) {
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(16.dp))
                    .background(MaterialTheme.colorScheme.surfaceContainer)
                    .padding(horizontal = 14.dp, vertical = 6.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    text = "${selectedPage + 1} of $pageCount",
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    style = MaterialTheme.typography.bodySmall,
                )
            }
        }
    }
}

private val PageHistoryArrowSize = 32.dp
private val PageHistoryArrowIconSize = 18.dp

@Composable
internal fun ReaderPageHistoryArrowButton(
    isForward: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Box(
        modifier = modifier
            .size(PageHistoryArrowSize)
            .clip(CircleShape)
            .background(MaterialTheme.colorScheme.surfaceContainer)
            .safeClickable(
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
                onClick = onClick,
            ),
        contentAlignment = Alignment.Center,
    ) {
        Icon(
            painter = painterResource(id = R.drawable.arrow_back_24dp),
            contentDescription = null,
            tint = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier
                .size(PageHistoryArrowIconSize)
                .graphicsLayer(rotationZ = if (isForward) 180f else 0f),
        )
    }
}

@Composable
internal fun ReaderPageScrubber(
    viewModel: ReaderScrubberViewModel = viewModel(),
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    val viewState by viewModel.viewStates.observeAsState(ReaderScrubberViewState())
    ReaderPageScrubberContent(
        viewState = viewState,
        modifier = modifier,
        enabled = enabled,
        onLandmarksComputed = viewModel::onLandmarksComputed,
        onScrubStart = viewModel::onScrubStart,
        onScrubTo = viewModel::onScrubTo,
        onScrubEnd = viewModel::onScrubEnd,
        onTapAt = viewModel::onTapAt,
    )
}

/**
 * The same composable used in production, with its state/callbacks supplied by the caller.
 * Keeps the Hilt ViewModel out of layout instrumentation, without replacing the UI
 * with a synthetic row. Test tags mark the actual row, touch track and hitboxes.
 */
@Composable
internal fun ReaderPageScrubberContent(
    viewState: ReaderScrubberViewState,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    onLandmarksComputed: (List<Int>) -> Unit,
    onScrubStart: () -> Unit,
    onScrubTo: (Int) -> Unit,
    onScrubEnd: () -> Unit,
    onTapAt: (Int) -> Unit,
) {
    val pageCount = viewState.thumbnailCache.size
    val density = LocalDensity.current

    var contentWidthPx by remember { mutableIntStateOf(0) }
    var dragXPx by remember { mutableFloatStateOf(0f) }

    BoxWithConstraints(modifier) {
        val maxAllowedWidth = maxWidth
        val horizontalPillPadding = 8.dp

        // BoxWithConstraints already exposes physical pixel constraints. Converting its
        // maxWidth back to pixels can double-scale when density is overridden.
        val rowBudgetPx = (constraints.maxWidth - 2 * with(density) { horizontalPillPadding.roundToPx() })
            .coerceAtLeast(0)
        val slotWidthsPx = remember(rowBudgetPx, pageCount, density.density) {
            computeScrubberSlotWidths(rowBudgetPx, pageCount, density.density)
        }
        val landmarkPageIndices = remember(pageCount, slotWidthsPx) {
            computeLandmarkIndices(pageCount, slotWidthsPx.size)
        }

        LaunchedEffect(landmarkPageIndices) {
            if (landmarkPageIndices.isNotEmpty()) {
                onLandmarksComputed(landmarkPageIndices)
            }
        }

        Box(
            modifier = Modifier
                .width(maxAllowedWidth),
        ) {
            val fastLongPressViewConfiguration = rememberFastLongPressViewConfiguration()
            // The PDF page track maps physical x=0 to page zero, independent
            // of the surrounding UI locale. Keep thumbnails and the selected
            // preview in that same coordinate system (including offset/alignment).
            CompositionLocalProvider(
                LocalViewConfiguration provides fastLongPressViewConfiguration,
                LocalLayoutDirection provides LayoutDirection.Ltr,
            ) {
                Box(
                    modifier = Modifier
                        .padding(horizontal = horizontalPillPadding, vertical = 8.dp)
                        .testTag("reader-scrubber-track")
                        .onSizeChanged { contentWidthPx = it.width }
                        .pointerInput(pageCount, enabled) {
                            if (enabled && pageCount > 0) {
                                detectDragGesturesAfterLongPress(
                                    onDragStart = { offset ->
                                        dragXPx = offset.x.coerceIn(0f, size.width.toFloat())
                                        onScrubStart()
                                        onScrubTo(
                                            pageFromX(
                                                offset.x,
                                                size.width,
                                                pageCount
                                            )
                                        )
                                    },
                                    onDrag = { change, _ ->
                                        change.consume()
                                        dragXPx =
                                            change.position.x.coerceIn(0f, size.width.toFloat())
                                        onScrubTo(
                                            pageFromX(
                                                change.position.x,
                                                size.width,
                                                pageCount
                                            )
                                        )
                                    },
                                    onDragEnd = { onScrubEnd() },
                                    onDragCancel = { onScrubEnd() },
                                )
                            }
                        }
                        .pointerInput(pageCount, enabled) {
                            if (enabled && pageCount > 0) {
                                detectTapGestures(
                                    onTap = { offset ->
                                        onTapAt(
                                            pageFromX(
                                                offset.x,
                                                size.width,
                                                pageCount
                                            )
                                        )
                                    },
                                )
                            }
                        },
                ) {
                    // Measure and position in physical pixels. Row's dp spacing and
                    // child constraints can round independently at fractional density,
                    // causing a cumulative right-hand gap despite exact slot arithmetic.
                    Layout(
                        modifier = Modifier.fillMaxWidth().testTag("reader-scrubber-row"),
                        content = {
                            landmarkPageIndices.forEachIndexed { position, index ->
                                ScrubberThumbnail(
                                    bitmap = viewState.thumbnailCache.getOrNull(index),
                                    height = ScrubberThumbnailHeight,
                                    modifier = Modifier,
                                    testId = position,
                                )
                            }
                        },
                    ) { measurables, constraints ->
                        val gapPx = (6.dp).roundToPx()
                        val placeables = measurables.mapIndexed { index, measurable ->
                            val widthPx = slotWidthsPx[index]
                            measurable.measure(Constraints.fixedWidth(widthPx).copy(
                                minHeight = 0,
                                maxHeight = constraints.maxHeight,
                            ))
                        }
                        val heightPx = placeables.maxOfOrNull { it.height } ?: 0
                        layout(constraints.maxWidth, heightPx) {
                            var x = 0
                            placeables.forEach { placeable ->
                                placeable.placeRelative(x, (heightPx - placeable.height) / 2)
                                x += placeable.width + gapPx
                            }
                        }
                    }

                    val selectedPage = viewState.selectedPage
                    if (selectedPage != null) {
                        val previewWidthPx = with(density) { ScrubberPreviewWidth.toPx() }
                        val maxOffsetPx = (contentWidthPx - previewWidthPx).coerceAtLeast(0f)
                        val rawXPx = if (viewState.isScrubbing) {
                            dragXPx
                        } else {
                            pageToX(selectedPage, pageCount, contentWidthPx)
                        }
                        val previewOffsetPx =
                            (rawXPx - previewWidthPx / 2).coerceIn(0f, maxOffsetPx)

                        Box(
                            modifier = Modifier
                                .align(Alignment.CenterStart)
                                .offset { IntOffset(previewOffsetPx.roundToInt(), 0) }
                                .width(ScrubberPreviewWidth)
                                .height(ScrubberThumbnailHeight)
                                .testTag("reader-scrubber-selected-preview")
                                .clip(RoundedCornerShape(6.dp))
                                .background(MaterialTheme.colorScheme.surface)
                                .border(
                                    width = ScrubberSelectedBorderWidth,
                                    color = MaterialTheme.colorScheme.primary,
                                    shape = RoundedCornerShape(6.dp),
                                ),
                            contentAlignment = Alignment.Center,
                        ) {
                            val previewBitmap = viewState.thumbnailCache.getOrNull(selectedPage)
                            if (previewBitmap == null) {
                                CircularProgressIndicator(
                                    modifier = Modifier.size(16.dp),
                                    color = CustomTheme.colors.secondaryContent,
                                    strokeWidth = 2.dp,
                                )
                            } else {
                                Image(
                                    modifier = Modifier.fillMaxSize(),
                                    bitmap = previewBitmap.asImageBitmap(),
                                    contentDescription = null,
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun rememberFastLongPressViewConfiguration(): ViewConfiguration {
    val original = LocalViewConfiguration.current
    return remember(original) {
        object : ViewConfiguration by original {
            override val longPressTimeoutMillis: Long
                get() = original.longPressTimeoutMillis / 4
        }
    }
}

@Composable
private fun ScrubberThumbnail(
    bitmap: Bitmap?,
    height: Dp,
    modifier: Modifier,
    testId: Int,
) {
    val cellModifier = modifier
        .clip(shape = RoundedCornerShape(6.dp))
        .background(MaterialTheme.colorScheme.surface)
        .testTag("reader-scrubber-cell-$testId")

    Box(
        modifier = cellModifier.height(height),
        contentAlignment = Alignment.Center,
    ) {
        if (bitmap == null) {
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier
                    .fillMaxSize(),
            ) {
                CircularProgressIndicator(
                    modifier = Modifier.size(16.dp),
                    color = CustomTheme.colors.secondaryContent,
                    strokeWidth = 2.dp,
                )
            }
        } else {
            Image(
                modifier = Modifier.fillMaxSize(),
                bitmap = bitmap.asImageBitmap(),
                contentScale = ContentScale.Fit,
                contentDescription = null,
            )
        }
    }
}

/**
 * Partition the measured row width into thumbnail hitboxes. The remainder is assigned
 * one pixel at a time, so no trailing unused strip remains at fractional densities.
 */
internal fun computeScrubberSlotWidths(contentWidthPx: Int, pageCount: Int, densityValue: Float): List<Int> {
    if (pageCount <= 0 || contentWidthPx <= 0 || densityValue <= 0f) return emptyList()
    val spacingPx = (6f * densityValue).roundToInt()
    val targetWidthPx = (32f * densityValue).roundToInt().coerceAtLeast(1)
    // Keep at least one physical pixel per hitbox, even in a tiny constrained viewport.
    // A forced two-cell minimum would otherwise overflow when the gap alone exceeds the budget.
    val maxFittingCount = ((contentWidthPx.toLong() + spacingPx) / (spacingPx + 1L))
        .coerceAtLeast(1L).coerceAtMost(pageCount.toLong()).toInt()
    val preferredCount = ((contentWidthPx.toLong() + spacingPx) / (targetWidthPx + spacingPx))
        .coerceAtLeast(2L).coerceAtMost(pageCount.toLong()).toInt()
    val count = if (pageCount == 1) 1 else preferredCount.coerceAtMost(maxFittingCount)
    val gapPx = spacingPx * (count - 1)
    val usablePx = (contentWidthPx - gapPx).coerceAtLeast(0)
    val base = usablePx / count
    val remainder = usablePx % count
    return List(count) { index -> base + if (index < remainder) 1 else 0 }
}

private fun computeLandmarkIndices(pageCount: Int, desiredCount: Int): List<Int> {
    if (pageCount <= 0 || desiredCount <= 0) {
        return emptyList()
    }
    val count = desiredCount.coerceIn(1, pageCount)
    if (count == 1) {
        return listOf(0)
    }
    return (0 until count).map { i ->
        ((i * (pageCount - 1).toFloat()) / (count - 1)).roundToInt()
    }.distinct()
}

private fun pageFromX(x: Float, widthPx: Int, pageCount: Int): Int {
    if (pageCount <= 0 || widthPx <= 0) {
        return 0
    }
    val fraction = (x / widthPx).coerceIn(0f, 1f)
    return (fraction * (pageCount - 1)).roundToInt().coerceIn(0, pageCount - 1)
}

private fun pageToX(page: Int, pageCount: Int, widthPx: Int): Float {
    if (pageCount <= 1 || widthPx <= 0) {
        return 0f
    }
    return (page.toFloat() / (pageCount - 1).toFloat()) * widthPx
}
