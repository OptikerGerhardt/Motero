package org.zotero.android.screens.reader

import androidx.compose.material3.Text
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.SideEffect
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.hasScrollToIndexAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.unit.dp
import org.zotero.android.database.objects.AnnotationType
import org.zotero.android.pdf.data.AnnotationEditability
import org.zotero.android.screens.reader.annotation.ReaderAnnotationPart
import org.zotero.android.screens.reader.data.ReaderAnnotation
import org.zotero.android.sync.Library
import org.zotero.android.sync.Tag
import org.zotero.android.uicomponents.Strings
import org.zotero.android.uicomponents.foundation.safeStringResource
import org.zotero.android.uicomponents.themem3.AppThemeM3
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
                    composable("reader") { Text("Reader fixture") }
                    dialog("editor") { entry ->
                        Box(Modifier.size(420.dp, 500.dp)) {
                            // Real editor content and delete control. The simulated
                            // completion callback substitutes for the Hilt/Realm effect.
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
                                onColoredTagClicked = {}, onTagsClicked = {},
                                commentFocusText = "", onCommentTextChange = {},
                                size = 1f, onSizeChanged = {}, fontSize = 12f,
                                onFontSizeDecrease = {}, onFontSizeIncrease = {},
                            )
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
            compose.onNode(hasScrollToIndexAction()).performScrollToNode(hasText(deleteLabel))
            compose.onNodeWithText(deleteLabel).performClick()
            compose.onNodeWithText(deleteLabel).assertDoesNotExist()
            compose.onNodeWithText("Reader fixture").assertExists()
            compose.runOnIdle {
                assertSame(reader, controller.currentBackStackEntry)
                assertEquals(List(attempt + 1) { fixture.key }, deleted)
            }
        }
    }
}
