package org.zotero.android.screens.reader.widget

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.zotero.android.screens.reader.data.ReaderLaunchTarget

@RunWith(AndroidJUnit4::class)
class DocumentWidgetInstrumentedTest {
    @Test
    fun widgetConfigurationsRemainIndependentAcrossEditRestoreAndDelete() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        // Synthetic widget IDs, not allocated through a live launcher.
        val firstId = 1_900_000_001
        val secondId = 1_900_000_002
        val restoredFirst = 1_900_000_003
        val restoredSecond = 1_900_000_004
        val ids = listOf(firstId, secondId, restoredFirst, restoredSecond)
        fun clear() = ids.forEach { DocumentWidget.delete(context, it) }
        clear()
        try {
            // Same attachment key in different libraries must not alias.
            val first = DocumentWidget(ReaderLaunchTarget(123L, null, "ABCD1234"),
                WidgetSymbol.YEAR, WidgetLabel.AUTHOR, "First author", "2023")
            val second = DocumentWidget(ReaderLaunchTarget(123L, 45, "ABCD1234"),
                WidgetSymbol.STAR, WidgetLabel.TITLE, "Second title", "1998")
            assertTrue(first.save(context, firstId))
            assertTrue(second.save(context, secondId))
            assertEquals(first, DocumentWidget.read(context, firstId))
            assertEquals(second, DocumentWidget.read(context, secondId))

            val edited = first.copy(target = ReaderLaunchTarget(123L, null, "WXYZ9876"),
                symbol = WidgetSymbol.TRIANGLE, labelStyle = WidgetLabel.AUTHOR_YEAR,
                label = "Edited 2001", year = "2001")
            assertTrue(edited.save(context, firstId))
            assertEquals(edited, DocumentWidget.read(context, firstId))
            assertEquals(second, DocumentWidget.read(context, secondId))

            val provider = DocumentWidgetProvider()
            provider.onRestored(context, intArrayOf(firstId, secondId),
                intArrayOf(restoredSecond, restoredFirst))
            assertNull(DocumentWidget.read(context, firstId))
            assertNull(DocumentWidget.read(context, secondId))
            assertEquals(edited, DocumentWidget.read(context, restoredSecond))
            assertEquals(second, DocumentWidget.read(context, restoredFirst))

            // Verify each persisted target creates its own explicit launch intent.
            for ((id, expected) in listOf(restoredSecond to edited, restoredFirst to second)) {
                val actual = requireNotNull(DocumentWidget.read(context, id))
                val intent = actual.target.launchIntent(context)
                assertEquals(ReaderLaunchTarget.ACTION, intent.action)
                assertEquals(expected.target, ReaderLaunchTarget.parse(
                    intent.getStringExtra(ReaderLaunchTarget.EXTRA)))
                assertNull(intent.data)
            }

            provider.onDeleted(context, intArrayOf(restoredSecond))
            assertNull(DocumentWidget.read(context, restoredSecond))
            assertEquals(second, DocumentWidget.read(context, restoredFirst))
        } finally {
            clear()
        }
    }
}
