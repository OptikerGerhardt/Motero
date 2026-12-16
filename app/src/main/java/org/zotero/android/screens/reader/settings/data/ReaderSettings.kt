package org.zotero.android.screens.reader.settings.data

enum class PageAppearanceMode {
    LIGHT, DARK, AUTOMATIC
}

enum class PageScrollMode(val jsValue: Int) {
    VERTICAL(0),
    HORIZONTAL(1),
    // Retained for settings saved by earlier versions.
    WRAPPED(0),
}

enum class PageSpreadsMode {
    NONE,
    ODD,
    EVEN,
}

enum class PageLayoutFlowMode {
    PAGINATED,
    SCROLLED,
}

// Space kept around fitted PDF content, as a fraction of the smaller viewport side
enum class PageContentMargin(val fraction: Double) {
    NONE(0.0),
    SMALL(0.01),
    MEDIUM(0.04),
    LARGE(0.08),
}


data class ReaderSettings(
    var appearanceMode: PageAppearanceMode,
    var scrollMode: PageScrollMode,
    var spreadsMode: PageSpreadsMode,
    var pageLayoutFlowMode: PageLayoutFlowMode,
    var lineHeight: Float,
    var wordSpacing: Float,
    var letterSpacing: Float,
    var pageWidth: Int,
    var fitToContent: Boolean = false,
    var contentMargin: PageContentMargin = PageContentMargin.SMALL,
    var fitToWidth: Boolean = false,
    var fitToHeight: Boolean = false,
    var fittingRevision: Long = 0,
    // Primitive defaults also migrate settings written before these fields existed.
    var fitTextReference: Boolean = false,
    // Missing in older saved settings: false keeps the new direct gesture enabled.
    var nativeTextSelection: Boolean = false,
    var fitWidthCrop: Boolean = false,
    var includeMarginalia: Boolean = false,
    var textScale: Float = 1f,
    var epubProgressMode: String? = null,
    // Null preserves the fitting behavior of Builds 309–312 until an explicit choice.
    var fitReferenceOverride: String? = null,
    // Null migrates older installations to their existing continuous scrolling.
    var pageNavigation: String? = null,
    var epubMargins: Float? = null,
    var epubVerticalMargins: Float? = null,
    var epubTopMargin: Float? = null,
    var epubBottomMargin: Float? = null,
    var epubFontFamily: String? = null,
    var epubTextAlignment: String? = null,
    var epubFontBoldness: Float? = null,
    var pageBackground: String? = null,
    var appearanceChoice: String? = null,
    var lastLightAppearance: String? = null,
    var lastDarkAppearance: String? = null,
    // Explicit choices from earlier builds are retained.
    var bookmarkColor: String? = null,
    var neutralHighlightColor: String? = null,
    var reflowVertical: Boolean = false,
) {
    // Older versions saved the paper and interface separately. Migrate an
    // explicit paper first; subsequent choices have one source of truth.
    fun effectiveAppearance(): String = appearanceChoice?.takeIf { it in APPEARANCES }
        ?: pageBackground?.takeIf { it in setOf("snow", "sepia", "dark", "black") }
        ?: when(appearanceMode) { PageAppearanceMode.LIGHT -> "light"; PageAppearanceMode.DARK -> "dark"; else -> "automatic" }
    fun effectivePageBackground(dark: Boolean = false): String {
        val choice = effectiveAppearance()
        val paper = if (choice != "automatic") choice else if (dark) {
            lastDarkAppearance?.takeIf { it in setOf("dark", "black") } ?: "dark"
        } else lastLightAppearance?.takeIf { it in setOf("light", "snow", "sepia") } ?: "light"
        return if (paper == "light") "default" else paper
    }
    fun effectiveAppearanceMode(): PageAppearanceMode = when (effectiveAppearance()) {
        "light", "snow", "sepia" -> PageAppearanceMode.LIGHT
        "dark", "black" -> PageAppearanceMode.DARK
        else -> PageAppearanceMode.AUTOMATIC
    }
    fun selectAppearance(choice: String) {
        if (choice !in APPEARANCES) return
        // Remember the migrated choice even when the first action is Automatic.
        val old = effectiveAppearance()
        if (old in setOf("light", "snow", "sepia")) lastLightAppearance = old
        if (old in setOf("dark", "black")) lastDarkAppearance = old
        appearanceChoice = choice
        if (choice in setOf("light", "snow", "sepia")) lastLightAppearance = choice
        if (choice in setOf("dark", "black")) lastDarkAppearance = choice
        appearanceMode = effectiveAppearanceMode()
        pageBackground = if (choice in setOf("light", "automatic")) null else choice
    }
    fun effectiveTopMargin(): Float = effectiveVerticalMargin(epubTopMargin)
    fun effectiveBottomMargin(): Float = effectiveVerticalMargin(epubBottomMargin)

    private fun effectiveVerticalMargin(value: Float?): Float =
        (value?.takeIf { it.isFinite() } ?: epubVerticalMargins?.takeIf { it.isFinite() } ?: 3f)
            .coerceIn(-20f, 15f)
    fun effectiveMargins(): Float = epubMargins?.takeIf { it.isFinite() }?.coerceIn(0f, 20f)
        ?: when (pageWidth) { -1 -> 12f; 1 -> 2f; else -> 8f }
    fun effectiveTextAlignment(): String = epubTextAlignment?.takeIf { it in setOf("original", "start", "justify", "center", "end") } ?: "original"
    fun effectiveFontBoldness(): Float = epubFontBoldness?.takeIf { it.isFinite() }?.coerceIn(0f, 1f) ?: 0f
    fun effectiveFontFamily(): String = epubFontFamily?.takeIf { it in setOf("original", "serif", "sans-serif") } ?: "serif"
    fun effectivePageNavigation(): String = if (pageNavigation == "jumped") "jumped" else "continuous"
    fun effectiveTextScale(): Float = textScale.takeIf { it.isFinite() && it in 0.6f..1.8f } ?: 1f
    fun effectiveBookmarkColor(): String = bookmarkColor?.takeIf {
        it.matches(Regex("^#[0-9a-fA-F]{6}$"))
    } ?: org.zotero.android.database.objects.AnnotationsConfig.defaultActiveColor
    fun effectiveProgressMode(): String = epubProgressMode?.takeIf { it in listOf("both", "hidden", "position", "percent") } ?: "both"
    fun fitReference(): String = when {
        pageFitMode() == "none" -> "page"
        fitReferenceOverride in setOf("page", "content", "cropped-content") -> fitReferenceOverride!!
        fitToWidth -> "cropped-content"
        else -> "content"
    }

    fun pageFitMode(): String = when {
        fitToContent -> "content"
        fitToWidth -> "width"
        fitToHeight -> "height"
        else -> "none"
    }

    fun setPageFitMode(mode: String) {
        fitToContent = mode == "content"
        fitToWidth = mode == "width"
        fitToHeight = mode == "height"
    }

    companion object {
        val APPEARANCES = setOf("light", "snow", "sepia", "dark", "black", "automatic")
        fun minimumVerticalMargin(inset: Float, viewportHeight: Float): Float =
            if (inset.isFinite() && viewportHeight.isFinite() && viewportHeight > 0)
                -kotlin.math.ceil(inset.coerceAtLeast(0f) * 100f / viewportHeight).coerceAtMost(20f)
            else -7f
        fun default(): ReaderSettings {
            return ReaderSettings(
                appearanceMode = PageAppearanceMode.AUTOMATIC,
                scrollMode = PageScrollMode.VERTICAL,
                spreadsMode = PageSpreadsMode.NONE,
                pageLayoutFlowMode = PageLayoutFlowMode.PAGINATED,
                lineHeight = 1.2f,
                wordSpacing = 0f,
                letterSpacing = 0f,
                pageWidth = 0,
            )
        }
    }
}
