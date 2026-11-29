package org.zotero.android.screens.reader

import androidx.compose.material3.Text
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
}
