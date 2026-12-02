package org.zotero.android.screens.reader

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.click
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.zotero.android.screens.reader.data.ReaderFileType

@RunWith(AndroidJUnit4::class)
class ReaderDocumentHistoryInstrumentedTest {
    @get:Rule val compose = createComposeRule()

    @Test
    fun epubHistoryIsReachableWithOrWithoutChromeAndClearsWhenUnavailable() {
        val state = mutableStateOf(ReaderViewState(
            fileType = ReaderFileType.EPUB,
            isReaderLoading = false,
            isTopBarVisible = false,
        ))
        val actions = mutableListOf<String>()
        compose.setContent {
            MaterialTheme {
                Box(Modifier.fillMaxSize()) {
                    ReaderDocumentHistoryControls(state.value,
                        onBack = { actions.add("back") },
                        onForward = { actions.add("forward") })
                }
            }
        }
        val back = compose.onNodeWithTag("reader-history-back", useUnmergedTree = true)
        val forward = compose.onNodeWithTag("reader-history-forward", useUnmergedTree = true)
        back.assertDoesNotExist()
        forward.assertDoesNotExist()
        // The real ViewModel receives these booleans from onChangeViewStats.
        // Inject the same state transition while retaining the real UI controls.
        compose.runOnIdle { state.value = state.value.copy(canNavigateBack = true) }
        back.assertExists()
        forward.assertDoesNotExist()
        val fullScreenBottom = back.fetchSemanticsNode().boundsInRoot.bottom
        back.performTouchInput { click() }
        compose.runOnIdle {
            assertEquals(listOf("back"), actions)
            state.value = state.value.copy(canNavigateBack = false, canNavigateForward = true)
        }
        back.assertDoesNotExist()
        forward.assertExists()
        forward.performTouchInput { click() }
        compose.runOnIdle {
            assertEquals(listOf("back", "forward"), actions)
            state.value = state.value.copy(canNavigateBack = true, canNavigateForward = false,
                isTopBarVisible = true)
        }
        back.assertExists()
        assertTrue(back.fetchSemanticsNode().boundsInRoot.bottom < fullScreenBottom)
        val dockBottom = back.fetchSemanticsNode().boundsInRoot.bottom
        compose.runOnIdle {
            state.value = state.value.copy(showCreationToolbar = true, pdfToolOptionsVisible = true)
        }
        back.assertExists()
        assertTrue(back.fetchSemanticsNode().boundsInRoot.bottom < dockBottom)
        compose.runOnIdle { state.value = state.value.copy(showSideBar = true) }
        back.assertDoesNotExist()
        compose.runOnIdle { state.value = state.value.copy(showSideBar = false, isReaderLoading = true) }
        back.assertDoesNotExist()
        compose.runOnIdle { state.value = state.value.copy(isReaderLoading = false, rendererFailed = true) }
        back.assertDoesNotExist()
        compose.runOnIdle {
            state.value = state.value.copy(rendererFailed = false, canNavigateBack = false)
        }
        back.assertDoesNotExist()
        forward.assertDoesNotExist()
    }
}
