package org.zotero.android.screens.reader

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.graphics.RectF
import androidx.compose.ui.text.TextStyle
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.viewModelScope
import com.google.gson.JsonArray
import com.google.gson.JsonObject
import dagger.hilt.android.lifecycle.HiltViewModel
import io.realm.OrderedCollectionChangeSet
import io.realm.RealmObjectChangeListener
import io.realm.RealmResults
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.debounce
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.launchIn
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.onEach
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.greenrobot.eventbus.EventBus
import org.greenrobot.eventbus.Subscribe
import org.greenrobot.eventbus.ThreadMode
import org.zotero.android.api.pojo.sync.KeyBaseKeyPair
import org.zotero.android.architecture.BaseViewModel2
import org.zotero.android.architecture.Defaults
import org.zotero.android.architecture.Result
import org.zotero.android.architecture.ScreenArguments
import org.zotero.android.architecture.ViewEffect
import org.zotero.android.architecture.ViewState
import org.zotero.android.architecture.ifFailure
import org.zotero.android.architecture.navigation.NavigationParamsMarshaller
import org.zotero.android.architecture.navigation.toolbar.data.SyncProgressHandler
import org.zotero.android.architecture.require
import org.zotero.android.database.DbRequest
import org.zotero.android.database.DbWrapperMain
import org.zotero.android.database.objects.AnnotationType
import org.zotero.android.database.objects.AnnotationsConfig
import org.zotero.android.database.objects.FieldKeys
import org.zotero.android.database.objects.RItem
import org.zotero.android.database.objects.UpdatableChangeType
import org.zotero.android.database.requests.CreateHtmlEpubAnnotationsDbRequest
import org.zotero.android.database.requests.CreatePDFAnnotationsDbRequestV2
import org.zotero.android.database.requests.EditAnnotationFontSizeDbRequest
import org.zotero.android.database.requests.EditAnnotationPathsDbRequestV2
import org.zotero.android.database.requests.EditAnnotationRectsDbRequestV2
import org.zotero.android.database.requests.EditAnnotationRotationDbRequest
import org.zotero.android.database.requests.EditHtmlEpubAnnotationDbRequest
import org.zotero.android.database.requests.EditItemFieldsDbRequest
import org.zotero.android.database.requests.EditTagsForItemDbRequest
import org.zotero.android.database.requests.MarkObjectsAsDeletedDbRequest
import org.zotero.android.database.requests.ReadAnnotationsDbRequest
import org.zotero.android.database.requests.ReadDocumentDataDbRequest
import org.zotero.android.database.requests.ReadItemDbRequest
import org.zotero.android.database.requests.StorePageForItemDbRequest
import org.zotero.android.database.requests.key
import org.zotero.android.documentworker.DocumentWorkerController
import org.zotero.android.files.FileStore
import org.zotero.android.helpers.FileHelper
import org.zotero.android.helpers.formatter.iso8601DateFormatV3
import org.zotero.android.helpers.formatter.iso8601WithFractionalSeconds
import org.zotero.android.ktx.rounded
import org.zotero.android.pdf.data.PDFDocumentAnnotation
import org.zotero.android.pdf.data.PdfReaderCurrentThemeEventStream
import org.zotero.android.pdf.data.PdfReaderThemeDecider
import org.zotero.android.screens.reader.annotation.data.ReaderAnnotationArgs
import org.zotero.android.screens.reader.annotation.data.ReaderAnnotationColorResult
import org.zotero.android.screens.reader.annotation.data.ReaderAnnotationCommentResult
import org.zotero.android.screens.reader.annotation.data.ReaderAnnotationDeleteResult
import org.zotero.android.screens.reader.annotation.data.ReaderAnnotationFontSizeResult
import org.zotero.android.screens.reader.annotation.data.ReaderAnnotationScreenClosed
import org.zotero.android.screens.reader.annotation.data.ReaderAnnotationSizeResult
import org.zotero.android.screens.reader.annotationmore.data.ReaderAnnotationMoreArgs
import org.zotero.android.screens.reader.annotationmore.data.ReaderAnnotationMoreDeleteResult
import org.zotero.android.screens.reader.annotationmore.data.ReaderAnnotationMoreSaveResult
import org.zotero.android.screens.reader.colorpicker.data.ReaderColorPickerArgs
import org.zotero.android.screens.reader.colorpicker.data.ReaderColorPickerResult
import org.zotero.android.screens.reader.data.NewReaderAnnotation
import org.zotero.android.screens.reader.data.ReaderAnnotation
import org.zotero.android.screens.reader.data.ReaderAnnotationTool
import org.zotero.android.screens.reader.data.ReaderAnnotationsFilter
import org.zotero.android.screens.reader.data.isReaderBookmark
import org.zotero.android.screens.reader.data.pdfBookmarkMarker
import org.zotero.android.screens.reader.data.ReaderArgs
import org.zotero.android.screens.reader.data.ReaderDocumentData
import org.zotero.android.screens.reader.data.ReaderFileType
import org.zotero.android.screens.reader.data.ReaderOutline
import org.zotero.android.screens.reader.data.ReaderPage
import org.zotero.android.screens.reader.data.ReaderPdfViewState
import org.zotero.android.screens.reader.data.ReaderWebData
import org.zotero.android.screens.reader.data.ReaderWebError
import org.zotero.android.screens.reader.filter.data.ReaderFilterArgs
import org.zotero.android.screens.reader.filter.data.ReaderFilterResult
import org.zotero.android.screens.reader.search.data.ReaderSearchResultSelected
import org.zotero.android.screens.reader.search.data.ReaderSearchResultsData
import org.zotero.android.screens.reader.search.data.ReaderSearchResultsEventStream
import org.zotero.android.screens.reader.search.data.ReaderSearchTermEventStream
import org.zotero.android.screens.reader.settings.data.PageAppearanceMode
import org.zotero.android.screens.reader.settings.data.ReaderSettings
import org.zotero.android.screens.reader.settings.data.ReaderSettingsArgs
import org.zotero.android.screens.reader.settings.data.ReaderSettingsChangeResult
import org.zotero.android.screens.reader.sidebar.data.ReaderHistoryTrackingEvent
import org.zotero.android.screens.reader.sidebar.data.ReaderRequestAnnotationImageRenderEventStream
import org.zotero.android.screens.reader.sidebar.data.ReaderRequestThumbnailRenderEventStream
import org.zotero.android.screens.reader.sidebar.data.ReaderScrollReaderIfNeededEvent
import org.zotero.android.screens.reader.sidebar.data.ReaderSliderOptions
import org.zotero.android.screens.reader.sidebar.data.ReaderWrapperOutline
import org.zotero.android.screens.reader.web.ReaderCustomWebView
import org.zotero.android.screens.reader.web.ReaderSelectionActionModeDelegate
import org.zotero.android.screens.reader.web.ReaderWebCallChainEventStream
import org.zotero.android.screens.reader.web.ReaderWebCallChainExecutor
import org.zotero.android.screens.tagpicker.data.TagPickerArgs
import org.zotero.android.screens.tagpicker.data.TagPickerResult
import org.zotero.android.sync.AnnotationConverterV2
import org.zotero.android.sync.KeyGenerator
import org.zotero.android.sync.LastReadWatcher
import org.zotero.android.sync.Library
import org.zotero.android.sync.LibraryIdentifier
import org.zotero.android.sync.SessionDataEventStream
import org.zotero.android.sync.Tag
import org.zotero.android.uicomponents.Strings
import org.zotero.android.uicomponents.foundation.getSafeString
import timber.log.Timber
import java.io.File
import java.util.Date
import java.util.Timer
import javax.inject.Inject
import kotlin.concurrent.timerTask
import kotlin.math.roundToInt

