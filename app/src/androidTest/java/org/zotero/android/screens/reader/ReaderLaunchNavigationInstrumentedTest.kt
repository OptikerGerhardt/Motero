package org.zotero.android.screens.reader

import androidx.compose.material3.Text
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.junit4.StateRestorationTester
import androidx.compose.ui.test.onNodeWithText
import androidx.navigation.NavBackStackEntry
import androidx.navigation.NavHostController
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.dialog
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotSame
import org.junit.Assert.assertSame
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.zotero.android.architecture.navigation.ZoteroNavigation

@RunWith(AndroidJUnit4::class)
class ReaderLaunchNavigationInstrumentedTest {
    @get:Rule val compose = createComposeRule()

    // The production reader route, but no ReaderScreen, Hilt, files or database.
    // Exercise the actual toReaderScreen/closeReader navigation functions.
    @Test
    fun recentLaunchKeepsOpenReaderButExplicitOtherDocumentReplacesIt() {
        lateinit var controller: NavHostController
        lateinit var navigation: ZoteroNavigation
        val route = "readerScreen/{$ARG_READER_SCREEN}?uri={$ARG_READER_SCREEN_ENCODED_FILE_PATH_ARG}"
        val firstPath = "fixture-first.pdf"
        val secondPath = "fixture-second.epub"
        compose.setContent {
            controller = rememberNavController()
            navigation = ZoteroNavigation(controller, null)
            NavHost(controller, startDestination = "library") {
                composable("library") { Text("Library fixture") }
                composable("collection") { Text("Collection fixture") }
                composable(
                    route = route,
                    arguments = listOf(
                        navArgument(ARG_READER_SCREEN) { type = NavType.StringType },
                        navArgument(ARG_READER_SCREEN_ENCODED_FILE_PATH_ARG) { type = NavType.StringType },
                    ),
                ) { entry ->
                    Text("Reader " + entry.arguments?.getString(ARG_READER_SCREEN))
                }
                dialog("settings") { Text("Settings fixture") }
            }
        }
        lateinit var collection: NavBackStackEntry
        lateinit var first: NavBackStackEntry
        lateinit var second: NavBackStackEntry
        lateinit var settings: NavBackStackEntry
        compose.runOnIdle {
            controller.navigate("collection")
            collection = requireNotNull(controller.currentBackStackEntry)
            navigation.toReaderScreen("documentA", firstPath)
            first = requireNotNull(controller.currentBackStackEntry)
            assertEquals(firstPath, first.arguments?.getString(ARG_READER_SCREEN_ENCODED_FILE_PATH_ARG))
        }
        compose.onNodeWithText("Reader documentA").assertExists()
        compose.runOnIdle {
            navigation.toReaderScreen("documentA", firstPath, replaceExisting = true)
            assertSame(first, controller.currentBackStackEntry)
            navigation.toReaderScreen("documentB", secondPath, replaceExisting = false)
            assertSame(first, controller.currentBackStackEntry)
            controller.navigate("settings")
            settings = requireNotNull(controller.currentBackStackEntry)
        }
        compose.onNodeWithText("Settings fixture").assertExists()
        compose.runOnIdle {
            navigation.toReaderScreen("documentB", secondPath)
            assertSame(settings, controller.currentBackStackEntry)
            assertSame(first, controller.getBackStackEntry(route))
            navigation.toReaderScreen("documentA", firstPath, replaceExisting = true)
            assertSame(settings, controller.currentBackStackEntry)
            // An explicit request for another document must remove the old
            // reader and its child dialog, without removing the collection.
            navigation.toReaderScreen("documentB", secondPath, replaceExisting = true)
            second = requireNotNull(controller.currentBackStackEntry)
            assertNotSame(first, second)
            assertEquals("documentB", second.arguments?.getString(ARG_READER_SCREEN))
            assertEquals(secondPath, second.arguments?.getString(ARG_READER_SCREEN_ENCODED_FILE_PATH_ARG))
        }
        compose.onNodeWithText("Reader documentB").assertExists()
        compose.onNodeWithText("Settings fixture").assertDoesNotExist()
        compose.runOnIdle {
            navigation.toReaderScreen("documentB", secondPath, replaceExisting = true)
            assertSame(second, controller.currentBackStackEntry)
            navigation.closeReader()
            assertSame(collection, controller.currentBackStackEntry)
        }
        compose.onNodeWithText("Collection fixture").assertExists()
        // A genuine later launch can create a fresh session; no global
        // reader-open flag may survive the explicit close.
        compose.runOnIdle {
            navigation.toReaderScreen("documentA", firstPath)
            assertNotSame(first, controller.currentBackStackEntry)
        }
        compose.onNodeWithText("Reader documentA").assertExists()
        compose.runOnIdle {
            navigation.closeReader()
            assertSame(collection, controller.currentBackStackEntry)
        }
    }

