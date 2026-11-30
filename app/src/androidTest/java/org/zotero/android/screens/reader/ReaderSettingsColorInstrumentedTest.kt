package org.zotero.android.screens.reader

import android.content.ContextWrapper
import android.content.SharedPreferences
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.viewModelScope
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.google.gson.Gson
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.cancel
import org.greenrobot.eventbus.EventBus
import org.greenrobot.eventbus.Subscribe
import org.greenrobot.eventbus.ThreadMode
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.zotero.android.architecture.Defaults
import org.zotero.android.architecture.coroutines.ApplicationScope
import org.zotero.android.architecture.navigation.NavigationParamsMarshaller
import org.zotero.android.files.DataMarshaller
import org.zotero.android.pdf.data.PdfReaderCurrentThemeEventStream
import org.zotero.android.pdf.data.PdfReaderThemeDecider
import org.zotero.android.screens.reader.data.ReaderFileType
import org.zotero.android.screens.reader.settings.ReaderSettingsViewModel
import org.zotero.android.screens.reader.settings.data.ReaderSettings
import org.zotero.android.screens.reader.settings.data.ReaderSettingsArgs
import org.zotero.android.screens.reader.settings.data.ReaderSettingsChangeResult
import java.util.UUID
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit

@RunWith(AndroidJUnit4::class)
class ReaderSettingsColorInstrumentedTest {
    class SettingsRecorder {
        val events = LinkedBlockingQueue<ReaderSettingsChangeResult>()

        @Subscribe(threadMode = ThreadMode.POSTING)
        fun onSettings(result: ReaderSettingsChangeResult) {
            events.add(result)
        }

        fun next(): ReaderSettingsChangeResult =
            requireNotNull(events.poll(5, TimeUnit.SECONDS)) { "No settings submission" }
    }

    @Test
    fun immediateAndDebouncedSubmissionsPreserveIndependentColorChoices() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val recorder = SettingsRecorder()
        val bus = EventBus.getDefault()
        var model: ReaderSettingsViewModel? = null
        val opened = ReaderSettings.default().copy(
            bookmarkColor = "#2ea8e5", neutralHighlightColor = "#ff6666",
        )
        // Use the real Defaults serializer and Android SharedPreferences,
        // but never read or write the app's account/global preference file.
        val context = instrumentation.targetContext
        val preferenceName = "reader-color-fixture-" + UUID.randomUUID()
        val isolatedContext = object : ContextWrapper(context) {
            override fun getSharedPreferences(name: String?, mode: Int): SharedPreferences =
                context.getSharedPreferences(preferenceName, mode)
        }
        fun freshDefaults() = Defaults(isolatedContext, DataMarshaller(Gson()))
        val defaults = freshDefaults()
        bus.register(recorder)
        try {
            defaults.setReaderSettings(opened)
            assertEquals(opened, freshDefaults().getReaderSettings())
            instrumentation.runOnMainSync {
                val theme = PdfReaderCurrentThemeEventStream(ApplicationScope(Dispatchers.Main))
                model = ReaderSettingsViewModel(
                    theme, PdfReaderThemeDecider(theme),
                    NavigationParamsMarshaller(Gson(), Dispatchers.IO), SavedStateHandle(),
                ).also {
                    it.init(ReaderSettingsArgs(defaults.getReaderSettings(), ReaderFileType.EPUB))
                    it.onLineHeightChanged(1.5f)
                    it.applyChangesImmediately()
                }
            }
            val immediate = recorder.next()
            // A newer bookmark choice has arrived since the dialog opened.
            // Use the same merge as the reader's consumer, without its
            // account/database/WebView dependencies.
            defaults.setReaderSettings(defaults.getReaderSettings().copy(bookmarkColor = "#000000"))
            val first = immediate.withCurrentAnnotationColors(defaults.getReaderSettings())
            defaults.setReaderSettings(first)
            val firstReloaded = freshDefaults().getReaderSettings()
            assertEquals(first, firstReloaded)
            assertEquals("#000000", firstReloaded.effectiveBookmarkColor())
            assertEquals("#ff6666", firstReloaded.neutralHighlightColor)
            assertEquals("#2ea8e5", immediate.readerSettings.bookmarkColor)
            assertEquals("#000000", first.effectiveBookmarkColor())
            assertEquals("#ff6666", first.neutralHighlightColor)
            assertEquals(1.5f, first.lineHeight, 0f)

            instrumentation.runOnMainSync {
                // The editor remains open with its original color snapshot.
                requireNotNull(model).onPageWidthChanged(12f)
            }
            val debounced = recorder.next()
            defaults.setReaderSettings(defaults.getReaderSettings().copy(neutralHighlightColor = "#5fb236"))
            val second = debounced.withCurrentAnnotationColors(defaults.getReaderSettings())
            defaults.setReaderSettings(second)
            val secondReloaded = freshDefaults().getReaderSettings()
            assertEquals(second, secondReloaded)
            assertEquals("#000000", secondReloaded.effectiveBookmarkColor())
            assertEquals("#5fb236", secondReloaded.neutralHighlightColor)
            assertEquals(12f, secondReloaded.effectiveMargins(), 0f)
            assertEquals("#ff6666", debounced.readerSettings.neutralHighlightColor)
            assertEquals("#000000", second.effectiveBookmarkColor())
            assertEquals("#5fb236", second.neutralHighlightColor)
            assertEquals(1.5f, second.lineHeight, 0f)
            assertEquals(12f, second.effectiveMargins(), 0f)
            assertEquals(8f, immediate.readerSettings.effectiveMargins(), 0f)
            // Reopening the editor must use the new snapshot, not its old
            // document's settings. A legacy null preference remains unset.
            defaults.setReaderSettings(secondReloaded.copy(bookmarkColor = null, neutralHighlightColor = null))
            val reopened = freshDefaults().getReaderSettings()
            instrumentation.runOnMainSync {
                requireNotNull(model).init(ReaderSettingsArgs(reopened, ReaderFileType.PDF))
                requireNotNull(model).applyChangesImmediately()
            }
            val third = recorder.next()
            assertNull(third.readerSettings.bookmarkColor)
            assertNull(third.readerSettings.neutralHighlightColor)
            defaults.setReaderSettings(third.withCurrentAnnotationColors(defaults.getReaderSettings()))
            val legacyReloaded = freshDefaults().getReaderSettings()
            assertNull(legacyReloaded.bookmarkColor)
            assertNull(legacyReloaded.neutralHighlightColor)
            assertEquals("#ffd400", legacyReloaded.effectiveBookmarkColor())
            assertEquals("#2ea8e5", opened.bookmarkColor)
            assertEquals("#ff6666", opened.neutralHighlightColor)
            assertNull(recorder.events.poll(650, TimeUnit.MILLISECONDS))
        } finally {
            instrumentation.runOnMainSync { model?.viewModelScope?.cancel() }
            bus.unregister(recorder)
            context.deleteSharedPreferences(preferenceName)
        }
    }
}
