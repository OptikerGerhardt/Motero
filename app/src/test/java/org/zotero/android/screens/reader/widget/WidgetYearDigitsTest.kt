package org.zotero.android.screens.reader.widget

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.zotero.android.screens.reader.data.widgetYearDigits

class WidgetYearDigitsTest {
    @Test fun placesYearDigitsInTwoRowsWithoutLosingLeadingZeroes() {
        assertEquals("20\n23", widgetYearDigits("2023"))
        assertEquals("09\n87", widgetYearDigits("987"))
        assertEquals("00\n07", widgetYearDigits("7"))
        assertNull(widgetYearDigits(""))
        assertNull(widgetYearDigits("10000"))
    }
}