    @Test
    fun restoredReaderSessionIsReusedAndExplicitCloseRemainsClosedAfterRestoration() {
        val restoration = StateRestorationTester(compose)
        lateinit var controller: NavHostController
        lateinit var navigation: ZoteroNavigation
        val route = "readerScreen/{$ARG_READER_SCREEN}?uri={$ARG_READER_SCREEN_ENCODED_FILE_PATH_ARG}"
        restoration.setContent {
            controller = rememberNavController()
            navigation = ZoteroNavigation(controller, null)
            NavHost(controller, startDestination = "collection") {
                composable("collection") { Text("Restorable collection") }
                composable(
                    route = route,
                    arguments = listOf(
                        navArgument(ARG_READER_SCREEN) { type = NavType.StringType },
                        navArgument(ARG_READER_SCREEN_ENCODED_FILE_PATH_ARG) { type = NavType.StringType },
                    ),
                ) { entry ->
                    Text("Restored reader " + entry.arguments?.getString(ARG_READER_SCREEN))
                }
            }
        }
        compose.runOnIdle {
            navigation.toReaderScreen("documentA", "fixture-a.pdf")
            // An entry-owned saved-state sentinel stands in for reader UI state.
            // This does not test persisted document reading positions.
            controller.currentBackStackEntry!!.savedStateHandle["fixture-page"] = 17
        }
        compose.onNodeWithText("Restored reader documentA").assertExists()

        // Recreate the saved-state registry and composition, rather than just
        // calling the same navigation function twice on the original graph.
        restoration.emulateSavedInstanceStateRestore()
        compose.onNodeWithText("Restored reader documentA").assertExists()
        compose.runOnIdle {
            val restored = requireNotNull(controller.currentBackStackEntry)
            assertEquals("documentA", restored.arguments?.getString(ARG_READER_SCREEN))
            assertEquals("fixture-a.pdf", restored.arguments?.getString(ARG_READER_SCREEN_ENCODED_FILE_PATH_ARG))
            assertEquals(17, restored.savedStateHandle.get<Int>("fixture-page"))
            navigation.toReaderScreen("documentB", "fixture-b.epub")
            assertSame(restored, controller.currentBackStackEntry)
            navigation.toReaderScreen("documentA", "fixture-a.pdf", replaceExisting = true)
            assertSame(restored, controller.currentBackStackEntry)
            navigation.closeReader()
            assertEquals("collection", controller.currentDestination?.route)
        }
        compose.onNodeWithText("Restorable collection").assertExists()

        restoration.emulateSavedInstanceStateRestore()
        compose.onNodeWithText("Restorable collection").assertExists()
        compose.runOnIdle {
            assertEquals("collection", controller.currentDestination?.route)
            assertEquals(false, runCatching { controller.getBackStackEntry(route) }.isSuccess)
            navigation.toReaderScreen("documentB", "fixture-b.epub")
            val fresh = requireNotNull(controller.currentBackStackEntry)
            assertEquals("documentB", fresh.arguments?.getString(ARG_READER_SCREEN))
            assertEquals("fixture-b.epub", fresh.arguments?.getString(ARG_READER_SCREEN_ENCODED_FILE_PATH_ARG))
            assertEquals(false, fresh.savedStateHandle.contains("fixture-page"))
        }
        compose.onNodeWithText("Restored reader documentB").assertExists()
        compose.runOnIdle {
            navigation.closeReader()
            assertEquals("collection", controller.currentDestination?.route)
        }
    }
}
