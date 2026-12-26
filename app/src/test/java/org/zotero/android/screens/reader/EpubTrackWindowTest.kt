package org.zotero.android.screens.reader

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.zotero.android.screens.reader.data.EpubProgressMarker
import androidx.compose.ui.unit.dp
import org.zotero.android.screens.reader.toolbar.epubTrackWindow
import org.zotero.android.screens.reader.toolbar.pdfTrackWindow
import org.zotero.android.screens.reader.toolbar.pdfTrackWidth

class EpubTrackWindowTest {
    @Test
    fun shortPdfUsesOneDotPerPageAndShrinksWithoutArrows() {
        assertEquals(48.dp, pdfTrackWidth(1, 320.dp))
        assertEquals(69.dp, pdfTrackWidth(10, 320.dp))
        assertEquals(320.dp, pdfTrackWidth(500, 320.dp))
        assertTrue(pdfTrackWindow(0, 0, 48.dp, emptyList()).pageRange!!.isEmpty())
        val single = pdfTrackWindow(1, 0, 48.dp, emptyList())
        assertEquals(0..0, single.pageRange)
        assertEquals(.5f, single.projectPage(0), .00001f)
        assertEquals(0, single.pageAt(.9f))

        val complete = pdfTrackWindow(10, 4, 69.dp, emptyList())
        assertEquals(0..9, complete.pageRange)
        assertTrue(complete.previous.isEmpty())
        assertTrue(complete.next.isEmpty())
        for (page in 0..9) assertEquals(page, complete.pageAt(complete.projectPage(page)))
    }

    @Test
    fun longPdfReservesArrowSpaceAndFollowsTheReadingPage() {
        val window = pdfTrackWindow(101, 50, 300.dp, emptyList())
        assertEquals(37..77, window.pageRange)
        assertEquals(36, window.previous.single().pageIndex)
        assertEquals(78, window.next.single().pageIndex)
        assertEquals(.325f, window.projectPage(50), .00001f)
        assertEquals(37, window.pageAt(-.5f))
        assertEquals(77, window.pageAt(1.5f))

        val narrow = pdfTrackWindow(101, 50, 120.dp, emptyList())
        assertEquals(48..56, narrow.pageRange)
        val start = pdfTrackWindow(101, 0, 300.dp, emptyList())
        assertEquals(0..48, start.pageRange)
        assertTrue(start.previous.isEmpty())
        assertEquals(49, start.next.single().pageIndex)
        val end = pdfTrackWindow(101, 100, 300.dp, emptyList())
        assertEquals(52..100, end.pageRange)
        assertTrue(end.next.isEmpty())
        assertEquals(51, end.previous.single().pageIndex)
    }

    @Test
    fun pdfTapFavorsNearbyMarkersWhileScrubbingKeepsExactPages() {
        val earlier = heading("earlier", .1f).copy(pageIndex = 10)
        val chapter = heading("chapter", .5f).copy(pageIndex = 50)
        val bookmark = EpubProgressMarker("bookmark", "flag", "Flag", .5f, "#ffd400", pageIndex = 50)
        val later = heading("later", .9f).copy(pageIndex = 90)
        val window = pdfTrackWindow(101, 50, 300.dp, listOf(earlier, chapter, bookmark, later))

        assertEquals(listOf(chapter, bookmark), window.markersAtPage(window.pageAt(window.projectPage(50))))
        assertTrue(window.markersAtPage(window.pageAt(window.projectPage(51))).isEmpty())
        assertEquals(listOf(earlier), window.previous.drop(1))
        assertEquals(listOf(later), window.next.drop(1))
        assertEquals(listOf(chapter, bookmark), window.markers)
        assertEquals(listOf(chapter, bookmark), window.pdfHits(window.projectPage(51), 200f, 10f))
        assertTrue(window.pdfHits(window.projectPage(53), 200f, 10f).isEmpty())
        val left = bookmark.copy(pageIndex = 5, fraction = .05f)
        val right = bookmark.copy(pageIndex = 95, fraction = .95f)
        val edges = pdfTrackWindow(101, 50, 300.dp, listOf(left, earlier, chapter, later, right))
        assertEquals(listOf(left, earlier), edges.previous.drop(1))
        assertEquals(listOf(later, right), edges.next.drop(1))
    }

    private fun heading(id: String, at: Float, root: String = id, depth: Int = 0, parent: String? = null) =
        EpubProgressMarker("chapter", "chapter.xhtml#$id", "Heading", at, null, id, parent, root, depth)

    @Test fun shortBooksUseTheFullTrack() {
        val markers = listOf(heading("one", 0f), heading("two", .5f))
        val track = epubTrackWindow(markers, .4f)
        assertEquals(markers, track.markers)
        assertEquals(.4f, track.unproject(.4f), .0001f)
        assertTrue(track.previous.isEmpty())
        assertTrue(track.next.isEmpty())
    }

