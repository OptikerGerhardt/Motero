package org.zotero.android.screens.reader.toolbar

import androidx.compose.foundation.background
import org.zotero.android.ereader.rejectPenPalms
import androidx.compose.animation.core.animateDpAsState
import org.zotero.android.ereader.deviceTween as tween
import androidx.compose.animation.core.Animatable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.*
import androidx.compose.runtime.livedata.observeAsState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.res.stringResource
import org.zotero.android.R
import org.zotero.android.ereader.DeviceProfileStore
import org.zotero.android.screens.reader.ReaderViewModel
import org.zotero.android.screens.reader.ReaderViewState
import org.zotero.android.screens.reader.scrubber.ReaderPageIndicatorLabel
import org.zotero.android.screens.reader.scrubber.ReaderPageScrubber
import org.zotero.android.screens.reader.scrubber.ReaderScrubberViewModel
import org.zotero.android.screens.reader.scrubber.ReaderScrubberViewState

/** A single bottom-anchored surface; mode changes never resize the PDF viewport. */
@Composable
internal fun ReaderPdfBottomDock(viewModel: ReaderViewModel, state: ReaderViewState, scrubber: ReaderScrubberViewModel, visible: Boolean) {
    val previews by scrubber.viewStates.observeAsState(ReaderScrubberViewState())
    val tools = state.showCreationToolbar
    val profile by DeviceProfileStore.state.collectAsState()
    val density = LocalDensity.current
    BoxWithConstraints(Modifier.fillMaxWidth().windowInsetsPadding(WindowInsets.navigationBarsIgnoringVisibility)
        .padding(horizontal = 8.dp, vertical = 12.dp), contentAlignment = Alignment.BottomCenter) {
        val trackWidth = minOf(maxWidth * .8f, 560.dp)
        val screens = state.readingModeEnabled && (state.epubScreenPageCount ?: 0) > 0
        val current = if (screens) state.epubScreenPageIndex else state.epubPageIndex
        val pageCount = if (screens) state.epubScreenPageCount!! else state.pdfPageCount.takeIf { it > 0 } ?: previews.thumbnailCache.size
        val useDots = state.readingModeEnabled || profile.pdfProgressTrack
        val previewWidth = if (useDots) pdfTrackWidth(pageCount, trackWidth) else minOf(trackWidth,
            (previews.thumbnailCache.size.coerceAtLeast(1) * 38 + 10).dp).coerceAtLeast(48.dp)
        val toolLayout = readerToolDockLayout(maxWidth.value, epub = false, readingMode = state.readingModeEnabled)
        val toolWidth = toolLayout.width.dp
        val (width, slide) = readerDockTransition(if (tools) toolWidth else previewWidth, tools)
        val contentWidth = minOf(width, toolWidth)
        val optionTool = state.activeTool
        val optionSize = if (optionTool == org.zotero.android.screens.reader.data.ReaderAnnotationTool.ink ||
            optionTool == org.zotero.android.screens.reader.data.ReaderAnnotationTool.text) 96.dp else 48.dp
        val optionsHeight by animateDpAsState(
            if (tools && state.pdfToolOptionsVisible) optionSize else 0.dp,
            tween(180), label = "dock options height")
        val travelPx = with(density) { 60.dp.toPx() }
        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
            if (state.readingModeEnabled && !tools && pageCount > 0) {
                androidx.compose.material3.Text(
                    stringResource(R.string.reader_pdf_page_of_count, (current ?: 0) + 1, pageCount),
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurface,
                    modifier = Modifier.background(MaterialTheme.colorScheme.surfaceContainer, RoundedCornerShape(12.dp))
                        .padding(horizontal = 10.dp, vertical = 4.dp)
                )
            } else ReaderPageIndicatorLabel(visible = !tools, viewModel = scrubber)
            Surface(Modifier.width(width).rejectPenPalms(), shape = RoundedCornerShape(16.dp), color = MaterialTheme.colorScheme.surfaceContainer) {
                Column {
                    Box(Modifier.fillMaxWidth().height(optionsHeight).clipToBounds(), contentAlignment = Alignment.BottomCenter) {
                        if (tools && state.pdfToolOptionsVisible || optionsHeight > 0.dp) {
                            ReaderPdfToolOptions(viewModel, state, Modifier.width(contentWidth).height(optionSize))
                        }
                    }
                    Box(Modifier.fillMaxWidth().height(60.dp).clipToBounds()) {
                        val previewModifier = Modifier.align(Alignment.Center)
                            .graphicsLayer { translationY = -travelPx * slide }
                        if (useDots) {
                            val index = if (state.readingModeEnabled) current ?: 0 else previews.selectedPage ?: 0
                            val markers = if (screens) state.epubProgressMarkers else remember(pageCount, state.outlineSnapshot, state.annotationsUpdatedCounter, state.sortedKeys) {
                                viewModel.pdfTrackMarkers(pageCount)
                            }
                            CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                                ReaderProgressTrack(ReaderTrackContent(index, pageCount, markers, pageProgress =
                                    stringResource(R.string.reader_pdf_page_of_count, index + 1, pageCount)),
                                    enabled = !tools && visible && !state.isReaderLoading,
                                    modifier = previewModifier.requiredWidth(previewWidth).height(60.dp),
                                    onNavigatePage = if (screens) viewModel::navigateEpubScreenPage else viewModel::navigatePdfTrackPage,
                                    onNavigate = { _, marker ->
                                        if (screens && marker != null && marker.kind != "page") {
                                            viewModel.navigateEpubProgress(marker.fraction, marker)
                                        } else if (screens) marker?.pageIndex?.let(viewModel::navigateEpubScreenPage)
                                        else if (marker?.kind == "page") marker.pageIndex?.let(viewModel::navigatePdfTrackPage)
                                        else marker?.let(viewModel::navigatePdfTrackMarker)
                                    },
                                    fullyHidden = slide >= 1f, pdf = true)
                            }
                        } else {
                            ReaderPageScrubber(viewModel = scrubber, enabled = !tools && visible,
                                modifier = previewModifier.width(previewWidth))
                        }
                        if (slide > 0f || tools) ReaderPdfAnnotationToolbar(viewModel, state,
                            modifier = Modifier.width(contentWidth).height(60.dp).align(Alignment.Center)
                                .graphicsLayer { translationY = travelPx * (1f - slide) }, enabled = tools, showRedo = toolLayout.redo && width >= toolWidth)
                    }
                }
            }
        }
    }
}