@HiltViewModel
class ReaderViewModel @Inject constructor(
    private val defaults: Defaults,
    private val pdfReaderCurrentThemeEventStream: PdfReaderCurrentThemeEventStream,
    private val pdfReaderThemeDecider: PdfReaderThemeDecider,
    private val context: Context,
    private val navigationParamsMarshaller: NavigationParamsMarshaller,
    private val sessionDataEventStream: SessionDataEventStream,
    private val fileStore: FileStore,
    private val dbWrapperMain: DbWrapperMain,
    private val editItemFieldsDbRequestFactory: EditItemFieldsDbRequest.Factory,
    private val createHtmlEpubAnnotationsDbRequestFactory: CreateHtmlEpubAnnotationsDbRequest.Factory,
    private val createPDFAnnotationsDbRequestFactory: CreatePDFAnnotationsDbRequestV2.Factory,

    private val readerSearchResultsEventStream: ReaderSearchResultsEventStream,
    private val readerSearchTermEventStream: ReaderSearchTermEventStream,
    private val webCallChainEventStream: ReaderWebCallChainEventStream,
    private val readerRequestThumbnailRenderEventStream: ReaderRequestThumbnailRenderEventStream,
    private val readerRequestAnnotationImageRenderEventStream: ReaderRequestAnnotationImageRenderEventStream,
    private val readerWebCallChainExecutor: ReaderWebCallChainExecutor,
    private val lastReadWatcher: LastReadWatcher,
    private val progressHandler: SyncProgressHandler,
    private val documentWorkerController: DocumentWorkerController,

    stateHandle: SavedStateHandle,
) : BaseViewModel2<ReaderViewState, ReaderViewEffect>(ReaderViewState())  {

    private lateinit var originalFile: File
    private lateinit var readerDirectory: File
    private lateinit var documentFile: File
    private lateinit var readerFile: File
    private var userId: Long = 0L
    private var username: String = ""
    private var selectedTextParams: JsonObject? = null
    private var readerWebView: ReaderCustomWebView? = null
    private var annotations = mutableMapOf<String, ReaderAnnotation?>()
    private var texts = mutableMapOf<String, Pair<String, Map<TextStyle, String>>?>()
    private val pendingComments = linkedMapOf<String, String>()
    private var pendingCommentJob: Job? = null
    private val commentDispatchMutex = Mutex()
    private var comments = mutableMapOf<String, String>()
    private val onOutlineSearchStateFlow = MutableStateFlow("")
    private val onAnnotationSearchStateFlow = MutableStateFlow("")
    private lateinit var textFont: TextStyle

    private var isTablet: Boolean = false

    private var disableForceScreenOnTimer: Timer? = null

    private var item: RItem? = null
    private var annotationItems: RealmResults<RItem>? = null

    var outlines: MutableList<ReaderWrapperOutline> = mutableListOf()

    private var annotationEditReaderKey: String? = null

    private var savedSearchTerm = ""

    var activeLineWidth: Float = 0.0f
    var activeEraserSize: Float = 0.0f
    var activeFontSize: Float = 0.0f

    var library: Library = Library(
        identifier = LibraryIdentifier.group(0),
        name = "",
        metadataEditable = false,
        filesEditable = false
    )
    private var key: String = ""
    private var parentKey: String? = null

    var snapshotKeys: List<String>? = null
    var sidebarEditingEnabled: Boolean = false


    val screenArgs: ReaderArgs by lazy {
        val argsEncoded = stateHandle.get<String>(ARG_READER_SCREEN).require()
        navigationParamsMarshaller.decodeObjectFromBase64(argsEncoded)
    }

    private val screenFileArgs: File by lazy {
        val filePathString = stateHandle.get<String>(ARG_READER_SCREEN_ENCODED_FILE_PATH_ARG).require()
        val file = File(filePathString)
        file
    }

    private var readerSearchTermCancellable: Job? = null
    private var pdfReaderThemeCancellable: Job? = null

    @Subscribe(threadMode = ThreadMode.MAIN)
    fun onEvent(result: ReaderSearchResultSelected) {
        viewModelScope.launch {
            readerWebCallChainExecutor.selectSearchResult(result.index)
        }
    }

    @Subscribe(threadMode = ThreadMode.MAIN)
    fun onEvent(result: ReaderAnnotationScreenClosed) {
        viewModelScope.launch {
            // A closing/animating editor must not deselect a newer annotation.
            if (viewState.selectedAnnotationKey == result.annotationKey) {
                readerWebCallChainExecutor.resetAndroidReaderInput(result.annotationKey)
                if (viewState.selectedAnnotationKey == result.annotationKey) _select(null, false)
            }
        }
    }

    @Subscribe(threadMode = ThreadMode.MAIN)
    fun onEvent(result: ReaderAnnotationDeleteResult) {
        val key = result.key
        removeAnnotation(key)
    }

    @Subscribe(threadMode = ThreadMode.MAIN)
    fun onEvent(result: ReaderAnnotationColorResult) {
        val key = result.annotationKey
        val color = result.color
        setColor(color = color, key = key)
    }

    @Subscribe(threadMode = ThreadMode.MAIN)
    fun onEvent(readerAnnotationCommentResult: ReaderAnnotationCommentResult) {
        setComment(readerAnnotationCommentResult.annotationKey, readerAnnotationCommentResult.comment)
    }

    @Subscribe(threadMode = ThreadMode.MAIN)
    fun onEvent(result: ReaderColorPickerResult) {
        viewModelScope.launch {
            setToolOptions(
                hex = result.colorHex,
                tool = result.annotationTool,
                size = result.size
            )
        }
    }

    @Subscribe(threadMode = ThreadMode.MAIN)
    fun onEvent(result: ReaderFilterResult) {
        viewModelScope.launch {
            set(result.annotationsFilter)
        }
    }

    @Subscribe(threadMode = ThreadMode.MAIN)
    fun onEvent(result: ReaderScrollReaderIfNeededEvent) {
        viewModelScope.launch {
            scrollReaderIfNeeded(result.location, false) {}
        }
    }

    private var postScrubTrimJob: kotlinx.coroutines.Job? = null

    @Subscribe(threadMode = ThreadMode.MAIN)
    fun onEvent(result: ReaderHistoryTrackingEvent) {
        viewModelScope.launch {
            postScrubTrimJob?.cancel()
            if (result.suspend) {
                readerWebCallChainExecutor.beginNavigation()
            } else {
                readerWebCallChainExecutor.endNavigation()
                postScrubTrimJob = viewModelScope.launch { kotlinx.coroutines.delay(1500); trimReaderMemory() }
            }
        }
    }

    @Subscribe(threadMode = ThreadMode.MAIN)
    fun onEvent(tagPickerResult: TagPickerResult) {
        if (tagPickerResult.callPoint == TagPickerResult.CallPoint.ReaderScreen) {
            val key = this.annotationEditReaderKey ?: return
            setTags(tags = tagPickerResult.tags, key = key)
        }
        if (tagPickerResult.callPoint == TagPickerResult.CallPoint.ReaderSidebarFilter) {
            val tags = tagPickerResult.tags.map { it.name }.toSet()
            set(ReaderQuickControlActions.setFilterTags(viewState.annotationFilter, tags))
        }
    }

    @Subscribe(threadMode = ThreadMode.MAIN)
    fun onEvent(result: ReaderAnnotationMoreSaveResult) {
        set(
            type = result.type,
            color = result.color,
            fontSize = result.fontSize,
            lineWidth = result.lineWidth,
            pageLabel = result.pageLabel,
            text = result.text,
            key = result.key,
        )
    }

    @Subscribe(threadMode = ThreadMode.MAIN)
    fun onEvent(result: ReaderAnnotationMoreDeleteResult) {
        val key = result.key
        removeAnnotation(key)
    }

    private fun startObservingTheme() {
        this.pdfReaderThemeCancellable = pdfReaderCurrentThemeEventStream.flow()
            .drop(1)
            .onEach { data ->
                // Ignore stale queued values from the shared theme of a previous reader.
                val resolved = initialReaderIsDark(readerOsDark)
                if (data?.isDark == resolved && viewState.isDark != resolved) {
                    updateState { copy(isDark = resolved) }
                }
            }
            .launchIn(viewModelScope)
    }

    private fun startObservingSearchTerm() {
        this.readerSearchTermCancellable = readerSearchTermEventStream.flow()
            .drop(1)
            .onEach { data ->
                val string = data?.term ?: ""
                savedSearchTerm = string
                if (string.isEmpty()) {
                    readerWebCallChainExecutor.clearSearch()
                    readerSearchResultsEventStream.emitAsync(
                        ReaderSearchResultsData(
                            null
                        )
                    )
                    return@onEach
                }

                readerWebCallChainExecutor.search(string)
            }
            .launchIn(viewModelScope)
    }

    private fun startObservingRequestThumbnailRender() {
        readerRequestThumbnailRenderEventStream.flow()
            .onEach { pageIndices ->
                Timber.d("ReaderThumbnailProcessing: requesting thumbnails on scroll: ${pageIndices}")
                readerWebCallChainExecutor.renderThumbnails(pageIndices)
            }

            .launchIn(viewModelScope)
    }

    private fun startObservingRequestAnnotationImageRender() {
        readerRequestAnnotationImageRenderEventStream.flow()
            .onEach { keys ->
                Timber.d("ReaderAnnotationImageProcessing: requesting annotation images: ${keys}")
                for (key in keys) {
                    readerWebCallChainExecutor.renderAnnotationImages(key)
                }
            }

            .launchIn(viewModelScope)
    }

    fun initOnce(
        isTablet: Boolean,
        textFont: TextStyle,
    ) = initOnce {
        this.textFont = textFont
        initFileUris()
        copyReaderFiles()
        this.isTablet = isTablet

        EventBus.getDefault().register(this)

        initState()
        setupWebCallChainEventStream()
        startObservingTheme()
        startObservingSearchTerm()
        startObservingRequestThumbnailRender()
        startObservingRequestAnnotationImageRender()

        setupAnnotationSearchStateFlow()
        setupOutlineSearchStateFlow()

        this.activeLineWidth = defaults.getActiveLineWidth()
        this.activeEraserSize = defaults.getActiveEraserSize()
        this.activeFontSize = defaults.getActiveFontSize()

        updateState {
            copy(inkWidth = activeLineWidth, eraserSize = activeEraserSize, textFontSize = activeFontSize,
                eraserMode = defaults.getActiveEraserMode(), toolColors = mapOf(
                ReaderAnnotationTool.highlight to defaults.getHighlightColorHex(),
                ReaderAnnotationTool.note to defaults.getNoteColorHex(),
                ReaderAnnotationTool.underline to defaults.getUnderlineColorHex(),

                ReaderAnnotationTool.ink to defaults.getInkColorHex(),
                ReaderAnnotationTool.text to defaults.getTextColorHex(),
                ReaderAnnotationTool.image to defaults.getSquareColorHex(),
            ))
        }
        this.userId = sessionDataEventStream.currentValue()!!.userId
        this.username = defaults.getUsername()

        updatePdfPageAppearanceMode(defaults.getReaderSettings())
        updateState {
            copy(isDark = pdfReaderCurrentThemeEventStream.currentValue()!!.isDark,
                progressMode = defaults.getReaderSettings().effectiveProgressMode(),
                neutralHighlightColor = defaults.getReaderSettings().neutralHighlightColor ?: defaults.getHighlightColorHex())
        }
        progressHandler.muteProgressToolbarForScreen()

    }

    private var automaticRecoveryUsed = false
    fun onReaderRendererGone() {
        postScrubTrimJob?.cancel()
        didSetSDTPack = false
        readingJob?.cancel()
        pendingBookmarkChoices.clear()
        updateState { copy(readingModeEnabled = false, activeTool = null, manualCropOpen = false, bookmarkColorsOpen = false, epubProgressMarkers = emptyList(), isReaderLoading = true, selectedAnnotationKey = null,
            readerAnnotationArgs = null, readerAnnotationMoreArgs = null, showCreationToolbar = false, selectedText = null, rendererFailed = automaticRecoveryUsed,
            canUndoAnnotation = false, canRedoAnnotation = false, rendererGeneration = if (automaticRecoveryUsed) rendererGeneration else rendererGeneration + 1) }
        automaticRecoveryUsed = true
    }
    fun retryReaderRenderer() {
        updateState { copy(rendererFailed = false, isReaderLoading = true, rendererGeneration = rendererGeneration + 1) }
    }
    fun initialReaderIsDark(osDark: Boolean): Boolean = when(defaults.getReaderSettings().effectiveAppearanceMode()) {
        PageAppearanceMode.LIGHT -> false
        PageAppearanceMode.DARK -> true
        PageAppearanceMode.AUTOMATIC -> osDark
    }
    fun initEveryTime(webView: ReaderCustomWebView) {
        restartDisableForceScreenOnTimer()
        readingJob?.cancel()
        didSetSDTPack = false
        this.readerWebView = webView
        webView.selectionActionModeDelegate = object : ReaderSelectionActionModeDelegate {
            override fun hasValidSelection(): Boolean = viewState.selectedText != null
            override fun onHighlight() {
                this@ReaderViewModel.onHighlight()
            }

            override fun onUnderline() {
                this@ReaderViewModel.onUnderline()
            }

            override fun onCopy(): Boolean = copySelectedTextToClipboard()
        }
        readerWebCallChainExecutor.start(webView = webView, file = this.readerFile, isDark = initialReaderIsDark(readerOsDark))
    }

    private fun copyReaderFiles() {
        val readerUrl = fileStore.readerDirectory()
        readerUrl.copyRecursively(target = readerDirectory, overwrite = true)
        originalFile.copyRecursively(target = documentFile, overwrite = true)
    }

    private fun initState() {
        val params = this.screenArgs
        this.key = params.key
        this.parentKey = params.parentKey
        this.library = params.library
    }


    private fun initFileUris() {
        this.originalFile = screenFileArgs
        this.readerDirectory = fileStore.runningReaderDirectory()
        this.documentFile = fileStore.runningReaderUserFileSubDirectory(originalFile.extension)
        this.readerFile = File(readerDirectory, "view.html")

    }

    private fun restartDisableForceScreenOnTimer() {
        viewModelScope.launch {
            triggerEffect(ReaderViewEffect.EnableForceScreenOn)
        }
        disableForceScreenOnTimer?.cancel()
        disableForceScreenOnTimer = Timer()
        disableForceScreenOnTimer?.schedule(timerTask {
            viewModelScope.launch {
                triggerEffect(ReaderViewEffect.DisableForceScreenOn)
            }
        }, 25 * 60 * 1000L)
    }

    private var readerThemeInitialized = false
    private var readerOsDark = false
    fun setOsTheme(isDark: Boolean) {
        val previous = initialReaderIsDark(readerOsDark)
        readerOsDark = isDark
        if (!readerThemeInitialized) {
            readerThemeInitialized = true
            val mode = when(defaults.getReaderSettings().effectiveAppearanceMode()) {
                PageAppearanceMode.LIGHT -> org.zotero.android.pdf.data.PageAppearanceMode.LIGHT
                PageAppearanceMode.DARK -> org.zotero.android.pdf.data.PageAppearanceMode.DARK
                PageAppearanceMode.AUTOMATIC -> org.zotero.android.pdf.data.PageAppearanceMode.AUTOMATIC
            }
            pdfReaderThemeDecider.initialize(mode, isDark)
            updateState { copy(isDark = initialReaderIsDark(isDark)) }
        } else {
            pdfReaderThemeDecider.setCurrentOsTheme(isOsThemeDark = isDark)
            val resolved = initialReaderIsDark(isDark)
            if (viewState.isDark != resolved) updateState { copy(isDark = resolved) }
            if (previous != resolved && !viewState.isReaderLoading) viewModelScope.launch {
                readerWebCallChainExecutor.updateInterface(resolved)
            }
        }
    }

    fun turnPage(next: Boolean) {
        if (viewState.isReaderLoading || viewState.showPdfSearch ||
            viewState.selectedAnnotationKey != null) return
        viewModelScope.launch {
            readerWebCallChainExecutor.turnPage(next, when (val step = defaults.getHardwareScrollPercent()) {
                33 -> 1.0 / 3.0
                67 -> 2.0 / 3.0
                else -> step / 100.0
            })
        }
    }

    fun onStop() {
        disableForceScreenOnTimer?.cancel()
    }

    private fun setTopBarVisibility(isVisible: Boolean) {
        updateState {
            copy(isTopBarVisible = isVisible)
        }
    }

    private fun loadOutlines() {
        createSnapshot("")
        updateState { copy(isOutlineEmpty = this@ReaderViewModel.outlines.isEmpty()) }
    }

    private fun createSnapshot(search: String) {
        val snapshot = mutableListOf<ReaderWrapperOutline>()
        append(outlines = this.outlines, parent = null, snapshot = snapshot, search = search)
        if (snapshot.size == 1) {
            updateState {
                copy(
                    outlineSnapshot = snapshot,
                    outlineExpandedNodes = setOf(snapshot[0].id)
                )
            }
        } else {
            updateState {
                copy(
                    outlineSnapshot = snapshot,
                    outlineExpandedNodes = emptySet()
                )
            }
        }
    }

    private fun append(
        outlines: List<ReaderWrapperOutline>,
        parent: ReaderWrapperOutline?,
        snapshot: MutableList<ReaderWrapperOutline>,
        search: String
    ) {
        val rows = mutableListOf<ReaderWrapperOutline>()
        for (element in outlines) {
            if (search.isEmpty()) {
                val outline = ReaderWrapperOutline(
                    id = element.id,
                    title = element.title,
                    location = element.location,
                    children = mutableListOf(),
                    isActive = true,
                )
                rows.add(outline)
                continue
            }

            val elementContainsSearch = outline(element, search)
            val childContainsSearch = child(element.children, search)

            if (!elementContainsSearch && !childContainsSearch) {
                continue
            }

            val outline = element.copy(isActive = elementContainsSearch)
            rows.add(outline)
        }
        if (parent == null) {
            snapshot.addAll(rows)
        } else {
            parent.children.addAll(rows)
        }

        for ((idx, element) in outlines.withIndex()) {
            val children = element.children

            if (search.isEmpty()) {
                append(
                    outlines = children,
                    parent = rows[idx],
                    snapshot = snapshot,
                    search = search
                )
                continue
            }

            val index = rows.indexOfFirst { row ->
                row.title == element.title

            }
            if (index == -1) {
                continue
            }

            append(outlines = children, parent = rows[index], snapshot = snapshot, search = search)
        }
    }

    private fun set(filter: ReaderAnnotationsFilter?) {
        if (filter == viewState.annotationFilter) {
            return
        }
        filterAnnotations(term = viewState.annotationSearchTerm, filter = filter)
    }

    private fun child(children: List<ReaderWrapperOutline>, string: String): Boolean {
        if (children.isEmpty()) {
            return false
        }

        for (child in children) {
            if (outline(child, string)) {
                return true
            }

            val children = child.children

            if (children != null && child(children, string)) {
                return true
            }
        }

        return false
    }

    private fun outline(outline: ReaderWrapperOutline, string: String): Boolean {
        return (outline.title).contains(string, ignoreCase = true)
    }

    private fun parseOutline(data: JsonObject) {
        val params = data["params"]?.asJsonObject ?: return
        val outline = params["outline"]?.asJsonArray ?: return
        val outlines = mutableListOf<ReaderOutline>()
        for (item in outline) {
            val outline = parseOutline2(item.asJsonObject) ?: continue
            outlines.add(outline)
        }
        this.outlines = outlines.map { ReaderWrapperOutline(it, isActive = true) }.toMutableList()
    }

    fun parseOutline2(data: JsonObject): ReaderOutline? {
        val title = data["title"]?.asString ?: return null
        val location = data["location"]?.takeIf { it.isJsonObject }?.asJsonObject?.asMap().orEmpty()
        val rawChildren = data["items"]?.asJsonArray ?: return null
        val children = rawChildren.mapNotNull { parseOutline2(it.asJsonObject) }
        return ReaderOutline(
            title = title.trim().trim { it == '\n' },
            location = location,
            children = children,
            isActive = true,
        )
    }

    private fun parsePdfJson(pdfAnnotations: JsonArray, author: String, isAuthor: Boolean): List<PDFDocumentAnnotation>  {
        return pdfAnnotations.mapNotNull { pdfAnnotation ->
            val annotation = AnnotationConverterV2.annotation(
                data = pdfAnnotation.asJsonObject,
                author = author,
                isAuthor = isAuthor,
            )
            annotation
        }
    }

    private fun parseJsonDate(dateString: String): Date? {
        try {
            return iso8601WithFractionalSeconds.parse(dateString)
        } catch (e: Exception) {
            return iso8601DateFormatV3.parse(dateString)
        }
    }

    private fun parseHtmlEpubJson(
        annotations: JsonArray,
        author: String,
        isAuthor: Boolean
    ): List<NewReaderAnnotation> {
        return annotations.mapNotNull { dataAsJson ->
            val data = dataAsJson.asJsonObject
            val id = data["id"]?.asString ?: return@mapNotNull null
            val dateAdded = (data["dateCreated"]?.asString)?.let {
                parseJsonDate(it)
            }
                ?: return@mapNotNull null

            val dateModified = (data["dateModified"]?.asString)?.let { parseJsonDate(it) }
                ?: return@mapNotNull null
            val color = data["color"]?.asString ?: return@mapNotNull null
            val comment = data["comment"]?.asString ?: return@mapNotNull null //TODO solve
            val pageLabel = data["pageLabel"]?.asString ?: return@mapNotNull null
            val position = data["position"]?.asJsonObject ?: return@mapNotNull null
            val sortIndex = data["sortIndex"]?.asString ?: return@mapNotNull null
            val text = data["text"]?.asString ?: return@mapNotNull null
            val type = (data["type"]?.asString)?.let { AnnotationType.valueOf(it) }
                ?: return@mapNotNull null
            val rawTags = data["tags"]?.asJsonArray ?: return@mapNotNull null
            val tags = rawTags.mapNotNull { dataAsJson ->
                val data = dataAsJson.asJsonObject
                val name = data["name"]?.asString ?: return@mapNotNull null
                val color = data["color"]?.asString ?: return@mapNotNull null
                Tag(name = name, color = color)
            }
            NewReaderAnnotation(
                key = id,
                type = type,
                pageLabel = pageLabel,
                position = position,
                author = author,
                isAuthor = isAuthor,
                color = color,
                comment = comment,
                text = text,
                sortIndex = sortIndex,
                dateAdded = dateAdded,
                dateModified = dateModified,
                tags = tags
            )

        }
    }


    private suspend fun saveAnnotationFromSelection(type: AnnotationType) {
        val textParams =
            this.selectedTextParams?.get("annotation")?.asJsonObject ?: return
        val params = params(textParams, type) ?: return

        clearSelectedTextParams()
        readerWebCallChainExecutor.addAnnotation(params)
    }


    private fun params(textParams: JsonObject, type: AnnotationType): JsonObject? {
        val color: String
        when(type) {
            AnnotationType.highlight -> {
                color = viewState.toolColors[ReaderAnnotationTool.highlight] ?: defaults.getHighlightColorHex()
            }
            AnnotationType.underline -> {
                color = viewState.toolColors[ReaderAnnotationTool.underline] ?: defaults.getUnderlineColorHex()
            }
            AnnotationType.note, AnnotationType.image, AnnotationType.ink, AnnotationType.text -> {
                return null
            }
        }

        val date = Date()
        val params = textParams
        params.addProperty("id",KeyGenerator.newKey())
        params.addProperty("type", type.name)
        params.addProperty("color", color)
        params.addProperty("dateModified", iso8601DateFormatV3.format(date))
        params.addProperty("dateCreated", iso8601DateFormatV3.format(date))
        params.add("tags", JsonArray())
        params.addProperty("pageLabel", "")
        params.addProperty("comment", "")
        return params
    }

    private fun createHtmlEpubDatabaseAnnotations(annotations: List<NewReaderAnnotation>) {
        val request = createHtmlEpubAnnotationsDbRequestFactory.create(
            attachmentKey = this.key,
            libraryId = this.library.identifier,
            annotations = annotations,
            userId = this.userId,
        )
        viewModelScope.launch {
            perform(
                dbWrapper = dbWrapperMain,
                request = request
            ).ifFailure {
                annotations.forEach { pendingBookmarkChoices.remove(it.key) }
                Timber.e(it, "ReaderViewModel: could not store annotations")
                updateState {
                    copy(error = Error.cantAddAnnotations)
                }
                return@launch
            }
            annotations.forEach { applySavedBookmarkColor(it.key) }
        }
    }

    sealed class Error : Exception() {
        object cantDeleteAnnotation: Error()
        object cantAddAnnotations: Error()
        object cantUpdateAnnotation: Error()
        object incompatibleDocument: Error()
        object unknown: Error()
        object readingModeUnavailable: Error()

        val title: Int get(){
            when (this) {
                cantAddAnnotations, cantDeleteAnnotation, cantUpdateAnnotation, incompatibleDocument, unknown, readingModeUnavailable -> {
                    return Strings.error
                }
            }
        }

        val messageS: Int get() {
            when (this) {
                Error.cantDeleteAnnotation -> {
                    return Strings.errors_pdf_cant_delete_annotations
                }

                Error.cantAddAnnotations -> {
                    return Strings.errors_pdf_cant_add_annotations
                }

                cantUpdateAnnotation -> {
                    return Strings.errors_pdf_cant_update_annotation
                }

                incompatibleDocument -> {
                    return Strings.errors_pdf_incompatible_document
                }

                unknown, readingModeUnavailable -> {
                    return Strings.errors_unknown
                }
            }
        }
    }

    private data class BookmarkColorChoice(val color: String, val order: Long)
    private val pendingBookmarkChoices = mutableMapOf<String, BookmarkColorChoice>()
    private var bookmarkChoiceOrder = 0L
    private var lastSavedBookmarkChoice = 0L

    private fun acceptBookmarkColorChoice(params: JsonObject) {
        val key = params.get("id")?.takeIf { it.isJsonPrimitive && it.asJsonPrimitive.isString }?.asString?.takeIf { it.matches(Regex("[A-Z0-9]{8}")) } ?: return
        val color = params.get("color")?.takeIf { it.isJsonPrimitive && it.asJsonPrimitive.isString }?.asString?.takeIf { it in AnnotationsConfig.allColors } ?: return
        pendingBookmarkChoices[key] = BookmarkColorChoice(color, ++bookmarkChoiceOrder)
        applySavedBookmarkColor(key)
    }

    private fun applySavedBookmarkColor(key: String) {
        val choice = pendingBookmarkChoices[key] ?: return
        val matches = runCatching {
            var saved = false
            dbWrapperMain.realmDbStorage.perform { coordinator ->
                try {
                    val item = coordinator.perform(ReadItemDbRequest(library.identifier, key))
                    val annotation = if (item.parent?.key == this.key) generateAnnotationJsonForReader(item)?.first else null
                    saved = annotation?.isReaderBookmark() == true && annotation.color.equals(choice.color, true)
                } finally {
                    coordinator.invalidate()
                }
            }
            saved
        }.getOrDefault(false)
        if (!matches) return
        pendingBookmarkChoices.remove(key)
        if (choice.order <= lastSavedBookmarkChoice) return
        lastSavedBookmarkChoice = choice.order
        defaults.setReaderSettings(defaults.getReaderSettings().copy(bookmarkColor = choice.color))
        readerWebCallChainExecutor.setReaderBookmarkColor(choice.color)
    }

    private fun saveAnnotations(params: JsonObject) {
        val rawAnnotations = params["annotations"]?.asJsonArray
        if (rawAnnotations == null) {
            Timber.e("ReaderViewModel: annotations missing - ${params["annotations"] ?: emptyList<String>()}")
            return
        }
        if (rawAnnotations.isEmpty()) {
            return
        }
        val annotations = if (viewState.fileType == ReaderFileType.PDF) {
            parsePdfJson(pdfAnnotations = rawAnnotations, author = this.username, isAuthor = true)
        } else {
            parseHtmlEpubJson(annotations = rawAnnotations, author = this.username, isAuthor = true)
        }

        if (annotations.isEmpty()) {
            Timber.e("ReaderViewModel: could not parse annotations")
            return
        }
        if (annotations.size == 1) {
            ignoreDbCallbackOnReaderInsertionItemKey = annotations[0].key
        }

        // Disable annotation tool & select annotation
        val annotation = annotations.firstOrNull { it.type == AnnotationType.note && this.annotations[it.key] == null }
        if (annotation != null && viewState.activeTool != null) {
            toggle(viewState.activeTool!!)
        }

        val newAnnotations = annotations.filter { this.annotations[it.key] == null }
        val editedAnnotations = annotations.filter { this.annotations[it.key] != null }

        if (newAnnotations.isNotEmpty()) {
            for (newAnnotation in newAnnotations) {
                this.annotations[newAnnotation.key] = newAnnotation
            }
            if (viewState.fileType == ReaderFileType.PDF) {
                createPdfDatabaseAnnotations(annotations = newAnnotations as List<PDFDocumentAnnotation>)
                newAnnotations.forEach { applySavedBookmarkColor(it.key) }
            } else {
                createHtmlEpubDatabaseAnnotations(annotations = newAnnotations as List<NewReaderAnnotation>)
            }
        }
        val isHistoryChange = params["history"]?.takeIf { !it.isJsonNull }?.asBoolean ?: false
        val keysWithTags = rawAnnotations.mapNotNull { entry ->
            val data = entry.asJsonObject
            data["id"]?.asString?.takeIf { AnnotationConverterV2.requestedTags(data) != null }
        }.toSet()
        for (incoming in editedAnnotations) {
            val existing = this.annotations[incoming.key]
            val editedAnnotation = if (incoming is PDFDocumentAnnotation && existing is PDFDocumentAnnotation
                && incoming.key !in keysWithTags
            ) incoming.copy(tags = existing.tags) else incoming
            try {
                if (editedAnnotation is PDFDocumentAnnotation) {
                    updatePdfDatabaseAnnotation(editedAnnotation, editedAnnotation.key in keysWithTags)
                } else {
                    updateHtmlEpubDatabaseAnnotation(editedAnnotation as NewReaderAnnotation)
                }
                val previous = this.annotations.put(editedAnnotation.key, editedAnnotation)
                if (previous?.color != editedAnnotation.color) publishAnnotationColor(editedAnnotation)
                applySavedBookmarkColor(editedAnnotation.key)
                if (isHistoryChange) showCommentChangedByHistory(editedAnnotation)
            } catch (error: Exception) {
                pendingBookmarkChoices.remove(editedAnnotation.key)
                ignoreDbCallbackOnReaderModificationItemKeys.remove(editedAnnotation.key)
                Timber.e(error, "Could not save annotation changes")
                updateState { copy(error = Error.cantUpdateAnnotation) }
                runCatching {
                    dbWrapperMain.realmDbStorage.perform { coordinator ->
                        try {
                            val item = coordinator.perform(ReadItemDbRequest(library.identifier, editedAnnotation.key))
                            val (saved, json) = generateAnnotationJsonForReader(item) ?: return@perform
                            this.annotations[saved.key] = saved
                            publishAnnotationColor(saved)
                            viewModelScope.launch {
                                readerWebCallChainExecutor.updateView(JsonArray().apply { add(json) }, JsonArray(), JsonArray())
                            }
                        } finally {
                            coordinator.invalidate()
                        }
                    }
                }.onFailure { Timber.e(it, "Could not reload annotation after write failure") }
            }
        }
    }

    private fun showCommentChangedByHistory(annotation: ReaderAnnotation) {
        if (annotation.type == AnnotationType.text) {
            return
        }
        this.comments[annotation.key] = annotation.comment
        if (viewState.commentFocusKey == annotation.key) {
            updateState {
                copy(commentFocusText = annotation.comment)
            }
        }
    }

    private fun createPdfDatabaseAnnotations(annotations: List<PDFDocumentAnnotation>) {
        val request = createPDFAnnotationsDbRequestFactory.create(
            attachmentKey = this.key,
            libraryId = this.library.identifier,
            annotations = annotations,
            userId = this.userId,
        )
        dbWrapperMain.realmDbStorage.perform(listOf(request) + annotations.filter { it.tags.isNotEmpty() }.map {
            EditTagsForItemDbRequest(it.key, library.identifier, it.tags)
        })

    }

    private suspend fun selectAnnotationFromDocument(key: String, inlineTextEditing: Boolean = false) {
        _select(key = key, didSelectInDocument = true, inlineTextEditing = inlineTextEditing)
    }

    private suspend fun _select(key: String?, didSelectInDocument: Boolean, inlineTextEditing: Boolean = false) {
        if (key != null && annotation(key) == null) return
        if (key == viewState.selectedAnnotationKey) {
            if (key != null && didSelectInDocument && viewState.readerAnnotationArgs == null) {
                openAnnotationDialog(suppressPopup = inlineTextEditing)
            }
            return
        }
        val existing = viewState.selectedAnnotationKey
        if (existing != null) {
            if (viewState.selectedAnnotationCommentActive) {
                updateState {
                    copy(selectedAnnotationCommentActive = false)
                }
            }
        }

        if (key == null) {
            updateState {
                copy(selectedAnnotationKey = null)
            }
            selectAndFocusAnnotationInDocument()
            openAnnotationDialog()
            return
        }

        updateState {
            copy(selectedAnnotationKey = key)
        }

        if (!didSelectInDocument) {
//            selectInDocument(key)
            val annotation = annotation(key)
            if (annotation != null) {
                updateState {
                    copy(
                        focusDocumentLocationAnnotationKey = key
                    )
                }
            }
            selectAndFocusAnnotationInDocument(centerInDocument = true)
        } else {
            updateState {
                copy(focusSidebarKey = key, focusDocumentLocationAnnotationKey = null)
            }
            selectAndFocusAnnotationInDocument(centerInDocument = false)
        }
        openAnnotationDialog(suppressPopup = inlineTextEditing)
    }

    private fun selectInDocument(key: String, centerInDocument: Boolean = true) {
        viewModelScope.launch {
            readerWebCallChainExecutor.selectInDocument(key, centerInDocument)
        }
    }

    private fun updatePdfDatabaseAnnotation(annotation: PDFDocumentAnnotation, hasTags: Boolean) {
        val key = annotation.key
        val libraryId = this.library.identifier
        val requests = mutableListOf<DbRequest>()
        if (hasTags) requests.add(EditTagsForItemDbRequest(key, libraryId, annotation.tags))

        val fieldValues = mutableMapOf(
            KeyBaseKeyPair(key = FieldKeys.Item.Annotation.color, baseKey = null) to annotation.color,
            KeyBaseKeyPair(key = FieldKeys.Item.Annotation.comment, baseKey = null) to annotation.comment,
        )

        when (annotation.type) {
            AnnotationType.ink -> {
                requests.add(
                    EditAnnotationPathsDbRequestV2(
                        key = key,
                        libraryId = libraryId,
                        paths = annotation.paths
                    )
                )
                val lineWidth = annotation.lineWidth
                if (lineWidth != null) {
                    fieldValues[
                        KeyBaseKeyPair(
                            key = FieldKeys.Item.Annotation.Position.lineWidth,
                            baseKey = FieldKeys.Item.Annotation.position
                        )
                    ] = lineWidth.rounded(3).toString()
                }
            }

            AnnotationType.text -> {
                requests.add(
                    EditAnnotationRectsDbRequestV2(
                        key = key,
                        libraryId = libraryId,
                        rects = annotation.rects
                    )
                )
                requests.add(
                    EditAnnotationRotationDbRequest(
                        key = key,
                        libraryId = libraryId,
                        rotation = annotation.rotation ?: 0
                    )
                )
                requests.add(
                    EditAnnotationFontSizeDbRequest(
                        key = key,
                        libraryId = libraryId,
                        size = (annotation.fontSize ?: 0f).toInt()
                    )
                )
            }

            AnnotationType.note, AnnotationType.highlight, AnnotationType.image, AnnotationType.underline -> {
                requests.add(
                    EditAnnotationRectsDbRequestV2(
                        key = key,
                        libraryId = libraryId,
                        rects = annotation.rects,
                        annotationText = annotation.text,
                    )
                )
            }
        }

        requests.add(
            0,
            editItemFieldsDbRequestFactory.create(
                key = key,
                libraryId = libraryId,
                fieldValues = fieldValues,
            )
        )

        ignoreDbCallbackOnReaderModificationItemKeys.add(key)
        dbWrapperMain.realmDbStorage.perform(requests)
    }

    private fun updateHtmlEpubDatabaseAnnotation(annotation: NewReaderAnnotation) {
        val request = EditHtmlEpubAnnotationDbRequest(
            libraryId = this.library.identifier,
            annotation = annotation,
        )
        ignoreDbCallbackOnReaderModificationItemKeys.add(annotation.key)
        dbWrapperMain.realmDbStorage.perform(listOf(request, EditTagsForItemDbRequest(annotation.key, library.identifier, annotation.tags)))
    }

    private fun setTags(tags: List<Tag>, key: String) {
        val annotation = annotation(key) ?: return
        if (annotation.editability(userId, library) != org.zotero.android.pdf.data.AnnotationEditability.editable) return
        val changes = JsonObject().apply {
            addProperty("id", key)
            add("tags", JsonArray().apply {
                for (tag in tags) add(JsonObject().apply {
                    addProperty("name", tag.name)
                    if (tag.color.isNotEmpty()) addProperty("color", tag.color)
                })
            })
        }
        viewModelScope.launch { readerWebCallChainExecutor.editAnnotation(changes) }
    }

    private fun setComment(key: String, comment: String) {
        this.comments[key] = comment
        editAnnotation(key = key, comment = comment)
    }

    fun setCommentActive(isActive: Boolean) {
        updateState {
            copy(selectedAnnotationCommentActive = isActive)
        }
    }

    private fun deselectSelectedAnnotation() {
        updateState {
            copy(selectedAnnotationKey = null)
        }
    }

    private suspend fun flushPendingComment() {
        commentDispatchMutex.withLock {
            val pending = pendingComments.toMap()
            pendingComments.clear()
            for ((key, comment) in pending) {
                this.comments[key] = comment
                val changes = annotationChanges(key = key, comment = comment) ?: continue
                readerWebCallChainExecutor.editAnnotation(changes)
            }
        }
    }

    fun toggle(tool: ReaderAnnotationTool) {
        viewModelScope.launch {
            val color = viewState.toolColors[tool]
            toggle(annotationTool = tool, colorHex = color)
        }
    }

    private suspend fun toggle(annotationTool: ReaderAnnotationTool, colorHex: String?) {
        if (viewState.activeTool == annotationTool) {
            updateState {
                copy(activeTool = null)
            }
            readerWebCallChainExecutor.clearTool()
            return
        }
        updateAnnotationToolDrawColorAndSize(annotationTool = annotationTool, colorHex = colorHex)

    }


    private fun filterAnnotations(term: String, filter: ReaderAnnotationsFilter?) {
        if (term.isEmpty() && filter == null) {
            val snapshot = this.snapshotKeys ?: return
            this.snapshotKeys = null
            updateState {
                copy(
                    annotationSearchTerm = "",
                    annotationFilter = null,
                    sortedKeys = snapshot,
                )
            }
            return
        }

        val snapshot = this.snapshotKeys ?: viewState.sortedKeys
        val filteredKeys = filteredKeys(snapshot, term = term, filter = filter)

        if (this.snapshotKeys == null) {
            this.snapshotKeys = viewState.sortedKeys
        }
        updateState {
            copy(
                sortedKeys = filteredKeys,
                annotationSearchTerm = term,
                annotationFilter = filter
            )
        }

    }

    private fun filteredKeys(snapshot: List<String>, term: String?, filter: ReaderAnnotationsFilter?): List<String> {
        if (term == null && filter == null) {
            return snapshot
        }
        return snapshot.filter{ key ->
                val annotation = this.annotations[key] ?:return@filter false
            filter(annotation = annotation, term = term) && filter(annotation = annotation,  filter = filter)
        }
    }

    private fun filter(annotation: ReaderAnnotation, term: String?): Boolean {
        if (term == null) {
            return true
        }
        val username = defaults.getUsername()
        val displayName = defaults.getDisplayName()

        return annotation.key.lowercase() == term.lowercase() ||
                annotation.author(displayName = displayName, username = username).contains(term, ignoreCase = true) ||
                annotation.comment.contains(term, ignoreCase = true) ||
                (annotation.text ?: "").contains(term, ignoreCase = true) ||
                annotation.tags.any { it.name.contains(term, ignoreCase = true) }
    }

    private fun filter(annotation: ReaderAnnotation, filter: ReaderAnnotationsFilter?): Boolean {
        if (filter == null) {
            return true
        }
        val hasTag =
            if (filter.tags.isEmpty()) true else annotation.tags.any { filter.tags.contains(it.name) }
        val hasColor =
            if (filter.colors.isEmpty()) true else filter.colors.contains(annotation.color)
        return hasTag && hasColor
    }

    fun canUpdate(key: String, item: RItem) : Boolean {
        when(item.changeType) {
            UpdatableChangeType.sync.name -> {
                return true
            }
            UpdatableChangeType.syncResponse.name -> {
                return false
            }
            UpdatableChangeType.user.name -> {
                //no-op
            }
        }
        if (!viewState.selectedAnnotationCommentActive || viewState.selectedAnnotationKey != key) {
            return true
        }

        // Check whether the comment actually changed.
        val newComment = item.fields.where().key(FieldKeys.Item.Annotation.comment).findFirst()?.value
        val oldComment = this.annotations[key]?.comment
        return oldComment == newComment
    }

    private fun loadRawPage(): String {
        val defaultPageValue = defaultPageValue(this.documentFile.extension.lowercase())
        val pageIndexRequest = ReadDocumentDataDbRequest(
            attachmentKey = this.key,
            libraryId = this.library.identifier,
            defaultPageValue = defaultPageValue,
        )
        val pageIndex = dbWrapperMain.realmDbStorage.perform(request = pageIndexRequest)
        return pageIndex
    }

    fun loadItemAnnotations(): Pair<RItem, RealmResults<RItem>>? {
        try {
            val itemRequest =
                ReadItemDbRequest(libraryId = this.library.identifier, key = this.key)
            val item = dbWrapperMain.realmDbStorage.perform(request = itemRequest)

            val annotationsRequest = ReadAnnotationsDbRequest(
                attachmentKey = this.key,
                libraryId = this.library.identifier
            )
            val items = dbWrapperMain.realmDbStorage.perform(request = annotationsRequest)
            return item to items
        } catch (error: Exception) {
            Timber.e(error, "ReaderViewModel: can't load annotations")
            return null
        }
    }


    private fun defaultPageValue(ext: String): String {
        when(ext) {
            "epub" -> {
                return "_start"
            }
            "html", "htm" -> {
                return "0"
            }
            "pdf" -> {
                return "0"
            }
            else -> {
                return ""
            }
        }
    }

    fun loadTypeAndPage(rawPage: String): Pair<String, ReaderPage?> {
        when (this.documentFile.extension.lowercase()) {
            "epub" -> {
                return "epub" to ReaderPage.epub(cfi = rawPage)
            }
            "pdf" -> {
                return "pdf" to ReaderPage.pdf(pageIndex = rawPage.toInt())
            }
            "html", "htm" -> {
                val scrollYPercent = rawPage.toDoubleOrNull()
                if (scrollYPercent != null) {
                    return "snapshot" to ReaderPage.html(scrollYPercent = scrollYPercent)
                } else {
                    Timber.e("ReaderViewModel: incompatible lastIndexPage stored for ${this.key} - $rawPage")
                    return "snapshot" to null
                }
            }
            else -> {
                throw Error.incompatibleDocument
            }
        }
    }
    fun generateReaderInitJsonFromInitialAnnotations(items: RealmResults<RItem>): Triple<List<String>, Map<String, NewReaderAnnotation?>, JsonArray> {
        val sortedKeys = mutableListOf<String>()
        val annotations = mutableMapOf<String, NewReaderAnnotation>()
        val jsons = JsonArray()
        for (item in items) {
            val (annotation, json) = generateAnnotationJsonForReader(item) ?: continue
            jsons.add(json)
            sortedKeys.add(annotation.key)
            annotations[item.key] = annotation
            lastReaderJsonByKey[item.key] = json.contentKey()
        }
        return Triple(sortedKeys, annotations, jsons)
    }

    private fun decideFileType(): ReaderFileType {
        return when (val extension = screenFileArgs.extension.lowercase()) {
            "epub" -> {
                ReaderFileType.EPUB
            }
            "html", "htm" -> {
                ReaderFileType.HTML
            }
            "pdf" -> {
                ReaderFileType.PDF
            }
            else -> {
                throw RuntimeException("Unknown extension $extension")
            }
        }
    }

    private fun generateAnnotationJsonForReader(item: RItem): Pair<NewReaderAnnotation, JsonObject>? {
        val isCurrentFilePdf = viewState.fileType == ReaderFileType.PDF
        return if (isCurrentFilePdf) {
            item.pdfAnnotation
        } else {
            item.newReaderAnnotation
        }
    }

    //When user adds new annotation via reader it gets added to DB, which triggers this callback
    //We need to skip it's execution otherwise it will trigger unnecessary reader update, whichc already has the correct state.
    private var ignoreDbCallbackOnReaderInsertionItemKey : String? = null

    private val ignoreDbCallbackOnReaderModificationItemKeys = mutableSetOf<String>()

    private val lastReaderJsonByKey = mutableMapOf<String, String>()

    private fun JsonObject.contentKey(): String {
        val builder = StringBuilder()
        for ((name, value) in entrySet()) {
            if (name == "dateModified") {
                continue
            }
            builder.append(name).append('=').append(value).append(';')
        }
        return builder.toString()
    }

    fun update(
        changeSet: OrderedCollectionChangeSet,
        objects: RealmResults<RItem>,
        isInitial: Boolean,
    ) {
        val frozenObjects = objects.freeze()
        val deletions = changeSet.deletions
        var insertions = changeSet.insertions
        val modifications = changeSet.changes

        if (deletions.isEmpty() && insertions.isEmpty() && modifications.isEmpty()) {
            insertions = IntArray(frozenObjects.size) { it }
        }
        Timber.i("ReaderViewModel: annotations changed in database")
        var keys = (this.snapshotKeys ?: viewState.sortedKeys).toMutableList()
        var annotations = this.annotations
        var texts = this.texts
        var comments = this.comments
        var selectionDeleted = false
        var selectKey: String? = null
        var popoverWasInserted = false

        val updatedKeys = mutableListOf<String>()
        val updatedPdfAnnotations = JsonArray()
        val deletedPdfAnnotations = JsonArray()
        val insertedPdfAnnotations = JsonArray()

        for (index in modifications) {
            if (index >= keys.size) {
                Timber.w(
                    "ReaderViewModel: tried modifying index out of bounds! keys.count=${keys.size}; index=$index; deletions=$deletions; insertions=$insertions; modifications=$modifications"
                )
                continue
            }

            val key = keys[index]
            val item = objects.where().key(key).findFirst() ?: continue
            val (annotation, json) = generateAnnotationJsonForReader(item) ?: continue

            Timber.w("ReaderViewModel: update annotation $key")
            val previous = annotations.put(key, annotation)
            if (previous?.color != annotation.color) publishAnnotationColor(annotation)
            val isOwnEditEcho = ignoreDbCallbackOnReaderModificationItemKeys.remove(key)
            val isSyncResponseVersionBump = item.changeType == UpdatableChangeType.syncResponse.name
            val contentKey = json.contentKey()
            val isUnchanged = lastReaderJsonByKey.put(key, contentKey) == contentKey
            if (!isOwnEditEcho && !isSyncResponseVersionBump && !isUnchanged) {
                updatedPdfAnnotations.add(json)
            }

            if (!isSyncResponseVersionBump && !isUnchanged &&
                (annotation.type == AnnotationType.image || annotation.type == AnnotationType.ink || annotation.type == AnnotationType.text)
            ) {
                readerRequestAnnotationImageRenderEventStream.emitAsync(listOf(key))
            }

            if (canUpdate(key = key, item = item)) {
                Timber.i("ReaderViewModel: update sidebar key $key")
                updatedKeys.add(key)

                if (item.changeType == UpdatableChangeType.sync.name) {
                    Timber.i("ReaderViewModel: update comment")
                    var textCacheTuple: Pair<String, Map<TextStyle, String>>?
                    val comment: String?
                    when (annotation.type) {
                        AnnotationType.highlight, AnnotationType.underline -> {
                            textCacheTuple = annotation.text?.let {
                                it to mapOf(this.textFont to it)
                            }
                        }
                        AnnotationType.note, AnnotationType.image, AnnotationType.ink, AnnotationType.text -> {
                            textCacheTuple = null
                        }

                    }
                    texts[key] = textCacheTuple
                    when (annotation.type) {
                        AnnotationType.note, AnnotationType.highlight, AnnotationType.image, AnnotationType.underline, AnnotationType.ink -> {
                            comment = annotation.comment //TODO comment attribute conversion
                            comments[key] = comment
                        }

                        AnnotationType.text -> {
                            //no-op, text annotation has no comment
                        }
                    }
                }
            }
        }

        var shouldCancelUpdate = false

        for (index in deletions.reversed()) {
            if (index >= keys.size) {
                Timber.w(
                    "ReaderViewModel: tried removing index out of bounds! keys.count=${keys.size}; index=$index; deletions=$deletions; insertions=$insertions; modifications=$modifications"
                )
                shouldCancelUpdate = true
                break
            }

            val key = keys.removeAt(index)
            annotations[key] = null
            lastReaderJsonByKey.remove(key)
            deletedPdfAnnotations.add(key)
            Timber.i("ReaderViewModel: delete key $key")

            if (viewState.selectedAnnotationKey == key) {
                Timber.i("ReaderViewModel: deleted selected annotation")
                selectionDeleted = true
            }
        }

        if (shouldCancelUpdate) {
            return
        }

        for (index in insertions) {
            if (index > keys.size) {
                Timber.w("ReaderViewModel: tried inserting index out of bounds! keys.count=${keys.size}; index=$index; deletions=$deletions; insertions=$insertions; modifications=$modifications")
                shouldCancelUpdate = true
                break
            }

            val item = objects[index]!!

            val generatedAnnotation = generateAnnotationJsonForReader(item)
            if (generatedAnnotation == null) {
                Timber.w("ReaderViewModel: tried adding invalid annotation")
                shouldCancelUpdate = true
                break
            }
            val (annotation, json) = generatedAnnotation

            keys.add(index, item.key)
            annotations[item.key] = annotation
            lastReaderJsonByKey[item.key] = json.contentKey()
            if (viewState.annotationPopoverKey == item.key) {
                popoverWasInserted = true
            }
            Timber.i("ReaderViewModel: insert key ${item.key}")
            when (item.changeType) {
                UpdatableChangeType.user.name -> {
                    //TODO check if sidebar is visible
                    val sidebarVisible = false
                    val isNote =
                        annotation.type == AnnotationType.note
                    if (!this.sidebarEditingEnabled && (sidebarVisible || isNote)) {
                        selectKey = item.key
                        Timber.i("select new annotation")
                    }

                }

                UpdatableChangeType.sync.name, UpdatableChangeType.syncResponse.name -> {
                    insertedPdfAnnotations.add(json)
                    Timber.i("ReaderViewModel: insert annotation")
                }
            }
        }
        if (shouldCancelUpdate) {
            return
        }

        this.annotations = annotations
        this.comments = comments
        // Remove the editor layer as well as its deleted annotation body.
        val deletedKeys = deletedPdfAnnotations.map { it.asString }.toSet()
        if (viewState.readerAnnotationArgs?.selectedAnnotation?.key in deletedKeys
            || viewState.readerAnnotationMoreArgs?.selectedAnnotation?.key in deletedKeys) {
            updateState {
                copy(
                    readerAnnotationArgs = readerAnnotationArgs?.takeUnless { it.selectedAnnotation?.key in deletedKeys },
                    readerAnnotationMoreArgs = readerAnnotationMoreArgs?.takeUnless { it.selectedAnnotation?.key in deletedKeys },
                )
            }
        }

        updateState {
            if (this@ReaderViewModel.snapshotKeys == null) {
                copy(
                    sortedKeys = keys,
                    annotationsUpdatedCounter = annotationsUpdatedCounter + 1,
                )
            } else {
                this@ReaderViewModel.snapshotKeys = keys
                copy(
                    sortedKeys = filteredKeys(
                        snapshot = keys,
                        term = viewState.annotationSearchTerm,
                        filter = viewState.annotationFilter
                    ),
                    annotationsUpdatedCounter = annotationsUpdatedCounter + 1,
                )
            }
        }
        viewModelScope.launch {
            if (isInitial) {
                val rawPage = loadRawPage()
                val (type, page) = loadTypeAndPage(rawPage = rawPage)
                val (sortedKeys, annotations, json) = generateReaderInitJsonFromInitialAnnotations(
                    items = objects
                )
                val readerSettings = defaults.getReaderSettings()
                // Fitted zooms are recomputed for the current screen and margin
                val savedPdfViewState = if (page is ReaderPage.pdf) {
                    defaults.getPdfViewState(libraryId = this@ReaderViewModel.library.identifier, key = this@ReaderViewModel.key)
                        ?.takeUnless { it.isContentFit && readerSettings.fitToContent }
                } else {
                    null
                }
                val contentFitMargin = if (page is ReaderPage.pdf && readerSettings.fitToContent) {
                    readerSettings.contentMargin.fraction
                } else {
                    null
                }
                val documentData = ReaderDocumentData(
                    type = type,
                    file = this@ReaderViewModel.documentFile,
                    annotationsJson = json,
                    page = page,
                    selectedAnnotationKey = viewState.selectedAnnotationKey,
                    savedPdfViewState = savedPdfViewState,
                    readOnly = !this@ReaderViewModel.library.metadataEditable,
                    savedEpubViewState = if (type == "epub") defaults.getEpubViewState(
                        this@ReaderViewModel.library.identifier, this@ReaderViewModel.key
                    ) else null,
                    manualCrops = if (type == "pdf") defaults.getManualCrops(
                        this@ReaderViewModel.library.identifier, this@ReaderViewModel.key) else null,
                    contentFitMargin = contentFitMargin,
                    // A zoom the user chose for this document takes precedence over fitting
                    fitToContentOnOpen = savedPdfViewState == null,
                )
                readerWebCallChainExecutor.loadDocument(
                    data = documentData,
                    quickTags = floatingQuickTags(),
                    isDark = pdfReaderCurrentThemeEventStream.currentValue()!!.isDark,
                    chromeVisible = viewState.isTopBarVisible,
                )
            } else {
                var shouldIgnoreUpdate = false
                if (insertedPdfAnnotations.size() == 1) {
                    val insertedKey = (insertedPdfAnnotations[0].asJsonObject)["id"].asString
                    if (insertedKey == ignoreDbCallbackOnReaderInsertionItemKey) {
                        ignoreDbCallbackOnReaderInsertionItemKey = null
                        shouldIgnoreUpdate = true
                    }
                }
                //TODO remove later if it doesnt lead to new issues
//                if (!shouldIgnoreUpdate) {
                if (!updatedPdfAnnotations.isEmpty || !insertedPdfAnnotations.isEmpty || !deletedPdfAnnotations.isEmpty) {
                    readerWebCallChainExecutor.updateView(
                        modifications = updatedPdfAnnotations,
                        insertions = insertedPdfAnnotations,
                        deletions = deletedPdfAnnotations
                    )
                }
//                }

            }

            this@ReaderViewModel.texts = texts
            if (popoverWasInserted) {
                //TODO show popover
            }

            val key = selectKey
//            if (key != null) {
//                _select(key = key, didSelectInDocument = true)
//            } else
            if (selectionDeleted) {
                _select(key = null, didSelectInDocument = true)
            }

//        if (selectionDeleted) {
//            _select(key = null, didSelectInDocument = true)
//            updateState {
//                copy(
//                    annotationPopoverKey = null,
//                    annotationPopoverRect = null
//                )
//            }
//            //TODO show popover
//        }
            if ((this@ReaderViewModel.snapshotKeys ?: viewState.sortedKeys).isEmpty()) {
                this@ReaderViewModel.sidebarEditingEnabled = false
            }
            triggerEffect(ReaderViewEffect.ScreenRefresh)
        }

    }

    private fun startObservingItem() {
        this.item?.addChangeListener(RealmObjectChangeListener<RItem> { item, changeSet ->
            if (changeSet?.changedFields?.contains("fields") == true && !changeSet.isDeleted) {
                checkWhetherMd5Changed(item)
            }
        })
    }

    private fun startObservingAnnotationResults() {
        this.annotationItems?.addChangeListener { items, changeSet ->
            when (changeSet.state) {
                OrderedCollectionChangeSet.State.INITIAL -> {
                    update(changeSet, items, isInitial = true)
                }

                OrderedCollectionChangeSet.State.UPDATE -> {
                    update(changeSet, items, isInitial = false)
                }

                OrderedCollectionChangeSet.State.ERROR -> {
                    Timber.e(changeSet.error, "ReaderViewModel: could not load results")
                }

                else -> {
                    //no-op
                }
            }
        }
    }

    override fun onCleared() {
        // The WebView may already be disposed: persist final debounced comments
        // directly before closing the session instead of losing their last 500 ms.
        pendingCommentJob?.cancel()
        for ((key, comment) in pendingComments) {
            dbWrapperMain.realmDbStorage.perform(editItemFieldsDbRequestFactory.create(
                key = key, libraryId = this.library.identifier,
                fieldValues = mapOf(KeyBaseKeyPair(key = FieldKeys.Item.Annotation.comment, baseKey = null) to comment)))
        }
        pendingComments.clear()
        EventBus.getDefault().unregister(this)
        progressHandler.unMuteProgressToolbarForScreen()

        item?.removeAllChangeListeners()
        annotationItems?.removeAllChangeListeners()

        deinitialiseReader()
        super.onCleared()
    }

    private fun deinitialiseReader() {
        lastReadWatcher.submit(key = this.key, libraryId = this.library.identifier, date = Date())
        this.readerDirectory.deleteRecursively()
    }

    fun setupWebCallChainEventStream() {
        webCallChainEventStream.flow()
            .onEach { result ->
                process(result)
            }
            .launchIn(viewModelScope)
    }

    private suspend fun process(result: Result<ReaderWebData>) {
        if (result is Result.Failure) {
            val customException = (result.exception as? ReaderWebError)?: return
            val errorMessage = when (customException) {
                ReaderWebError.failedToInitializeWebView -> {
                    Timber.e("ReaderViewModel: Worker's JS failed to initialize")
                    context.getSafeString(Strings.retrieve_metadata_error_failed_to_initialize)
                }
            }
            //TODO process error
            return
        }
        val successValue = (result as Result.Success).value
        when (successValue) {
            ReaderWebData.rendererGone -> { onReaderRendererGone() }
            ReaderWebData.loadDocument -> {
                load()
            }

            is ReaderWebData.onSetPageLabels -> {
                updateState { copy(pdfPageCount = successValue.pageLabelsJsonArray.size()) }
            }
            is ReaderWebData.parseOutline -> {
                parseOutline(successValue.params)
                loadOutlines()
            }
            ReaderWebData.deselectSelectedAnnotation -> {
                deselectSelectedAnnotation()
            }
            is ReaderWebData.processDocumentSearchResults -> {
                readerSearchResultsEventStream.emitAsync(
                    ReaderSearchResultsData(
                        successValue.params
                    )
                )
            }
            is ReaderWebData.deleteAnnotations -> {
                val keys = successValue.params.getAsJsonArray("ids")?.mapNotNull {
                    runCatching { it.asString }.getOrNull()
                }?.filter { annotations[it] != null } ?: emptyList()
                if (viewState.selectedAnnotationKey in keys) _select(null, false)
                if (keys.isNotEmpty()) remove(keys)
            }
            is ReaderWebData.saveAnnotations -> {
                saveAnnotations(successValue.params)
            }
            is ReaderWebData.selectAnnotationFromDocument -> {
                selectAnnotationFromDocument(successValue.key, successValue.inlineTextEditing)
            }
            is ReaderWebData.setSelectedTextParams -> {
                setSelectedTextParams(successValue.params)
            }
            ReaderWebData.clearSelectedTextParams -> {
                clearSelectedTextParams()
            }
            is ReaderWebData.setHistoryState -> updateState { copy(canUndoAnnotation = successValue.canUndo, canRedoAnnotation = successValue.canRedo) }
            is ReaderWebData.setCropEditorState -> {
                val state = successValue.state
                readerWebCallChainExecutor.cropEditorAction("insets", top = cropTopInset, bottom = cropBottomInset, left = cropLeftInset, right = cropRightInset)
                updateState { copy(cropEditorPage = state["page"]?.asInt ?: 1, cropEditorCount = state["count"]?.asInt ?: 1,
                    cropEditorScope = state["scope"]?.asString ?: "all", cropEditorBusy = state["busy"]?.asBoolean ?: true) }
            }
            is ReaderWebData.setCropEditorOpen -> {
                updateState { copy(manualCropOpen = successValue.open) }
            }
            is ReaderWebData.bookmarkColorChosen -> acceptBookmarkColorChoice(successValue.params)
            is ReaderWebData.setBookmarkColorsOpen -> updateState { copy(bookmarkColorsOpen = successValue.open) }
            is ReaderWebData.setManualCrop -> {
                if (viewState.fileType == ReaderFileType.PDF) {
                    val crop = successValue.params["crop"]?.takeIf { it.isJsonObject }?.asJsonObject
                        ?.let { org.zotero.android.screens.reader.data.ReaderManualCrops.fromJson(it) }
                    if (crop != null) {
                        defaults.setManualCrops(this.library.identifier, this.key, crop)
                        val settings = defaults.getReaderSettings()
                        readerWebCallChainExecutor.documentCrops = crop
                        successValue.params["revision"]?.asLong?.let { settings.fittingRevision = it }
                        defaults.setReaderSettings(settings)
                    }
                }
            }
            is ReaderWebData.setViewState -> {
                setViewState(successValue.params)
            }
            is ReaderWebData.setViewStats -> {
                setViewStats(successValue.params)
            }
            is ReaderWebData.showUrl -> {
                showUrl(successValue.url)
            }
            ReaderWebData.toggleInterfaceVisibility -> {
                decideTopBarAndBottomBarVisibility()
            }
            ReaderWebData.onCycleEpubProgress -> cycleEpubProgress()
            ReaderWebData.onDismissReaderChrome -> setReaderChromeVisible(false)

            ReaderWebData.onEdgePageTurnTap -> {
                onDocumentUserGestureDetected()
            }

            ReaderWebData.onViewContentInitialized -> {
                val tool = viewState.activeTool
                val color = tool?.let { viewState.toolColors[it] }
                if (tool != null && color != null) {
                    updateAnnotationToolDrawColorAndSize(annotationTool = tool, colorHex = color)
                }
                if (!savedSearchTerm.isEmpty()) {
                    readerWebCallChainExecutor.search(savedSearchTerm)
                }

                updateState {
                    copy(isReaderLoading = false)
                }
                if (viewState.fileType == ReaderFileType.PDF || viewState.fileType == ReaderFileType.EPUB) {
                    org.zotero.android.screens.reader.data.ReaderLaunchTarget.from(userId, library.identifier, key)
                        ?.let(defaults::rememberReaderTarget)
                }
                readerWebCallChainExecutor.updateInterface(pdfReaderCurrentThemeEventStream.currentValue()!!.isDark)
            }

            is ReaderWebData.setReadingModeEnabled -> {
                updateState {
                    copy(readingModeEnabled = successValue.enabled, pdfToolOptionsVisible = false)
                }
                if (viewState.activeTool != null) {
                    updateState { copy(activeTool = null) }
                    viewModelScope.launch { readerWebCallChainExecutor.clearTool() }
                }
                if (successValue.enabled && !viewState.isTopBarVisible) {
                    updateState {
                        copy(isTopBarVisible = true)
                    }
                }
            }

            else -> {
                //no-op
            }
        }
    }

    fun setViewState(params: JsonObject) {
        val state = params["state"]?.asJsonObject
        if (state == null) {
            Timber.e("ReaderViewModel: invalid params - $params")
            return
        }

        if (state["readingPresentation"]?.asString in listOf("peek", "overview")) return

        val page: String

        val pageIndex = state["pageIndex"]
        val scrollPercent = state["scrollYPercent"]
        if (pageIndex != null && pageIndex.isJsonPrimitive) {
            page = pageIndex.asString
        } else if (scrollPercent != null && scrollPercent.isJsonPrimitive) {
            page = "${scrollPercent.asDouble.rounded(1)}"
        } else if (state["cfi"]?.asString != null) {
            page = state["cfi"].asString
        } else {
            return
        }

        lastReadWatcher.submitAfterDelay(
            key = this.key,
            libraryId = this.library.identifier,
            date = Date()
        )

        if (viewState.fileType == ReaderFileType.PDF) {
            triggerEffect(
                ReaderViewEffect.OnPageChanged(page.toInt())
            )
            storePdfViewState(pageIndex = page.toInt(), state = state)
        }

        if (viewState.fileType == ReaderFileType.EPUB) {
            org.zotero.android.screens.reader.data.ReaderEpubViewState.fromJson(state)?.let {
                defaults.setEpubViewState(this.library.identifier, this.key, it)
            }
        }

        val request = StorePageForItemDbRequest(key = this.key, libraryId = this.library.identifier, page = page)

        viewModelScope.launch {
            perform(
                dbWrapper = dbWrapperMain,
                request = request
            ).ifFailure {
                Timber.e(it, "ReaderViewModel: can't store page")
                return@launch
            }
        }
    }

    private fun storePdfViewState(pageIndex: Int, state: JsonObject) {
        fun JsonObject.doubleOrNull(key: String): Double? =
            this[key]?.takeIf { it.isJsonPrimitive && it.asJsonPrimitive.isNumber }?.asDouble
        state["pageFitMode"]?.takeIf { it.isJsonPrimitive }?.asString?.let { mode ->
            if (mode in listOf("none", "content", "width", "height")
                && state["pageFitRevision"]?.asLong == defaults.getReaderSettings().fittingRevision) {
                val settings = defaults.getReaderSettings()
                settings.setPageFitMode(mode)
                defaults.setReaderSettings(settings)
            }
        }
        // A named scale such as "page-width" means the user hasn't zoomed,
        // so let the document open with the default or fitted zoom instead
        val scale = state.doubleOrNull("scale")
        val pdfViewState = scale?.let {
            ReaderPdfViewState(
                pageIndex = pageIndex,
                scale = it,
                top = state.doubleOrNull("top"),
                left = state.doubleOrNull("left"),
                isContentFit = state["contentFitted"]?.takeIf { it.isJsonPrimitive }?.asBoolean == true,
            )
        }
        defaults.setPdfViewState(libraryId = this.library.identifier, key = this.key, state = pdfViewState)
    }

    private fun setViewStats(params: JsonObject) {
        params["stats"]?.takeIf { it.isJsonObject }?.asJsonObject?.get("textScale")
            ?.takeIf { it.isJsonPrimitive && it.asJsonPrimitive.isNumber }?.asFloat
            ?.takeIf { it.isFinite() && it in 0.6f..1.8f }?.let { scale ->
                val settings = defaults.getReaderSettings()
                if (kotlin.math.abs(settings.effectiveTextScale() - scale) > 0.001f) {
                    settings.textScale = scale
                    defaults.setReaderSettings(settings)
                }
            }
        restartDisableForceScreenOnTimer()

        val stats = params["stats"]?.takeIf { it.isJsonObject }?.asJsonObject
        fun JsonObject.intOrNull(key: String): Int? =
            this[key]?.takeIf { it.isJsonPrimitive }?.asInt
        fun JsonObject.stringOrNull(key: String): String? =
            this[key]?.takeIf { it.isJsonPrimitive }?.asString
        fun JsonObject.boolOrNull(key: String): Boolean? =
            this[key]?.takeIf { it.isJsonPrimitive }?.asBoolean

        val pageIndex = stats?.intOrNull("pageIndex")
        val pagesCount = stats?.intOrNull("pagesCount")
        val pageLabel = stats?.stringOrNull("pageLabel")
        val usePhysicalPageNumbers = stats?.boolOrNull("usePhysicalPageNumbers") ?: false
        val canNavigateBack = stats?.boolOrNull("canNavigateBack") ?: false
        val canNavigateForward = stats?.boolOrNull("canNavigateForward") ?: false

        if (viewState.canNavigateBack != canNavigateBack || viewState.canNavigateForward != canNavigateForward) {
            updateState { copy(canNavigateBack = canNavigateBack, canNavigateForward = canNavigateForward) }
        }

        // Hide the indicator unless we have what we need to build it: a page
        // (label, or 1-based index) and a percentage (index over total pages).
        val pageProgress = if (pageIndex != null && pagesCount != null && pagesCount > 0) {
            val page = if (!pageLabel.isNullOrBlank()) pageLabel else (pageIndex + 1).toString()
            val prefix = context.getString(
                if (usePhysicalPageNumbers) Strings.page else Strings.location
            )
            val percent = (pageIndex.toDouble() / pagesCount * 100).roundToInt()
            "$prefix $page ($percent%)"
        } else {
            null
        }

        val position = pageProgress?.substringBefore(" (")
        val percent = if(pageIndex != null && pagesCount != null && pagesCount > 0) "${(pageIndex.toDouble()/pagesCount*100).roundToInt()}%" else null
        val progressMode = defaults.getReaderSettings().effectiveProgressMode()
        val epubMarkers = stats?.get("epubProgressMarkers")?.takeIf { it.isJsonArray }?.asJsonArray?.mapNotNull { entry ->
            val marker = entry.takeIf { it.isJsonObject }?.asJsonObject ?: return@mapNotNull null
            val kind = marker.stringOrNull("kind")?.takeIf { it == "chapter" || it == "bookmark" } ?: return@mapNotNull null
            val locator = marker.stringOrNull("locator")?.takeIf { it.isNotBlank() } ?: return@mapNotNull null
            val id = marker.stringOrNull("id")?.takeIf { it.isNotBlank() } ?: return@mapNotNull null
            val fraction = marker.get("fraction")?.takeIf { it.isJsonPrimitive }?.asFloat
                ?.takeIf { it.isFinite() }?.coerceIn(0f, 1f) ?: return@mapNotNull null
            org.zotero.android.screens.reader.data.EpubProgressMarker(kind, locator, marker.stringOrNull("title").orEmpty(), fraction, marker.stringOrNull("color"),
                id, marker.stringOrNull("parentId"), marker.stringOrNull("rootId"), marker.get("depth")?.asInt?.coerceAtLeast(0) ?: 0,
                marker.get("pageIndex")?.takeIf { it.isJsonPrimitive }?.asInt?.takeIf { it >= 0 })
        }
        val screenPageIndex = stats?.get("epubScreenPageIndex")?.asInt
        val screenPageCount = stats?.get("epubScreenPageCount")?.asInt
        val epubPageChanged = (viewState.fileType == ReaderFileType.EPUB || viewState.readingModeEnabled) &&
            (pageIndex != viewState.epubPageIndex || pagesCount != viewState.epubPageCount ||
                screenPageIndex != viewState.epubScreenPageIndex || screenPageCount != viewState.epubScreenPageCount)
        if (viewState.pageProgress != pageProgress || viewState.progressMode != progressMode ||
            epubPageChanged || epubMarkers != null) {
            updateState { copy(pageProgress = pageProgress, progressPosition = position, progressPercent = percent,
                progressMode = progressMode, epubPageIndex = pageIndex, epubPageCount = pagesCount,
                epubProgressMarkers = epubMarkers ?: epubProgressMarkers,
                epubScreenPageIndex = screenPageIndex, epubScreenPageCount = screenPageCount) }
        }
    }

    private fun setSelectedTextParams(params: JsonObject) {
        val text = params["annotation"]
            ?.takeIf { it.isJsonObject }
            ?.asJsonObject
            ?.get("text")
            ?.takeIf { it.isJsonPrimitive }
            ?.asString
            ?.takeIf { it.isNotBlank() }

        this.selectedTextParams = params.takeIf { text != null }
        updateState {
            copy(selectedText = text)
        }
        readerWebView?.invalidateSelectionActionMode()
    }

    private fun clearSelectedTextParams() {
        this.selectedTextParams = null
        updateState {
            copy(selectedText = null)
        }
        readerWebView?.invalidateSelectionActionMode()
    }

    private fun copySelectedTextToClipboard(): Boolean {
        val text = viewState.selectedText ?: return false
        val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        clipboard.setPrimaryClip(ClipData.newPlainText("Copied Text", text))
        return true
    }

    fun load() {
        try {

            this.annotations = mutableMapOf()
            this.comments = mutableMapOf()

            this.snapshotKeys = null
            updateState {
                copy(
                    sortedKeys = emptyList()
                )
            }

            val (item, annotationItems) = loadItemAnnotations() ?: return

            if (checkWhetherMd5Changed(item)) {
                return
            }

            this.item?.removeAllChangeListeners()
            this.item = item
            startObservingItem()

            this.annotationItems?.removeAllChangeListeners()
            this.annotationItems = annotationItems
            startObservingAnnotationResults()

            lastReadWatcher.submit(key = this.key, libraryId = this.library.identifier, date = Date())
        } catch (e: Exception) {
            Timber.e(e, "ReaderViewModel: could not load document")
        }
    }


    fun checkWhetherMd5Changed(item: RItem): Boolean {
        val md5 = FileHelper.cachedMD5(this.originalFile)
        if (md5 == null || item.backendMd5.isEmpty() || item.backendMd5 == md5) {
            return false
        }
        //TODO show document changed alert
        return true
    }

    fun hidePdfSearch() {
        updateState {
            copy(
                showPdfSearch = false
            )
        }
    }
    fun togglePdfSearch() {
        updateState {
            copy(showPdfSearch = !showPdfSearch)
        }

    }

    fun toggleSideBar() {
        val newShowSideBarState = !viewState.showSideBar
        updateState {
            copy(showSideBar = newShowSideBarState)
        }
        val selectedAnnotationKey = viewState.selectedAnnotationKey
        if (newShowSideBarState && selectedAnnotationKey != null) {
            val index = displayedSortedKeys().indexOf(selectedAnnotationKey)
            if (index != -1) {
                triggerEffect(
                    ReaderViewEffect.ScrollSideBar(index)
                )
            }
        }
    }

    fun undoAnnotation() {
        if (viewState.canUndoAnnotation && !viewState.isReaderLoading) viewModelScope.launch { flushPendingComment(); readerWebCallChainExecutor.undoAnnotation() }
    }

    fun redoAnnotation() {
        if (viewState.canRedoAnnotation && !viewState.isReaderLoading) viewModelScope.launch { flushPendingComment(); readerWebCallChainExecutor.redoAnnotation() }
    }

    fun toggleToolbarButton() {
        updateState { copy(showCreationToolbar = !showCreationToolbar, pdfToolOptionsVisible = false, activeTool = null) }
        // Opening chrome must leave both native and web tool ownership in
        // pointer mode; choosing a drawing tool is always an explicit action.
        viewModelScope.launch { readerWebCallChainExecutor.clearTool() }
    }

    fun annotation(key: String): ReaderAnnotation? {
        return this.annotations[key]
    }

    fun displayedSortedKeys(): List<String> {
        return viewState.sortedKeys.filter { key ->
            if (viewState.bookmarksOnly && annotation(key)?.isReaderBookmark() != true) return@filter false
            if (!viewState.readingModeEnabled || viewState.activeTool in listOf(ReaderAnnotationTool.ink,
                ReaderAnnotationTool.eraser, ReaderAnnotationTool.text, ReaderAnnotationTool.image)) return@filter true
            when (annotation(key)?.type) {
                AnnotationType.highlight, AnnotationType.underline, AnnotationType.note -> true
                else -> false
            }
        }
    }

    fun cycleEpubProgress() {
        val modes = listOf("both", "hidden", "position", "percent")
        val settings = defaults.getReaderSettings()
        val mode = modes[(modes.indexOf(settings.effectiveProgressMode()) + 1) % modes.size]
        settings.epubProgressMode = mode; defaults.setReaderSettings(settings)
        updateState { copy(progressMode = mode) }
    }
    fun cropAction(action: String, scope: String? = null) = readerWebCallChainExecutor.cropEditorAction(action, scope)
    private var cropTopInset = 0.0
    private var cropBottomInset = 12.0
    private var cropLeftInset = 0.0
    private var cropRightInset = 0.0
    fun cropInsets(top: Double, bottom: Double, left: Double = 0.0, right: Double = 0.0) {
        cropTopInset = top
        cropBottomInset = bottom
        cropLeftInset = left; cropRightInset = right
        readerWebCallChainExecutor.cropEditorAction("insets", top = top, bottom = bottom, left = left, right = right)
    }
    fun canDeleteBookmark(annotation: ReaderAnnotation): Boolean = annotation.isReaderBookmark() &&
        annotation.editability(userId, library) == org.zotero.android.pdf.data.AnnotationEditability.editable
    fun deleteBookmark(key: String) {
        val bookmark = annotation(key) ?: return
        if (canDeleteBookmark(bookmark)) removeAnnotation(key)
    }
    private var annotationFocusJob: kotlinx.coroutines.Job? = null
    private var annotationViewportWaiter: kotlinx.coroutines.CompletableDeferred<Unit>? = null

    fun onReaderViewportChanged() {
        annotationViewportWaiter?.complete(Unit)
    }

    fun focusAnnotation(key: String) {
        if (annotation(key) == null) return
        annotationFocusJob?.cancel()
        val resize = if (viewState.showSideBar && isTablet && viewState.fileType != ReaderFileType.EPUB)
            kotlinx.coroutines.CompletableDeferred<Unit>() else null
        annotationViewportWaiter = resize
        updateState { copy(isTopBarVisible = false, showSideBar = false, showCreationToolbar = false,
            selectedAnnotationKey = null, readerAnnotationArgs = null, readerAnnotationMoreArgs = null) }
        previousSidebarVisibilityState = false
        annotationFocusJob = viewModelScope.launch {
            try {
                if (resize != null) kotlinx.coroutines.withTimeoutOrNull(600) { resize.await() }
                readerWebCallChainExecutor.focusAnnotation(key)
            } finally {
                if (annotationViewportWaiter === resize) annotationViewportWaiter = null
            }
        }
    }

    fun toggleBookmarksOnly() {
        updateState { copy(bookmarksOnly = !bookmarksOnly) }
    }

    fun cancelManualCrop() {
        viewModelScope.launch { readerWebCallChainExecutor.cancelManualCrop() }
    }

    fun onCommentFocusFieldChange(annotationKey: String) {
        viewModelScope.launch {
            val annotation =
                annotation(annotationKey)
                    ?: return@launch
            selectAnnotationFromDocument(key = annotationKey)

            updateState {
                copy(
                    commentFocusKey = annotationKey,
                    commentFocusText = annotation.comment
                )
            }
        }
    }

    fun onCommentTextChange(annotationKey: String, comment: String) {
        updateState {
            copy(commentFocusText = comment)
        }
        pendingComments[annotationKey] = comment
        pendingCommentJob?.cancel()
        pendingCommentJob = viewModelScope.launch {
            delay(500)
            flushPendingComment()
        }
    }

    private fun searchAnnotations(term: String) {
        val trimmedTerm = term.trim().trim { it == '\n' }
        filterAnnotations(term = trimmedTerm, filter = viewState.annotationFilter)
    }

    fun onAnnotationSearch(text: String) {
        updateState {
            copy(annotationSearchTerm = text)
        }
        onAnnotationSearchStateFlow.tryEmit(text)
    }

    private fun setupAnnotationSearchStateFlow() {
        onAnnotationSearchStateFlow
            .drop(1)
            .debounce(150)
            .map { text ->
                searchAnnotations(text)
            }
            .launchIn(viewModelScope)
    }

    fun onTagsClicked(annotation: ReaderAnnotation) {
        viewModelScope.launch {
            selectAnnotationFromDocument(key = annotation.key)

            val selected = annotation.tags.map { it.name }.toSet()

            this@ReaderViewModel.annotationEditReaderKey = annotation.key

            ScreenArguments.tagPickerArgs = TagPickerArgs(
                libraryId = this@ReaderViewModel.library.identifier,
                selectedTags = selected,
                tags = emptyList(),
                callPoint = TagPickerResult.CallPoint.ReaderScreen,
                documentKey = this@ReaderViewModel.key,
            )

            triggerEffect(ReaderViewEffect.NavigateToTagPickerScreen)
        }

    }

    fun selectAnnotation(key: String) {
        viewModelScope.launch {
            if (!this@ReaderViewModel.sidebarEditingEnabled) {
                if (key == viewState.selectedAnnotationKey) selectInDocument(key, centerInDocument = true)
                else { setCommentActive(true); _select(key = key, didSelectInDocument = false) }
            }
        }
    }

    fun setSidebarSliderSelectedOption(option: ReaderSliderOptions) {
        updateState {
            copy(sidebarSliderSelectedOption = option)
        }
    }

    fun showFilterPopup() {
        val colors = mutableSetOf<String>()
        val tags = mutableSetOf<Tag>()

        val processAnnotation: (ReaderAnnotation) -> Unit = { annotation ->
            colors.add(annotation.color)
            for (tag in annotation.tags) {
                tags.add(tag)
            }
        }

        for (annotation in this.annotations.values) {
            processAnnotation(annotation!!)
        }

        val sortedTags = tags.sortedWith { lTag, rTag ->
            if (lTag.color.isEmpty() == rTag.color.isEmpty()) {
                return@sortedWith lTag.name.compareTo(other = rTag.name, ignoreCase = true)
            }
            if (!lTag.color.isEmpty() && rTag.color.isEmpty()) {
                return@sortedWith 1
            }
            -1
        }

        val sortedColors = mutableListOf<String>()
        AnnotationsConfig.allColors.forEach { color ->
            if (colors.contains(color)) {
                sortedColors.add(color)
            }
        }

        val args = ReaderFilterArgs(
            libraryId = this.library.identifier,
            documentKey = this.key,
            filter = viewState.annotationFilter,
            availableColors = sortedColors,
            availableTags = sortedTags
        )

        ScreenArguments.readerFilterArgs = args
        if (isTablet) {
            triggerEffect(ReaderViewEffect.ShowPdfFilters)
        } else {
            updateState {
                copy(readerFilterArgs = args)
            }
        }

    }

    fun annotationFilterColors(): List<String> = AnnotationsConfig.allColors

    fun toggleAnnotationFilterColor(color: String) {
        set(ReaderQuickControlActions.toggleColor(viewState.annotationFilter, color))
    }

    fun showAnnotationTagFilter() {
        val tags = annotations.values.filterNotNull().flatMap { it.tags }.distinctBy { it.name }
            .sortedBy { it.name.lowercase() }
        ScreenArguments.tagPickerArgs = TagPickerArgs(
            libraryId = library.identifier,
            selectedTags = viewState.annotationFilter?.tags ?: emptySet(),
            tags = tags,
            callPoint = TagPickerResult.CallPoint.ReaderSidebarFilter,
            documentKey = this.key,
        )
        triggerEffect(ReaderViewEffect.NavigateToTagPickerScreen)
    }

    fun onOutlineSearch(search: String) {
        if (search == viewState.outlineSearchTerm) {
            return
        }
        updateState {
            copy(outlineSearchTerm = search)
        }
        onOutlineSearchStateFlow.tryEmit(search)
    }

    private fun searchOutlines(search: String) {
        createSnapshot(search = search)
    }

    private fun setupOutlineSearchStateFlow() {
        onOutlineSearchStateFlow
            .drop(1)
            .debounce(150)
            .map { text ->
                searchOutlines(text)
            }
            .launchIn(viewModelScope)
    }

    fun onOutlineItemTapped(outline: ReaderWrapperOutline) {
        viewModelScope.launch {
            if (!outline.isActive || outline.location.isEmpty()) {
                return@launch
            }
            if (viewState.fileType == ReaderFileType.PDF) {
                navigatePdfOutline(outline.location)
                return@launch
            }
            focus(location = outline.location)
            if (!isTablet) {
                toggleSideBar()
            }
        }
    }

    private suspend fun selectAndFocusAnnotationInDocument(centerInDocument: Boolean = true) {
        val selectedKey = viewState.selectedAnnotationKey
        val annotation = selectedKey?.let { annotation(it) }
        if (annotation != null) {
            val location = viewState.focusDocumentLocationAnnotationKey
            if (location != null && centerInDocument) {
                focus(selectedKey)
            } else if (annotation.type != AnnotationType.ink
                || viewState.activeTool != ReaderAnnotationTool.ink
            ) {
                select(selectedKey, centerInDocument = centerInDocument)
            }
        } else {
            select(null, centerInDocument = centerInDocument)
        }
    }

    private suspend fun select(
        annotationKey: String?,
        centerInDocument: Boolean = true,
    ) {
        if (annotationKey != null) {
            selectInDocument(annotationKey, centerInDocument)
        } else {
            //TODO may need to check whether some annotation is actually selected in reader
            //Otherwise might lead to callback loop
            readerWebCallChainExecutor.deselectText()
        }
    }


    fun onOutlineItemChevronTapped(outline: ReaderWrapperOutline) {
        val expandedNodes = viewState.outlineExpandedNodes
        val newState = if (expandedNodes.contains(outline.id)) {
            expandedNodes - outline.id
        } else {
            expandedNodes + outline.id
        }
        updateState {
            copy(outlineExpandedNodes = newState)
        }
    }

    fun onMoreOptionsForItemClicked(key: String) {
        val selectedAnnotation = annotation(key) ?: return
        annotationEditReaderKey = key

        val args = ReaderAnnotationMoreArgs(
            selectedAnnotation = selectedAnnotation,
            library = this.library,
        )
        ScreenArguments.readerAnnotationMoreArgs = args
        if (isTablet) {
            triggerEffect(ReaderViewEffect.ShowReaderAnnotationMore)
        } else {
            updateState {
                copy(readerAnnotationMoreArgs = args)
            }
        }
    }

    fun hidePdfAnnotationMoreView() {
        updateState {
            copy(
                readerAnnotationMoreArgs = null
            )
        }
    }

    private fun set(
        type: AnnotationType,
        color: String,
        fontSize: Float,
        lineWidth: Float,
        pageLabel: String,
        text: String,
        key: String
    ) {
        val annotation = this.annotations[key]
        if (annotation != null && annotation.type == type && annotation.pageLabel == pageLabel
            && (annotation.text ?: "") == text
        ) {
            editAnnotation(key = key, color = color, fontSize = fontSize, lineWidth = lineWidth)
            return
        }

        val values = mapOf(
            KeyBaseKeyPair(
                key = FieldKeys.Item.Annotation.type,
                baseKey = null
            ) to type.name,
            KeyBaseKeyPair(
                key = FieldKeys.Item.Annotation.pageLabel,
                baseKey = null
            ) to pageLabel,
            KeyBaseKeyPair(key = FieldKeys.Item.Annotation.text, baseKey = null) to text,
            KeyBaseKeyPair(key = FieldKeys.Item.Annotation.color, baseKey = null) to color,
            KeyBaseKeyPair(
                key = FieldKeys.Item.Annotation.Position.lineWidth,
                baseKey = FieldKeys.Item.Annotation.position
            ) to "${lineWidth.rounded(3)}",
            KeyBaseKeyPair(
                key = FieldKeys.Item.Annotation.Position.fontSize,
                baseKey = FieldKeys.Item.Annotation.position
            ) to "${fontSize.rounded(3)}",

        )
        val request = editItemFieldsDbRequestFactory.create(
            key = key,
            libraryId = this.library.identifier,
            fieldValues = values,
        )

        viewModelScope.launch {
            perform(
                dbWrapper = dbWrapperMain,
                request = request
            ).ifFailure {
                Timber.e(it, "ReaderViewModel: can't set color $key")
                updateState {
                    copy(error = Error.cantUpdateAnnotation)
                }
                return@launch
            }
        }
    }

    private fun removeAnnotation(key: String) {
        //TODO hide popover
        viewModelScope.launch {
            readerWebCallChainExecutor.deleteAnnotations(listOf(key))
        }
    }

    private fun remove(keys: List<String>) {
        if(keys.isEmpty()) { return }
        pendingComments.keys.removeAll(keys.toSet())

        val request = MarkObjectsAsDeletedDbRequest(clazz = RItem::class, keys = keys, libraryId = this.library.identifier)

        viewModelScope.launch {
            perform(
                dbWrapper = dbWrapperMain,
                request = request
            ).ifFailure {
                Timber.e(it, "ReaderViewModel: can't remove annotations $keys")
                return@launch
            }
        }
    }

    fun togglePdfTool(tool: ReaderAnnotationTool) {
        updateState { copy(pdfToolOptionsVisible = if (activeTool == tool) false
            else if (tool == ReaderAnnotationTool.eraser) true else pdfToolOptionsVisible) }
        toggle(tool)
    }

    fun togglePdfToolOptions() {
        updateState { copy(pdfToolOptionsVisible = !pdfToolOptionsVisible) }
    }

    fun setPdfToolColor(hex: String) {
        val tool = viewState.activeTool
        if (tool == null) {
            if (hex !in AnnotationsConfig.allColors) return
            val settings = defaults.getReaderSettings()
            defaults.setReaderSettings(settings.copy(neutralHighlightColor = hex))
            updateState { copy(neutralHighlightColor = hex) }
            readerWebCallChainExecutor.setReaderHighlightColor(hex)
        } else {
            viewModelScope.launch { setToolOptions(hex, null, tool) }
        }
    }

    fun setPdfToolSize(size: Float) {
        val tool = viewState.activeTool ?: return
        if (!size.isFinite()) return
        val bounded = size.coerceIn(if (tool == ReaderAnnotationTool.text) 6f else .5f,
            if (tool == ReaderAnnotationTool.text) 72f else 25f)
        viewModelScope.launch { setToolOptions(viewState.toolColors[tool], if (tool == ReaderAnnotationTool.ink) snapInkWidth(bounded) else bounded, tool) }
    }

    fun setPdfEraserMode(mode: String) {
        if (mode !in setOf("area", "stroke")) return
        defaults.setActiveEraserMode(mode)
        updateState { copy(eraserMode = mode) }
        applyDeviceProfile(org.zotero.android.ereader.DeviceProfileStore.state.value)
        if (viewState.activeTool == ReaderAnnotationTool.eraser) viewModelScope.launch {
            updateAnnotationToolDrawColorAndSize(ReaderAnnotationTool.eraser)
        }
    }

    fun showToolOptions() {
        val tool = viewState.activeTool ?: return
        val colorHex = viewState.toolColors[tool]

        val args = ReaderColorPickerArgs(
            tool = tool,
            colorHex = colorHex,
        )
        ScreenArguments.readerColorPickerArgs = args
        if (isTablet) {
            triggerEffect(ReaderViewEffect.ShowReaderColorPicker)
        } else {
            updateState {
                copy(readerColorPickerArgs = args)
            }
        }
    }

    private suspend fun setToolOptions(hex: String?, size: Float?, tool: ReaderAnnotationTool) {
        if (hex != null) {
            when (tool) {
                ReaderAnnotationTool.highlight -> {
                    defaults.setHighlightColorHex(hex)
                }
                ReaderAnnotationTool.note -> {
                    defaults.setNoteColorHex(hex)
                }
                ReaderAnnotationTool.image -> {
                    defaults.setSquareColorHex(hex)
                }
                ReaderAnnotationTool.ink -> {
                    defaults.setInkColorHex(hex)
                }
                ReaderAnnotationTool.text -> {
                    defaults.setTextColorHex(hex)
                }
                ReaderAnnotationTool.underline -> {
                    defaults.setUnderlineColorHex(hex)
                }

                ReaderAnnotationTool.eraser -> {
                    //no-op
                }
            }
        }
        if (size != null) {
            when (tool) {
                ReaderAnnotationTool.eraser -> {
                    defaults.setActiveEraserSize(size)
                }
                ReaderAnnotationTool.ink -> {
                    defaults.setActiveLineWidth(size)
                }
                ReaderAnnotationTool.text -> {
                    defaults.setActiveFontSize(size)
                }
                else -> {
                    //no-op
                }
            }
        }
        if (hex != null) {
            updateState {
                copy(toolColors = viewState.toolColors + (tool to hex))
            }
        }
        if (size != null) {
            when (tool) {
                ReaderAnnotationTool.ink -> {
                    this.activeLineWidth = size
                }
                ReaderAnnotationTool.eraser -> {
                    this.activeEraserSize = size
                }
                ReaderAnnotationTool.text -> {
                    this.activeFontSize = size
                }
                else -> {
                    //no-op
                }
            }
        }
        updateState { copy(inkWidth = activeLineWidth, eraserSize = activeEraserSize, textFontSize = activeFontSize) }
        applyDeviceProfile(org.zotero.android.ereader.DeviceProfileStore.state.value)
        updateAnnotationToolDrawColorAndSize(annotationTool = tool, colorHex = hex ?: viewState.toolColors[tool])
    }

    fun trimReaderMemory() {
        ReaderMemoryPressure.notifyPressure()
        readerWebCallChainExecutor.trimReaderMemory()
    }

    fun syncAnnotationToolbarMode(open: Boolean) {
        readerWebView?.evaluateJavascript("window.setAnnotationToolbarOpen?.($open);", null)
    }

    fun setHardwareEraser(active: Boolean, held: Boolean, fromMotion: Boolean = false) {
        val source = if (fromMotion) "native" else "key"
        readerWebView?.evaluateJavascript("window.setPenEraser?.($active, '$source', $held);", null)
    }
    fun applyDeviceProfile(profile: org.zotero.android.ereader.DeviceProfile) {
        val effective = profile.copy(eraserSize = activeEraserSize, eraserMode = defaults.getActiveEraserMode(),
            inkColor = defaults.getInkColorHex(), inkSize = defaults.getActiveLineWidth())
        val payload = com.google.gson.Gson().toJsonTree(effective).asJsonObject
        val memory = context.getSystemService(Context.ACTIVITY_SERVICE) as? android.app.ActivityManager
        payload.addProperty("lowMemory", memory?.isLowRamDevice == true)
        payload.addProperty("memoryClassMb", memory?.memoryClass ?: 0)
        readerWebView?.evaluateJavascript("window.setDeviceProfile?.($payload);", null)
    }
    private suspend fun updateAnnotationToolDrawColorAndSize(
        annotationTool: ReaderAnnotationTool,
        colorHex: String? = null
    ) {
        // Keep detected pen ownership when changing size/color/tool (upstream 63a4be89).

        when (annotationTool) {
            ReaderAnnotationTool.ink -> {
                readerWebCallChainExecutor.setTool(
                    toolName = "ink",
                    colorHex = colorHex!!,
                    size = this.activeLineWidth
                )
            }

            ReaderAnnotationTool.text -> {
                readerWebCallChainExecutor.setTool(
                    toolName = "text",
                    colorHex = colorHex!!,
                    size = this.activeFontSize
                )
            }

            ReaderAnnotationTool.highlight -> {
                readerWebCallChainExecutor.setTool(
                    toolName = "highlight",
                    colorHex = colorHex!!,
                )
            }

            ReaderAnnotationTool.note -> {
                readerWebCallChainExecutor.setTool(
                    toolName = "note",
                    colorHex = colorHex!!,
                )
            }

            ReaderAnnotationTool.image -> {
                readerWebCallChainExecutor.setTool(
                    toolName = "image",
                    colorHex = colorHex!!,
                )
            }

            ReaderAnnotationTool.underline -> {
                readerWebCallChainExecutor.setTool(
                    toolName = "underline",
                    colorHex = colorHex!!,
                )
            }

            ReaderAnnotationTool.eraser -> {
                readerWebCallChainExecutor.setTool(
                    toolName = "eraser",
                    size = this.activeEraserSize,
                    eraserMode = viewState.eraserMode
                )
            }
        }
        _select(key = null, didSelectInDocument = true)
        updateState {
            copy(activeTool = annotationTool)
        }
        triggerEffect(ReaderViewEffect.ScreenRefresh)
    }



    private fun publishAnnotationColor(annotation: ReaderAnnotation) {
        fun ReaderAnnotationArgs.matches() = documentKey == this@ReaderViewModel.key && library.identifier == this@ReaderViewModel.library.identifier &&
            selectedAnnotation?.key == annotation.key

        runCatching { ScreenArguments.readerAnnotationArgs }.getOrNull()?.takeIf { it.matches() }?.let {
            ScreenArguments.readerAnnotationArgs = it.copy(selectedAnnotation = annotation)
        }
        viewState.readerAnnotationArgs?.takeIf { it.matches() }?.let {
            updateState { copy(readerAnnotationArgs = it.copy(selectedAnnotation = annotation)) }
        }
        EventBus.getDefault().post(org.zotero.android.screens.reader.annotation.data.ReaderAnnotationColorCommitted(
            library.identifier, key, annotation.key, annotation.color))
    }

    private fun openAnnotationDialog(suppressPopup: Boolean = false) {
        val showAnnotationPopup = !suppressPopup && !viewState.showSideBar && viewState.selectedAnnotationKey != null
        if (showAnnotationPopup) {
            annotationEditReaderKey = viewState.selectedAnnotationKey
            val selectedAnnotation = annotationEditReaderKey?.let { this.annotations[it] }
            val readerAnnotationArgs = ReaderAnnotationArgs(
                documentKey = this.key,
                selectedAnnotation = selectedAnnotation,
                library = this.library,
                canEdit = selectedAnnotation?.editability(userId, library) == org.zotero.android.pdf.data.AnnotationEditability.editable,
            )
            ScreenArguments.readerAnnotationArgs = readerAnnotationArgs
            if (!isTablet) {
                updateState {
                    copy(readerAnnotationArgs = readerAnnotationArgs)
                }
            }
        }

        val index = displayedSortedKeys().indexOf(viewState.selectedAnnotationKey)
        triggerEffect(
            ReaderViewEffect.ShowPdfAnnotationAndUpdateAnnotationsList(
                index,
                showAnnotationPopup
            )
        )
    }


    fun hideAnnotationView() {
//        clearSelectedAnnotations()
        updateState {
            copy(
                readerAnnotationArgs = null
            )
        }
    }

    private fun setColor(color: String, key: String) {
        editAnnotation(key = key, color = color)
    }

    private fun editAnnotation(
        key: String,
        color: String? = null,
        fontSize: Float? = null,
        lineWidth: Float? = null,
        comment: String? = null,
    ) {
        val changes = annotationChanges(
            key = key,
            color = color,
            fontSize = fontSize,
            lineWidth = lineWidth,
            comment = comment,
        ) ?: return

        viewModelScope.launch {
            readerWebCallChainExecutor.editAnnotation(changes)
        }
    }

    private fun annotationChanges(
        key: String,
        color: String? = null,
        fontSize: Float? = null,
        lineWidth: Float? = null,
        comment: String? = null,
    ): JsonObject? {
        val annotation = this.annotations[key]
        if (annotation == null) {
            Timber.w("ReaderViewModel: can't edit unknown annotation $key")
            return null
        }

        val changes = JsonObject()
        if (color != null) {
            val hex = if (color.startsWith("#")) color else "#$color"
            if (!hex.equals(annotation.displayColor, ignoreCase = true)) {
                changes.addProperty("color", hex)
            }
        }

        if (comment != null && comment != annotation.comment) {
            changes.addProperty("comment", comment)
        }

        val position = JsonObject()
        if (fontSize != null && annotation.type == AnnotationType.text
            && fontSize.rounded(3) != (annotation.fontSize ?: 0f).rounded(3)
        ) {
            position.addProperty("fontSize", fontSize.rounded(3))
        }
        if (lineWidth != null && annotation.type == AnnotationType.ink
            && lineWidth.rounded(3) != (annotation.lineWidth ?: 0f).rounded(3)
        ) {
            position.addProperty("width", lineWidth.rounded(3))
        }
        if (position.size() > 0) {
            changes.add("position", position)
            changes.addProperty("sortIndex", annotation.sortIndex)
        }

        if (changes.size() == 0) {
            return null
        }
        changes.addProperty("id", key)
        return changes
    }

    private var previousSidebarVisibilityState = false

    private fun decideTopBarAndBottomBarVisibility() {
        setReaderChromeVisible(!viewState.isTopBarVisible)
    }

    private fun setReaderChromeVisible(visible: Boolean) {
        if (viewState.manualCropOpen && visible) return
        if (visible == viewState.isTopBarVisible) return
        if (!visible) previousSidebarVisibilityState = viewState.showSideBar
        updateState {
            copy(isTopBarVisible = visible, showSideBar = visible && previousSidebarVisibilityState)
        }
    }

    fun syncReaderChromeVisibility() {
        if (!viewState.isReaderLoading) readerWebCallChainExecutor.setReaderChromeVisible(viewState.isTopBarVisible)
    }

    fun onDocumentUserGestureDetected() {
        if (viewState.fileType != ReaderFileType.PDF) {
            return
        }
        if (viewState.activeTool != null) {
            return
        }
        setReaderChromeVisible(false)
    }

    fun navigateToReaderSettings() {
        val args = ReaderSettingsArgs(
            minimumVerticalMargin = minimumVerticalMargin,
            readerSettings = defaults.getReaderSettings(),
            fileType = viewState.fileType,
            readingModeEnabled = viewState.readingModeEnabled,
            cropMode = defaults.getManualCrops(library.identifier, key)?.effectiveMode() ?: "automatic",
        )
        val params = navigationParamsMarshaller.encodeObjectToBase64(args)
        if (isTablet) {
            triggerEffect(ReaderViewEffect.ShowReaderSettings(params))
        } else {
            updateState {
                copy(readerSettingsArgs = args)
            }
        }
    }

    private var didSetSDTPack = false
    private var readingJob: Job? = null

    fun toggleReadingMode() {
        if (readingJob?.isActive == true) {
            readingJob?.cancel()
            return
        }
        val enable = !viewState.readingModeEnabled
        if (!enable) {
            viewModelScope.launch {
                readerWebCallChainExecutor.setReadingModeEnabled(false)
            }
            return
        }
        readingJob = viewModelScope.launch {
            try {
                if (!didSetSDTPack) {
                    updateState {
                        copy(readingModeLoading = true, readingProgress = 0)
                    }
                    val pack = documentWorkerController.getOrGenerateSDTPack(
                        file = this@ReaderViewModel.originalFile,
                        onProgress = { progress ->
                            launch {
                                updateState { copy(readingProgress = progress.coerceIn(0, 100)) }
                            }
                        },
                    )
                    kotlinx.coroutines.withTimeout(30_000) {
                        readerWebCallChainExecutor.setSDTPack(
                            bytesBase64 = android.util.Base64.encodeToString(
                                pack.bytes,
                                android.util.Base64.NO_WRAP
                            ),
                            packVersion = pack.packVersion,
                            schemaMajorVersion = pack.schemaMajorVersion,
                        )
                    }
                    didSetSDTPack = true
                }
                val readerSettings = defaults.getReaderSettings()
                readerWebCallChainExecutor.setAppearance(
                    lineHeight = readerSettings.lineHeight.toDouble(),
                    wordSpacing = readerSettings.wordSpacing.toDouble(),
                    letterSpacing = readerSettings.letterSpacing.toDouble(),
                    pageWidth = readerSettings.pageWidth,
                    margins = readerSettings.effectiveMargins().toDouble(),
                    fontFamily = readerSettings.effectiveFontFamily(),
                )
                readerWebCallChainExecutor.setReadingModeEnabled(true)
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException && e !is kotlinx.coroutines.TimeoutCancellationException) throw e
                android.widget.Toast.makeText(context, org.zotero.android.R.string.reader_mode_failed, android.widget.Toast.LENGTH_LONG).show()
                Timber.e(e, "ReaderViewModel: failed to enable reading mode")
                updateState {
                    copy(error = Error.readingModeUnavailable)
                }
            } finally {
                updateState { copy(readingModeLoading = false) }
            }
        }
    }

    fun hideSettingsView() {
        updateState {
            copy(
                readerSettingsArgs = null
            )
        }
    }

    fun hideColorPickerView() {
        updateState {
            copy(
                readerColorPickerArgs = null
            )
        }
    }

    fun hideFilterView() {
        updateState {
            copy(
                readerFilterArgs = null
            )
        }
    }

    @Subscribe(threadMode = ThreadMode.MAIN)
    fun onEvent(result: ReaderSettingsChangeResult) {
        viewModelScope.launch {
            var cropChanged = false
            result.cropMode?.let { mode ->
                val previous = defaults.getManualCrops(library.identifier, key) ?: org.zotero.android.screens.reader.data.ReaderManualCrops()
                cropChanged = previous.effectiveMode() != mode
                val crop = previous.copy(mode = mode)
                defaults.setManualCrops(library.identifier, key, crop)
                readerWebCallChainExecutor.documentCrops = crop
            }
            val appearance = update(result.readerSettings, result.reapplyFitting || cropChanged)
            if (result.startManualCrop && viewState.fileType == ReaderFileType.PDF) {
                appearance.join()
                setReaderChromeVisible(false)
                updateState { copy(manualCropOpen = true, cropEditorBusy = true, showPdfSearch = false, showSideBar = false) }
                readerWebCallChainExecutor.beginManualCrop()
            }
        }
    }

    private fun update(readerSettings: ReaderSettings, reapplyFitting: Boolean = false): kotlinx.coroutines.Job {
        val previousSettings = defaults.getReaderSettings()
        updatePdfPageAppearanceMode(readerSettings)
        val applyFit = reapplyFitting || previousSettings.pageFitMode() != readerSettings.pageFitMode()
            || previousSettings.fitReference() != readerSettings.fitReference()
            || previousSettings.fitTextReference != readerSettings.fitTextReference
            || previousSettings.fitWidthCrop != readerSettings.fitWidthCrop
            || previousSettings.includeMarginalia != readerSettings.includeMarginalia
            || previousSettings.contentMargin != readerSettings.contentMargin
            || previousSettings.scrollMode != readerSettings.scrollMode
            || previousSettings.spreadsMode != readerSettings.spreadsMode
        readerSettings.fittingRevision = previousSettings.fittingRevision + if (applyFit) 1 else 0
        defaults.setReaderSettings(readerSettings)
        updateState { copy(progressMode = readerSettings.effectiveProgressMode()) }
        val onlyProgress = previousSettings.copy(epubProgressMode = readerSettings.epubProgressMode) == readerSettings
        if (onlyProgress && !applyFit) return viewModelScope.launch { }
        return updateAppearanceAccordingToSettings(isSettingsUpdate = true, applyFit = applyFit)
    }

    internal fun pdfTrackMarkers(pageCount: Int): List<org.zotero.android.screens.reader.data.EpubProgressMarker> {
        if (pageCount <= 0) return emptyList()
        val divisor = (pageCount - 1).coerceAtLeast(1)
        return buildList {
            fun addOutline(nodes: List<ReaderWrapperOutline>, depth: Int, root: String? = null) {
                for (node in nodes) {
                    val position = node.location["position"]
                    val page = when (position) {
                        is JsonObject -> position["pageIndex"]
                        is Map<*, *> -> position["pageIndex"]
                        else -> node.location["pageIndex"]
                    }?.toString()?.trim('"')?.toIntOrNull()
                    if (page != null && page in 0 until pageCount) {
                        add(org.zotero.android.screens.reader.data.EpubProgressMarker(
                            "chapter", node.id, node.title, page.toFloat() / divisor, null,
                            rootId = root ?: node.id, depth = depth, pageIndex = page))
                    }
                    addOutline(node.children, depth + 1, root ?: node.id)
                }
            }
            addOutline(outlines, 0)
            for (annotation in annotations.values) {
                annotation?.pdfBookmarkMarker(pageCount)?.let { add(it) }
            }
        }.sortedBy { it.fraction }
    }

    internal fun navigatePdfTrackMarker(marker: org.zotero.android.screens.reader.data.EpubProgressMarker) {
        if (marker.kind == "bookmark") {
            focusAnnotation(marker.id)
            return
        }
        fun find(nodes: List<ReaderWrapperOutline>): ReaderWrapperOutline? {
            for (node in nodes) {
                if (node.id == marker.id) return node
                find(node.children)?.let { return it }
            }
            return null
        }
        val destination = find(outlines)?.location ?: return
        navigatePdfOutline(destination)
    }

    private fun navigatePdfOutline(destination: Map<String, Any>) {
        annotationFocusJob?.cancel()
        val resize = if (viewState.showSideBar && isTablet)
            kotlinx.coroutines.CompletableDeferred<Unit>() else null
        annotationViewportWaiter = resize
        if (viewState.showSideBar) {
            updateState { copy(showSideBar = false) }
            previousSidebarVisibilityState = false
        }
        annotationFocusJob = viewModelScope.launch {
            try {
                if (resize != null) kotlinx.coroutines.withTimeoutOrNull(600) { resize.await() }
                readerWebCallChainExecutor.show(destination + ("pdfOutlineDestination" to true))
            } finally {
                if (annotationViewportWaiter === resize) annotationViewportWaiter = null
            }
        }
    }

    fun navigatePdfTrackPage(page: Int) {
        if (viewState.fileType != ReaderFileType.PDF || viewState.isReaderLoading || page < 0) return
        viewModelScope.launch {
            readerWebCallChainExecutor.show(mapOf("pageIndex" to page))
        }
    }

    fun navigateEpubProgress(fraction: Float, marker: org.zotero.android.screens.reader.data.EpubProgressMarker? = null) {
        if (viewState.isReaderLoading || (viewState.fileType != ReaderFileType.EPUB &&
                (!viewState.readingModeEnabled || marker == null))) return
        if (marker != null) {
            val current = viewState.epubProgressMarkers.firstOrNull {
                it.id == marker.id && it.kind == marker.kind && it.locator == marker.locator
            } ?: return
            readerWebCallChainExecutor.navigateEpubMarker(current)
            return
        }
        val count = viewState.epubPageCount?.takeIf { it > 0 } ?: return
        viewModelScope.launch {
            readerWebCallChainExecutor.show(mapOf("pageIndex" to (fraction.coerceIn(0f, 1f) * (count - 1)).roundToInt()))
        }
    }

    fun navigateEpubScreenPage(page: Int) {
        if ((viewState.fileType != ReaderFileType.EPUB && !viewState.readingModeEnabled) || viewState.isReaderLoading ||
            page < 0 || page >= (viewState.epubScreenPageCount ?: 0)) return
        readerWebCallChainExecutor.navigateEpubScreenPage(page)
    }

    fun setReaderProgress(bottomInset: Float) {
        val state = viewState
        readerWebCallChainExecutor.setReaderProgress(mapOf(
            "text" to when(state.progressMode) {
                "position" -> state.progressPosition.orEmpty()
                "percent" -> state.progressPercent.orEmpty()
                else -> state.pageProgress.orEmpty()
            },
            "hidden" to (state.progressMode == "hidden"),
            "visible" to (state.fileType == ReaderFileType.EPUB && !state.isTopBarVisible),
            "bottomInset" to bottomInset,
        ))
    }

    private var minimumVerticalMargin = -7f
    fun setReaderIndicatorInsets(top: Float, right: Float, bottom: Float) {
        readerWebCallChainExecutor.setReaderIndicatorInsets(top, right, bottom)
    }

    fun setReaderViewportInsets(top: Float, bottom: Float, side: Float, viewportHeight: Float) {
        minimumVerticalMargin = ReaderSettings.minimumVerticalMargin(maxOf(top, bottom), viewportHeight)
        readerWebCallChainExecutor.setReaderViewportInsets(top, bottom, side)
    }

    private fun updateAppearanceAccordingToSettings(isSettingsUpdate: Boolean, applyFit: Boolean = false): kotlinx.coroutines.Job {
        return viewModelScope.launch {
            val readerSettings = defaults.getReaderSettings()
            if (isSettingsUpdate) {
                readerWebCallChainExecutor.updateInterface(pdfReaderCurrentThemeEventStream.currentValue()!!.isDark)
                val highlight = readerSettings.neutralHighlightColor ?: defaults.getHighlightColorHex()
                updateState { copy(neutralHighlightColor = highlight) }
                readerWebCallChainExecutor.setReaderHighlightColor(highlight)
                readerWebCallChainExecutor.setReaderBookmarkColor(readerSettings.effectiveBookmarkColor())
                if (viewState.fileType == ReaderFileType.PDF || viewState.fileType == ReaderFileType.EPUB) {
                    readerWebCallChainExecutor.setSpreadMode(readerSettings.spreadsMode)
                }
                if (viewState.fileType == ReaderFileType.EPUB || viewState.readingModeEnabled) {
                    readerWebCallChainExecutor.setFlowMode(readerSettings.pageLayoutFlowMode)
                }
                if (viewState.fileType == ReaderFileType.PDF && !viewState.readingModeEnabled) {
                    readerWebCallChainExecutor.setScrollMode(readerSettings.scrollMode)
                    readerWebCallChainExecutor.setPageNavigation(readerSettings.effectivePageNavigation())
                    readerWebCallChainExecutor.setDirectHighlight(!readerSettings.nativeTextSelection)
                    readerWebCallChainExecutor.setPageFitting(readerSettings, applyFit)
                }
                if (viewState.fileType == ReaderFileType.EPUB || viewState.readingModeEnabled) {
                    readerWebCallChainExecutor.setAppearance(
                        lineHeight = readerSettings.lineHeight.toDouble(),
                        wordSpacing = readerSettings.wordSpacing.toDouble(),
                        letterSpacing = readerSettings.letterSpacing.toDouble(),
                        pageWidth = readerSettings.pageWidth,
                        margins = readerSettings.effectiveMargins().toDouble(),
                        fontFamily = readerSettings.effectiveFontFamily(),
                    )
                }
            }

        }
    }

    private fun updatePdfPageAppearanceMode(readerSettings: ReaderSettings) {
        val oldPageAppearanceMode = when (readerSettings.effectiveAppearanceMode()) {
            PageAppearanceMode.LIGHT -> {
                org.zotero.android.pdf.data.PageAppearanceMode.LIGHT
            }

            PageAppearanceMode.DARK -> {
                org.zotero.android.pdf.data.PageAppearanceMode.DARK
            }

            PageAppearanceMode.AUTOMATIC -> {
                org.zotero.android.pdf.data.PageAppearanceMode.AUTOMATIC
            }
        }

        pdfReaderThemeDecider.setPdfPageAppearanceMode(oldPageAppearanceMode)
    }

    private fun showUrl(url: String) {
        triggerEffect(ReaderViewEffect.OpenWebpage(url))
    }

    private fun onHighlight() = viewModelScope.launch {
        saveAnnotationFromSelection(AnnotationType.highlight)
        readerWebCallChainExecutor.deselectText()
    }

    private fun onUnderline() = viewModelScope.launch {
        saveAnnotationFromSelection(AnnotationType.underline)
        readerWebCallChainExecutor.deselectText()
    }

    private fun floatingQuickTags(): List<Map<String, String>> {
        if (!org.zotero.android.ereader.DeviceProfileStore.state.value.floatingQuickTags) return emptyList()
        return runCatching {
            dbWrapperMain.realmDbStorage.perform(
                org.zotero.android.database.requests.ReadColoredTagsDbRequest(library.identifier)
            ).sortedBy { it.order }.take(9).map { tag ->
                mapOf("name" to tag.name, "color" to "#" + tag.color.removePrefix("#"))
            }
        }.onFailure { Timber.w(it, "Could not load floating Quick Tags") }.getOrDefault(emptyList())
    }

    fun syncFloatingQuickTags(selectedColor: Int? = null) {
        if (!viewState.isReaderLoading) {
            val selectedBackground = selectedColor?.let { "#" + (it and 0xffffff).toString(16).padStart(6, '0') }
            readerWebCallChainExecutor.setFloatingQuickTags(floatingQuickTags(), selectedBackground)
        }
    }

    fun setReaderEdgeProtection(enabled: Boolean) {
        readerWebCallChainExecutor.setReaderEdgeProtection(enabled)
    }

    fun onProtectedReaderBack() {
        if (readerWebCallChainExecutor.isReaderRangeEditProtected()) return
        when {
            viewState.bookmarkColorsOpen -> dismissBookmarkColors()
            viewState.showPdfSearch -> hidePdfSearch()
            viewState.showSideBar -> toggleSideBar()
            viewState.selectedAnnotationKey != null || viewState.selectedText != null -> viewModelScope.launch {
                flushPendingComment()
                _select(key = null, didSelectInDocument = true)
                readerWebCallChainExecutor.dismissReaderSelection()
                updateState { copy(selectedText = null) }
            }
            else -> setReaderChromeVisible(true)
        }
    }

    fun dismissBookmarkColors() {
        readerWebCallChainExecutor.dismissBookmarkColors()
    }

    fun navigatePageHistoryBack() {
        if (!viewState.canNavigateBack) {
            return
        }
        viewModelScope.launch {
            readerWebCallChainExecutor.navigateBack()
        }
    }

    fun navigatePageHistoryForward() {
        if (!viewState.canNavigateForward) {
            return
        }
        viewModelScope.launch {
            readerWebCallChainExecutor.navigateForward()
        }
    }

    private suspend fun scrollReaderIfNeeded(
        location: Map<String, Any>,
        animated: Boolean,
        completion: () -> Unit,
    ) {
//        val locationsPage = location["pageNumber"] ?: location["pageIndex"]
//        if (isCurrentFilePdf() && viewState.currentPdfPageIndex.toString() == locationsPage as String) {
//            completion()
//            return
//        }
        readerWebCallChainExecutor.show(location = location)
        completion()
    }

    private suspend fun focus(location: Map<String, Any>) {
        scrollReaderIfNeeded(location, animated = true, completion = {})
    }

    private suspend fun focus(
        annotationKey: String,
    ) {
//        scrollIfNeeded(pageIndex, true) {
             select(annotationKey = annotationKey)
//        }
    }

    fun initFileType() {
        updateState {
            copy(
                fileType = decideFileType()
            )
        }
    }

    @Subscribe(threadMode = ThreadMode.MAIN)
    fun onEvent(result: ReaderAnnotationSizeResult) {
        setLineWidth(key = result.key, width = result.size)
    }

    @Subscribe(threadMode = ThreadMode.MAIN)
    fun onEvent(result: ReaderAnnotationFontSizeResult) {
        setFontSize(key = result.key, fontSize = result.size)
    }

    private fun setFontSize(key:String, fontSize: Float) {
        editAnnotation(key = key, fontSize = fontSize)
    }

    private fun setLineWidth(key:String, width: Float) {
        editAnnotation(key = key, lineWidth = width)
    }

}