    @Test fun flatOutlineKeepsDistinctMarkersSharingAPosition() {
        val chapters = List(20) { heading("$it", it / 20f) }
        val repeated = heading("repeat", .5f)
        val bookmark = EpubProgressMarker("bookmark", "cfi", "Bookmark", .5f, "#ffd400")
        val track = epubTrackWindow(chapters + repeated + bookmark, .5f)
        assertEquals(chapters.subList(7, 14) + repeated + bookmark, track.markers)
        assertEquals(chapters.subList(0, 7), track.previous)
        assertEquals(chapters.subList(14, 20), track.next)
        assertEquals(.5f, track.unproject(track.project(.5f)), .0001f)
    }

    @Test fun edgeMenusKeepLocalDetailAndCoarsenOutsideBranches() {
        val chapters = listOf(
            heading("1", 0f), heading("1.1", .05f, "1", 1, "1"),
            heading("2", .1f), heading("2.1", .2f, "2", 1, "2"),
            heading("2.2", .3f, "2", 1, "2"), heading("2.2.1", .35f, "2", 2, "2.2"),
            heading("2.3", .4f, "2", 1, "2"), heading("2.3.1", .45f, "2", 2, "2.3"),
            heading("3", .6f), heading("3.1", .65f, "3", 1, "3"), heading("4", .9f),
        )
        val track = epubTrackWindow(chapters, .35f, markerBudget = 4)
        assertEquals(listOf("2.2", "2.2.1"), track.markers.map { it.id })
        assertEquals(listOf("1", "2", "2.1"), track.previous.map { it.id })
        assertEquals(listOf("2.3", "2.3.1", "3", "4"), track.next.map { it.id })
        assertEquals(listOf("3", "3.1"), epubTrackWindow(chapters, .6f, 4).markers.map { it.id })
    }
    @Test fun aDirectTapPrefersThePaintedMarkerOverANearbyHitArea() {
        val first = heading("first", .5f)
        val nearby = heading("nearby", .57f)
        val duplicate = first.copy(id = "other", locator = "chapter.xhtml#other")
        val track = epubTrackWindow(listOf(first, nearby), .5f)
        assertEquals(listOf(first), track.hits(50f, 100f, 24f) { 3.5f })
        assertEquals(listOf(nearby), track.hits(57f, 100f, 24f) { 3.5f })
        assertEquals(listOf(first, duplicate), track.copy(markers = track.markers + duplicate)
            .hits(50f, 100f, 24f) { 3.5f })
    }

    @Test fun exactMarkerIdentitySurvivesWindowShiftAndDocumentEnd() {
        val chapters = List(9) { heading("chapter-$it", it / 8f) }
        val first = EpubProgressMarker("bookmark", "epubcfi(/6/2!/4/2:4)", "Same title", .625f, "#ffd400", "FLAG0001")
        val second = first.copy(id = "FLAG0002", locator = "epubcfi(/6/2!/4/2:8)")
        val nearby = first.copy(id = "FLAG0003", locator = "epubcfi(/6/2!/4/2:12)", fraction = .64f)
        val end = first.copy(id = "FLAG0004", locator = "epubcfi(/6/18!/4/2:4)", fraction = 1f)
        val markers = chapters + listOf(first, second, nearby, end)
        val width = 240f

        val before = epubTrackWindow(markers, .5f, markerBudget = 3)
        assertEquals(.375f, before.start, .0001f)
        assertEquals(.75f, before.end, .0001f)
        assertEquals(listOf("chapter-6", "chapter-7", "chapter-8"), before.next.map { it.id })
        // Identical titles and positions must retain distinct typed identities;
        // a nearby flag within the expanded hit radius must not steal the tap.
        assertEquals(listOf(chapters[5], first, second),
            before.hits(width * before.project(first.fraction), width, 24f) { 3.5f })
        assertEquals(listOf(nearby),
            before.hits(width * before.project(nearby.fraction), width, 24f) { 3.5f })
        assertEquals(.625f, before.unproject(before.project(first.fraction)), .0001f)

        val shifted = epubTrackWindow(markers, .75f, markerBudget = 3)
        assertEquals(.625f, shifted.start, .0001f)
        assertEquals(1f, shifted.end, .0001f)
        assertEquals(listOf(chapters[5], first, second), shifted.hits(0f, width, 24f) { 3.5f })
        // Out-of-window chapters/flags may be clamped by project(), but must
        // never participate in a hit on the visible edge.
        assertTrue(shifted.markers.none { it.fraction < shifted.start || it.fraction >= shifted.end })
        assertEquals(listOf(chapters[5], first, second),
            shifted.hits(width * shifted.project(first.fraction), width, 24f) { 3.5f })

        val final = epubTrackWindow(markers, 1f, markerBudget = 3)
        assertTrue(final.next.isEmpty())
        assertEquals(1f, final.unproject(1f), .0001f)
        assertEquals(listOf(chapters.last(), end), final.hits(width, width, 24f) { 3.5f })
    }
}