@Composable
internal fun readerDockTransition(target: androidx.compose.ui.unit.Dp, tools: Boolean): Pair<androidx.compose.ui.unit.Dp, Float> {
    val targetWidth = target.value
    val animatedWidth = remember { Animatable(targetWidth) }
    val animatedSlide = remember { Animatable(if (tools) 1f else 0f) }
    // Sequence from the actual animated width so interruptions do not clip the outgoing content.
    LaunchedEffect(tools, targetWidth) {
        val timing = dockTiming(animatedWidth.value, targetWidth)
        val targetSlide = if (tools) 1f else 0f
        if (timing.widthDelay == 0) {
            if (animatedWidth.value != targetWidth) animatedWidth.animateTo(targetWidth, tween(timing.contentDelay))
            if (animatedSlide.value != targetSlide) animatedSlide.animateTo(targetSlide, tween(180))
        } else {
            if (animatedSlide.value != targetSlide) animatedSlide.animateTo(targetSlide, tween(timing.widthDelay))
            if (animatedWidth.value != targetWidth) animatedWidth.animateTo(targetWidth, tween(140))
        }
    }
    return animatedWidth.value.dp to animatedSlide.value
}

internal data class DockTiming(val widthDelay: Int, val contentDelay: Int)
internal fun dockTiming(from: Float, to: Float): DockTiming =
    if (to > from) DockTiming(0, 140) else DockTiming(180, 0)