data class ReaderViewState(
    val selectedText: String? = null,
    val isDark: Boolean = false,
    val error: ReaderViewModel.Error? = null,
    val activeTool: ReaderAnnotationTool? = null,
    val neutralHighlightColor: String = AnnotationsConfig.defaultActiveColor,
    val selectedAnnotationKey: String? = null,
    val selectedAnnotationCommentActive: Boolean = false,
    val focusSidebarKey: String? = null,
    val sortedKeys: List<String> = emptyList(),
    val annotationSearchTerm: String = "",
    val bookmarksOnly: Boolean = false,
    val manualCropOpen: Boolean = false,
    val bookmarkColorsOpen: Boolean = false,
    val cropEditorPage: Int = 1,
    val cropEditorCount: Int = 1,
    val cropEditorScope: String = "all",
    val cropEditorBusy: Boolean = true,
    val rendererGeneration: Int = 0,
    val rendererFailed: Boolean = false,
    val annotationFilter: ReaderAnnotationsFilter? = null,
    val annotationPopoverKey: String? = null,
    val annotationPopoverRect: RectF? = null,
    var outlineSearch: String = "",
    val isTopBarVisible: Boolean = true,
    val showPdfSearch: Boolean = false,
    val showSideBar: Boolean = false,
    val showCreationToolbar: Boolean = false,
    val canUndoAnnotation: Boolean = false,
    val canRedoAnnotation: Boolean = false,
    val commentFocusKey: String? = null,
    val commentFocusText: String = "",
    val sidebarSliderSelectedOption: ReaderSliderOptions = ReaderSliderOptions.Annotations,
    val isOutlineEmpty: Boolean = false,
    val outlineSearchTerm: String = "",
    val outlineExpandedNodes: Set<String> = emptySet(),
    val outlineSnapshot: List<ReaderWrapperOutline> = emptyList(),
    val pdfPageCount: Int = 0,
    val readerAnnotationMoreArgs: ReaderAnnotationMoreArgs? = null,
    val readerAnnotationArgs: ReaderAnnotationArgs? = null,
    val readerSettingsArgs: ReaderSettingsArgs? = null,
    val readerColorPickerArgs: ReaderColorPickerArgs? = null,
    val readerFilterArgs: ReaderFilterArgs? = null,
    val toolColors: Map<ReaderAnnotationTool, String> = emptyMap(),
    val pdfToolOptionsVisible: Boolean = false,
    val inkWidth: Float = 2f,
    val eraserSize: Float = 10f,
    val textFontSize: Float = 14f,
    val eraserMode: String = "area",
    val focusDocumentLocationAnnotationKey: String? = null,
    val pageProgress: String? = null,
    val progressPosition: String? = null,
    val progressPercent: String? = null,
    val epubPageIndex: Int? = null,
    val epubPageCount: Int? = null,
    val epubScreenPageIndex: Int? = null,
    val epubScreenPageCount: Int? = null,
    val epubProgressMarkers: List<org.zotero.android.screens.reader.data.EpubProgressMarker> = emptyList(),
    val progressMode: String = "both",
    val canNavigateBack: Boolean = false,
    val canNavigateForward: Boolean = false,
    val fileType: ReaderFileType = ReaderFileType.EPUB,
    val isReaderLoading: Boolean = true,
    val annotationsUpdatedCounter: Int = 0,
    val readingModeEnabled: Boolean = false,
    val readingModeLoading: Boolean = false,
    val readingProgress: Int = 0,
    val canUndo: Boolean = false,
    val canRedo: Boolean = false,
    ) : ViewState {
    fun isAnnotationSelected(annotationKey: String): Boolean {
        return this.selectedAnnotationKey == annotationKey
    }

    fun isOutlineSectionCollapsed(id: String): Boolean {
        val isCollapsed = !outlineExpandedNodes.contains(id)
        return isCollapsed
    }

    fun isPdfOrHtml(): Boolean {
        return fileType == ReaderFileType.PDF || fileType == ReaderFileType.HTML
    }

    fun isScrubberVisible(): Boolean {
        return fileType == ReaderFileType.PDF && isTopBarVisible && !manualCropOpen
    }


}

sealed class ReaderViewEffect : ViewEffect {
    object NavigateBack : ReaderViewEffect()
    object DisableForceScreenOn : ReaderViewEffect()
    object EnableForceScreenOn : ReaderViewEffect()
    object ScreenRefresh : ReaderViewEffect()
    data class ScrollSideBar(val scrollToIndex: Int) : ReaderViewEffect()
    object ShowPdfFilters : ReaderViewEffect()
    object ShowReaderAnnotationMore : ReaderViewEffect()
    object NavigateToTagPickerScreen : ReaderViewEffect()
    object ShowReaderColorPicker : ReaderViewEffect()
    data class ShowReaderSettings(val params: String) : ReaderViewEffect()
    data class ShowPdfAnnotationAndUpdateAnnotationsList(
        val scrollToIndex: Int,
        val showAnnotationPopup: Boolean
    ) : ReaderViewEffect()

    data class OpenWebpage(val url: String) : ReaderViewEffect()
    data class OnPageChanged(val currentPage: Int) : ReaderViewEffect()
}
