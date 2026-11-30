package org.zotero.android.screens.reader

import androidx.compose.material3.Text
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.width
import androidx.activity.compose.BackHandler
import androidx.activity.compose.LocalOnBackPressedDispatcherOwner
import androidx.compose.material3.Button
import androidx.compose.runtime.remember
import androidx.compose.runtime.SideEffect
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.hasScrollToIndexAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.unit.dp
import org.zotero.android.architecture.navigation.ZoteroNavigation
import org.zotero.android.architecture.navigation.dialogFixedDimens
import org.zotero.android.uicomponents.navigation.ZoteroNavHost
import org.zotero.android.database.objects.AnnotationType
import org.zotero.android.pdf.data.AnnotationEditability
import org.zotero.android.screens.reader.annotation.ReaderAnnotationPart
import org.zotero.android.screens.reader.data.ReaderAnnotation
import org.zotero.android.sync.Library
import org.zotero.android.sync.Tag
import org.zotero.android.uicomponents.Strings
import org.zotero.android.uicomponents.foundation.safeStringResource
import org.zotero.android.uicomponents.themem3.AppThemeM3
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import kotlinx.coroutines.Dispatchers
import org.greenrobot.eventbus.EventBus
import org.greenrobot.eventbus.Subscribe
import org.greenrobot.eventbus.ThreadMode
import org.zotero.android.architecture.coroutines.ApplicationScope
import org.zotero.android.pdf.data.PdfReaderCurrentThemeEventStream
import org.zotero.android.pdf.data.PdfReaderThemeDecider
import org.zotero.android.screens.reader.annotationmore.ReaderAnnotationMoreScreen
import org.zotero.android.screens.reader.annotationmore.ReaderAnnotationMoreViewModel
import org.zotero.android.screens.reader.annotationmore.data.ReaderAnnotationMoreArgs
import org.zotero.android.screens.reader.annotationmore.data.ReaderAnnotationMoreDeleteResult
import org.zotero.android.sync.LibraryIdentifier
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import org.zotero.android.screens.reader.data.NewReaderAnnotation
import org.zotero.android.sync.AnnotationConverterV2
import java.util.Date
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.navigation.NavBackStackEntry
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.dialog
import androidx.navigation.compose.rememberNavController
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class ReaderEditorDialogInstrumentedTest {
    @get:Rule val compose = createComposeRule()

    @Test
    fun editorCompletionClosesOnlyItsOwnDialogInstance() {
        lateinit var controller: NavHostController
        compose.setContent {
            controller = rememberNavController()
            NavHost(controller, startDestination = "reader") {
                composable("reader") { Text("Reader fixture") }
                dialog("editor") { Text("Editor fixture") }
                dialog("more") { Text("More fixture") }
            }
        }
        lateinit var reader: NavBackStackEntry
        lateinit var first: NavBackStackEntry
        lateinit var second: NavBackStackEntry
        lateinit var more: NavBackStackEntry

        compose.runOnIdle {
            reader = requireNotNull(controller.currentBackStackEntry)
            controller.navigate("editor")
            first = requireNotNull(controller.currentBackStackEntry)
        }
        compose.onNodeWithText("Editor fixture").assertExists()
        compose.runOnIdle {
            closeReaderEditorDialog(controller, first)
            assertSame(reader, controller.currentBackStackEntry)
            closeReaderEditorDialog(controller, first)
            assertSame(reader, controller.currentBackStackEntry)
            controller.navigate("editor")
            second = requireNotNull(controller.currentBackStackEntry)
            closeReaderEditorDialog(controller, first)
            assertSame(second, controller.currentBackStackEntry)
        }
        compose.onNodeWithText("Editor fixture").assertExists()
        compose.runOnIdle {
            controller.navigate("more")
            more = requireNotNull(controller.currentBackStackEntry)
            closeReaderEditorDialog(controller, second)
            assertSame(more, controller.currentBackStackEntry)
        }
        compose.onNodeWithText("More fixture").assertExists()
        compose.runOnIdle {
            closeReaderEditorDialog(controller, more)
            assertSame(second, controller.currentBackStackEntry)
            closeReaderEditorDialog(controller, second)
            assertSame(reader, controller.currentBackStackEntry)
            assertEquals("reader", controller.currentDestination?.route)
        }
        compose.onNodeWithText("Reader fixture").assertExists()
    }

    @Test
    fun actualDeleteControlClosesEditorWithoutLeavingReaderAndCanBeReopened() {
        lateinit var controller: NavHostController
        lateinit var deleteLabel: String
        lateinit var childController: NavHostController
        var readerBackCount = 0
        val deleted = mutableListOf<String>()
        val fixture = object : ReaderAnnotation {
            override val key = "TEST0001"
            override val type = AnnotationType.note
            override val pageLabel = "1"
            override val lineWidth: Float? = null
            override val comment = ""
            override val color = "#ffd400"
            override val text: String? = null
            override val fontSize: Float? = null
            override val sortIndex = "00000|000000|00000"
            override val dateAdded = Date(0)
            override val dateModified = Date(0)
            override val tags: List<Tag> = emptyList()
            override fun author(displayName: String, username: String) = "Test"
            override fun isAuthor(currentUserId: Long) = true
            override fun editability(currentUserId: Long, library: Library) = AnnotationEditability.editable
        }
        compose.setContent {
            AppThemeM3 {
                val label = safeStringResource(Strings.pdf_annotation_popover_delete)
                SideEffect { deleteLabel = label }
                controller = rememberNavController()
                NavHost(controller, startDestination = "reader") {
                    composable("reader") {
                        BackHandler { readerBackCount++ }
                        Text("Reader fixture")
                    }
                    dialogFixedDimens(
                        modifier = Modifier.height(500.dp).width(420.dp),
                        route = "editor",
                    ) {
                        val entry = remember { controller.getBackStackEntry("editor") }
                        val nested = rememberNavController()
                        SideEffect { childController = nested }
                        val dispatcher = LocalOnBackPressedDispatcherOwner.current?.onBackPressedDispatcher
                        val navigation = remember(nested, dispatcher) { ZoteroNavigation(nested, dispatcher) }
                        // Same dialog wrapper and nested navigation host as the
                        // tablet editor. Synthetic data/effect, real editor UI.
                        ZoteroNavHost(navController = nested, startDestination = "annotation") {
                            composable("annotation") {
                                ReaderAnnotationPart(
                                    stateAnnotation = fixture,
                                    onDone = { closeReaderEditorDialog(controller, entry) },
                                    onDeleteAnnotation = {
                                        deleted.add(fixture.key)
                                        closeReaderEditorDialog(controller, entry)
                                    },
                                    onColorSelected = {}, colors = listOf(fixture.color),
                                    selectedColor = fixture.color, tags = emptyList(),
                                coloredTags = emptyList(), canEdit = true,
                                    onColoredTagClicked = {}, onTagsClicked = { nested.navigate("tags") },
                                    commentFocusText = "", onCommentTextChange = {},
                                    size = 1f, onSizeChanged = {}, fontSize = 12f,
                                    onFontSizeDecrease = {}, onFontSizeIncrease = {},
                                )
                            }
                            composable("tags") {
                                Button(onClick = navigation::onBack) { Text("Return from tag fixture") }
                            }
                        }
                    }
                }
            }
        }
        lateinit var reader: NavBackStackEntry
        repeat(2) { attempt ->
            compose.runOnIdle {
                if (attempt == 0) reader = requireNotNull(controller.currentBackStackEntry)
                assertSame(reader, controller.currentBackStackEntry)
                controller.navigate("editor")
            }
            compose.onNode(hasScrollToIndexAction()).assertExists()
            lateinit var editor: NavBackStackEntry
            compose.runOnIdle {
                editor = requireNotNull(controller.currentBackStackEntry)
                assertEquals("annotation", childController.currentDestination?.route)
                childController.navigate("tags")
            }
            compose.onNodeWithText("Return from tag fixture").performClick()
            compose.onNode(hasScrollToIndexAction()).assertExists()
            compose.runOnIdle {
                assertSame(editor, controller.currentBackStackEntry)
                assertEquals("annotation", childController.currentDestination?.route)
                assertEquals(0, readerBackCount)
                assertEquals(attempt, deleted.size)
            }
            compose.onNode(hasScrollToIndexAction()).performScrollToNode(hasText(deleteLabel))
            compose.onNodeWithText(deleteLabel).performClick()
            compose.onNodeWithText(deleteLabel).assertDoesNotExist()
            compose.onNodeWithText("Reader fixture").assertExists()
            compose.runOnIdle {
                assertSame(reader, controller.currentBackStackEntry)
                assertEquals(List(attempt + 1) { fixture.key }, deleted)
                assertEquals(0, readerBackCount)
            }
        }
    }

    // Real More editor ViewModel + screen. No reader/database subscriber is
    // installed: capture the actual deletion request and Back effect only.
    class MoreDeleteRecorder {
        val keys = mutableListOf<String>()

        @Subscribe(threadMode = ThreadMode.MAIN)
        fun onDelete(result: ReaderAnnotationMoreDeleteResult) {
            keys.add(result.key)
        }
    }

    @Test
    fun moreEditorDeleteEmitsCorrectKeyAndClosesOwningDialog() {
        lateinit var controller: NavHostController
        lateinit var deleteLabel: String
        lateinit var model: ReaderAnnotationMoreViewModel
        lateinit var fixture: ReaderAnnotation
        var readerBackCount = 0
        val recorder = MoreDeleteRecorder()
        val bus = EventBus.getDefault()
        val library = Library(LibraryIdentifier.group(1), "Fixture", true, true)
        compose.setContent {
            AppThemeM3 {
                val label = safeStringResource(Strings.pdf_annotation_popover_delete)
                SideEffect { deleteLabel = label }
                controller = rememberNavController()
                NavHost(controller, startDestination = "reader") {
                    composable("reader") {
                        BackHandler { readerBackCount++ }
                        Text("Reader fixture")
                    }
                    dialogFixedDimens(
                        modifier = Modifier.height(500.dp).width(420.dp),
                        route = "more",
                    ) {
                        val entry = remember { controller.getBackStackEntry("more") }
                        val args = remember(entry) {
                            ReaderAnnotationMoreArgs(fixture, library)
                        }
                        val nested = rememberNavController()
                        // Tie the real ViewModel to the outer entry so its EventBus
                        // subscription and observation are cleared on dismissal.
                        val editorModel = remember(entry) {
                            val factory = object : ViewModelProvider.Factory {
                                @Suppress("UNCHECKED_CAST")
                                override fun <T : ViewModel> create(modelClass: Class<T>): T {
                                    val stream = PdfReaderCurrentThemeEventStream(ApplicationScope(Dispatchers.Main))
                                    return ReaderAnnotationMoreViewModel(stream, PdfReaderThemeDecider(stream)) as T
                                }
                            }
                            ViewModelProvider(entry, factory)[ReaderAnnotationMoreViewModel::class.java]
                        }
                        SideEffect { model = editorModel }
                        ZoteroNavHost(navController = nested, startDestination = "more-content") {
                            composable("more-content") {
                                ReaderAnnotationMoreScreen(
                                    args = args,
                                    viewModel = editorModel,
                                    navigateToPageEdit = { error("Unexpected page edit") },
                                    onBack = { closeReaderEditorDialog(controller, entry) },
                                )
                            }
                        }
                    }
                }
            }
        }
        compose.runOnIdle { bus.register(recorder) }
        try {
            lateinit var reader: NavBackStackEntry
            // A real PDF converter leaves dimensions unset when they are
            // irrelevant to the annotation type (notably highlights).
            fun pdf(key: String, type: String, position: String): ReaderAnnotation =
                requireNotNull(AnnotationConverterV2.annotation(JsonParser.parseString("""
                    {
                        "id":"$key","type":"$type","pageLabel":"1",
                        "text":"Synthetic quotation","comment":"","color":"#ffd400",
                        "sortIndex":"00000|000000|00100",
                        "dateCreated":"2026-10-31T10:30:00.000Z",
                        "dateModified":"2026-10-31T11:30:00.000Z",
                        "position":$position
                    }
                """.trimIndent()).asJsonObject, "Test", true))
            val highlight = pdf("TEST0001", "highlight", """{"pageIndex":0,"rects":[[10,20,30,40]]}""")
            assertEquals(null, highlight.lineWidth)
            assertEquals(null, highlight.fontSize)
            val epub = NewReaderAnnotation(
                "TEST0002", AnnotationType.note, "1",
                JsonObject().apply { addProperty("value", "epubcfi(/6/2!/4/2/1:0)") },
                "Test", true, "#ffd400", "", null,
                "00000|000000|00100", Date(0), Date(0), emptyList(),
            )
            val ink = pdf("TEST0003", "ink", """{"pageIndex":0,"width":2.5,"paths":[[10,20,30,40]]}""")
            val annotations = listOf(highlight, epub, ink)
            val expected = annotations.map { it.key }
            annotations.forEachIndexed { index, annotation ->
                val key = annotation.key
                compose.runOnIdle {
                    if (index == 0) reader = requireNotNull(controller.currentBackStackEntry)
                    assertSame(reader, controller.currentBackStackEntry)
                    fixture = annotation
                    controller.navigate("more")
                }
                compose.onNode(hasScrollToIndexAction()).assertExists()
                compose.runOnIdle {
                    assertEquals(key, model.viewState.key)
                    assertEquals(annotation.type, model.viewState.type)
                    assertEquals(annotation.lineWidth ?: 1f, model.viewState.lineWidth, 0f)
                    assertEquals(annotation.fontSize ?: 12f, model.viewState.fontSize, 0f)
                    assertEquals(expected.take(index), recorder.keys)
                }
                compose.onNode(hasScrollToIndexAction()).performScrollToNode(hasText(deleteLabel))
                compose.onNodeWithText(deleteLabel).performClick()
                compose.onNodeWithText(deleteLabel).assertDoesNotExist()
                compose.onNodeWithText("Reader fixture").assertExists()
                compose.runOnIdle {
                    assertSame(reader, controller.currentBackStackEntry)
                    assertEquals(expected.take(index + 1), recorder.keys)
                    assertEquals(0, readerBackCount)
                }
            }
        } finally {
            compose.runOnIdle { bus.unregister(recorder) }
        }
    }
}
