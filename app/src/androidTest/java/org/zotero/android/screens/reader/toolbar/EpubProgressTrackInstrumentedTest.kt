package org.zotero.android.screens.reader.toolbar

import androidx.compose.foundation.layout.size
import androidx.compose.material3.MaterialTheme
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.click
import androidx.compose.ui.unit.dp
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.zotero.android.R
import org.zotero.android.screens.reader.data.EpubProgressMarker

@RunWith(AndroidJUnit4::class)
class EpubProgressTrackInstrumentedTest {
    @get:Rule val compose = createComposeRule()

    @Test
    fun enlargedCoincidentTargetsAreBothReachableAndTheEndsNavigate() {
        val chapter = EpubProgressMarker("chapter", "chapter.xhtml", "Chapter two", .5f, null)
        val bookmark = EpubProgressMarker("bookmark", "epubcfi(/6/2!/4/1:0)", "Saved passage", .5f, "#ffd400")
        val opens = mutableListOf<Pair<Float, EpubProgressMarker?>>()
        compose.setContent {
            MaterialTheme {
                ReaderProgressTrack(
                    content = ReaderTrackContent(4, 9, listOf(chapter, bookmark)),
                    enabled = true,
                    modifier = Modifier.size(300.dp, 60.dp).testTag("epub-progress-track"),
                    onNavigate = { fraction, marker -> opens.add(fraction to marker) },
                )
            }
        }
        val track = compose.onNodeWithTag("epub-progress-track")
        // 18dp to the right of the glyph still hits both discrete targets.
        repeat(2) { choice ->
            track.performTouchInput { click(center + Offset(width * .06f, 0f)) }
            compose.onNodeWithText(if (choice == 0) "Chapter two" else "Saved passage").performClick()
        }
        track.performTouchInput {
            click(Offset(2f, center.y))
            click(Offset(width - 2f, center.y))
        }
        compose.runOnIdle {
            assertEquals(listOf(chapter, bookmark, null, null), opens.map { it.second })
            assertTrue(opens[2].first < .02f)
            assertTrue(opens[3].first > .98f)
        }
    }
    @Test
    fun holdingAndDraggingAcrossAChapterCommitsOnlyTheLastScreenPage() {
        val chapter = EpubProgressMarker("chapter", "chapter.xhtml", "Chapter two", .5f, null)
        val pages = mutableListOf<Int>()
        val markerTaps = mutableListOf<EpubProgressMarker?>()
        compose.setContent {
            MaterialTheme {
                ReaderProgressTrack(
                    content = ReaderTrackContent(50, 101, listOf(chapter), useScreenPages = true),
                    enabled = true,
                    modifier = Modifier.size(300.dp, 60.dp).testTag("epub-screen-pages"),
                    onNavigatePage = { pages.add(it) },
                    onNavigate = { _, marker -> markerTaps.add(marker) },
                )
            }
        }
        compose.onNodeWithTag("epub-screen-pages").performTouchInput {
            down(Offset(width * .12f, center.y))
            advanceEventTime(600)
            moveTo(Offset(width * .48f, center.y))
            moveTo(Offset(width * .79f, center.y))
            up()
        }
        compose.runOnIdle {
            assertTrue(markerTaps.isEmpty())
            assertEquals(1, pages.size)
            assertTrue(pages.single() in 70..85)
        }
    }

    @Test
    fun pdfTrackNavigatesOnTapAndCommitsOnlyOnceOnDragRelease() {
        val pages = mutableListOf<Int>()
        compose.setContent {
            MaterialTheme {
                ReaderProgressTrack(
                    content = ReaderTrackContent(50, 101),
                    enabled = true,
                    modifier = Modifier.size(300.dp, 60.dp).testTag("pdf-progress-track"),
                    onNavigatePage = { pages.add(it) },
                    pdf = true,
                )
            }
        }
        val track = compose.onNodeWithTag("pdf-progress-track")
        track.performTouchInput { click(Offset(114.3.dp.toPx(), center.y)) }
        compose.runOnIdle { assertEquals(listOf(50), pages) }
        track.performTouchInput {
            down(Offset(width * .55f, center.y))
            moveTo(Offset(width * .68f, center.y))
            moveTo(Offset(width * .9f, center.y))
        }
        compose.runOnIdle { assertEquals(listOf(50), pages) }
        track.performTouchInput { up() }
        compose.runOnIdle {
            assertEquals(2, pages.size)
            assertEquals(77, pages.last())
        }
    }

    @Test
    fun pdfMarkersUseTheirPageDotsAndEdgeMenusKeepNavigationReachable() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val chapter = EpubProgressMarker("chapter", "section", "Section", .43f, null, pageIndex = 43)
        val bookmark = EpubProgressMarker("bookmark", "note", "Bookmark", .43f, "#ffd400", pageIndex = 43)
        val later = EpubProgressMarker("chapter", "later", "Later section", .9f, null, pageIndex = 90)
        val selected = mutableListOf<EpubProgressMarker?>()
        val pages = mutableListOf<Int>()
        compose.setContent {
            MaterialTheme {
                ReaderProgressTrack(
                    content = ReaderTrackContent(50, 101, listOf(chapter, bookmark, later)),
                    enabled = true,
                    modifier = Modifier.size(300.dp, 60.dp).testTag("pdf-markers"),
                    onNavigatePage = { pages.add(it) },
                    onNavigate = { _, marker -> selected.add(marker) },
                    pdf = true,
                )
            }
        }
        val track = compose.onNodeWithTag("pdf-markers")
        // Two 48dp arrows leave 204dp for the 41 page dots (indices 37–77).
        track.performTouchInput { click(Offset(78.6.dp.toPx(), center.y)) }
        compose.onNodeWithText("Bookmark").performClick()
        track.performTouchInput { click(Offset(78.6.dp.toPx(), center.y)) }
        compose.onNodeWithText("Section").performClick()
        compose.runOnIdle { assertEquals(listOf(bookmark, chapter), selected) }

        compose.onNodeWithContentDescription(context.getString(R.string.reader_pdf_previous_pages)).performClick()
        compose.onNodeWithText("${context.getString(R.string.page)} 37").performClick()
        compose.runOnIdle { assertEquals(36, selected.last()?.pageIndex) }
        compose.onNodeWithContentDescription(context.getString(R.string.reader_pdf_next_pages)).performClick()
        compose.onNodeWithText("Later section").performClick()
        compose.runOnIdle { assertEquals(later, selected.last()) }

        track.performTouchInput { click(Offset(83.7.dp.toPx(), center.y)) }
        // One dot away still falls within the marker's enlarged 10dp target.
        compose.onNodeWithText("Bookmark").performClick()
        compose.runOnIdle {
            assertEquals(bookmark, selected.last())
            assertEquals(emptyList<Int>(), pages)
        }
        // Three dots away, a regular page must still be reachable.
        track.performTouchInput { click(Offset(93.9.dp.toPx(), center.y)) }
        compose.runOnIdle { assertEquals(listOf(46), pages) }
    }
}
