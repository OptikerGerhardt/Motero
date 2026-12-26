package org.zotero.android.screens.reader

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.gestures.FlingBehavior
import androidx.compose.foundation.gestures.ScrollScope
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import org.zotero.android.R
import org.zotero.android.screens.reader.PdfReaderSidebarDivider

@Composable
internal fun BoxScope.ReaderBottomPanel(viewModel: ReaderViewModel, viewState: ReaderViewState) {
    Column(Modifier.fillMaxWidth().align(Alignment.BottomStart)
        .background(MaterialTheme.colorScheme.surfaceContainer)
        .navigationBarsPadding().padding(bottom = 4.dp)) {
        PdfReaderSidebarDivider()
        Row(Modifier.fillMaxWidth().height(56.dp), verticalAlignment = Alignment.CenterVertically) {
            TextButton(onClick = viewModel::showAnnotationTagFilter,
                modifier = Modifier.widthIn(min = 48.dp),
                contentPadding = PaddingValues(horizontal = 4.dp)) {
                val count = viewState.annotationFilter?.tags?.size ?: 0
                Text(stringResource(R.string.boox_filter_tags) + if (count > 0) " ($count)" else "")
            }
            val colors = viewModel.annotationFilterColors()
            if (colors.isEmpty()) return@Row
            BoxWithConstraints(Modifier.weight(1f).padding(end = 4.dp)) {
                // Divide physical pixels first so rounding never hides the final circle.
                val cell = with(LocalDensity.current) {
                    (constraints.maxWidth / colors.size).toDp().coerceIn(32.dp, 40.dp)
                }
                val scroll = rememberScrollState()
                val snap = remember(scroll) {
                    object : FlingBehavior {
                        override suspend fun ScrollScope.performFling(initialVelocity: Float): Float {
                            val end = initialVelocity > 0f ||
                                (initialVelocity == 0f && scroll.value > scroll.maxValue / 2)
                            val target = if (end) scroll.maxValue else 0
                            scrollBy((target - scroll.value).toFloat())
                            return 0f
                        }
                    }
                }
                Row(Modifier.horizontalScroll(scroll, flingBehavior = snap)) {
                    colors.forEach { color ->
                        Box(Modifier.width(cell), contentAlignment = Alignment.Center) {
                            ReaderFilterColorButton(color, viewState.annotationFilter?.colors?.contains(color) == true) {
                                viewModel.toggleAnnotationFilterColor(color)
                            }
                        }
                    }
                }
            }
        }
    }
}
