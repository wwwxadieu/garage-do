package vn.garagedo.app.ui.garage

import android.net.Uri
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import vn.garagedo.app.data.ApiResult
import vn.garagedo.app.data.Bike
import vn.garagedo.app.data.DataChange
import vn.garagedo.app.data.GarageRepository
import vn.garagedo.app.data.NoteSummary
import vn.garagedo.app.data.PhotoKind
import vn.garagedo.app.data.Stats
import vn.garagedo.app.ui.common.Labels
import vn.garagedo.app.ui.common.StyleOption

data class GarageUiState(
    val loading: Boolean = true,
    val error: String? = null,
    val bikes: List<Bike> = emptyList(),
    val selectedBikeId: String? = null,
    val notesLoading: Boolean = false,
    val notesError: String? = null,
    val notes: List<NoteSummary> = emptyList(),
    val stats: Stats? = null,
    val creatingNote: Boolean = false,
    /** Raw style filter chosen by the user; see [styleFilter] for the effective value. */
    val styleFilterRaw: String? = null,
) {
    /** Styles the user owns (API enum order) with bike counts. */
    val ownedStyles: List<StyleOption>
        get() {
            val counts = bikes.groupingBy { it.styleKey }.eachCount()
            return Labels.styles.filter { it.key in counts }.map { it.copy(count = counts[it.key]) }
        }

    /** Filter only applies while the user owns 2+ styles and still owns the filtered one (mirrors web). */
    val styleFilter: String?
        get() {
            val owned = ownedStyles
            return if (owned.size > 1 && owned.any { it.key == styleFilterRaw }) styleFilterRaw else null
        }

    val visibleBikes: List<Bike>
        get() {
            val f = styleFilter ?: return bikes
            return bikes.filter { it.styleKey == f }
        }

    val selectedBike: Bike? get() = visibleBikes.firstOrNull { it.id == selectedBikeId }
}

class GarageViewModel(private val repo: GarageRepository) : ViewModel() {
    private val _state = MutableStateFlow(GarageUiState())
    val state: StateFlow<GarageUiState> = _state.asStateFlow()

    private val _messages = MutableSharedFlow<String>(extraBufferCapacity = 4)
    val messages: SharedFlow<String> = _messages.asSharedFlow()

    private var notesJob: Job? = null

    init {
        refresh()
        viewModelScope.launch {
            repo.changes.collect { change ->
                when (change) {
                    DataChange.Bikes -> loadBikes(showSpinner = false)
                    DataChange.Notes -> loadNotes(showSpinner = false)
                    DataChange.Stats -> loadStats()
                }
            }
        }
    }

    fun refresh() {
        loadBikes(showSpinner = _state.value.bikes.isEmpty())
        loadStats()
    }

    private fun loadStats() {
        viewModelScope.launch {
            val r = repo.stats()
            if (r is ApiResult.Ok) _state.update { it.copy(stats = r.value) }
        }
    }

    private fun loadBikes(showSpinner: Boolean) {
        viewModelScope.launch {
            if (showSpinner) _state.update { it.copy(loading = true, error = null) }
            when (val r = repo.bikes()) {
                is ApiResult.Ok -> {
                    val current = _state.value.selectedBikeId
                    _state.update {
                        val next = it.copy(loading = false, error = null, bikes = r.value)
                        next.copy(selectedBikeId = validSelection(next))
                    }
                    val changed = _state.value.selectedBikeId != current
                    if (changed || _state.value.notes.isEmpty()) loadNotes(showSpinner = true)
                }
                is ApiResult.Err -> _state.update { it.copy(loading = false, error = r.message) }
            }
        }
    }

    /** Keeps the selection inside the (style-filtered) visible bikes. */
    private fun validSelection(s: GarageUiState): String? {
        val visible = s.visibleBikes
        return if (visible.any { it.id == s.selectedBikeId }) s.selectedBikeId else visible.firstOrNull()?.id
    }

    /** null = all styles. Survives fold/unfold (Activity-scoped ViewModel). */
    fun setStyleFilter(style: String?) {
        val current = _state.value.selectedBikeId
        _state.update {
            val next = it.copy(styleFilterRaw = style)
            next.copy(selectedBikeId = validSelection(next))
        }
        if (_state.value.selectedBikeId != current) {
            _state.update { it.copy(notes = emptyList()) }
            loadNotes(showSpinner = true)
        }
    }

    fun setBikeStyle(bikeId: String, style: String) {
        viewModelScope.launch {
            when (val r = repo.setBikeStyle(bikeId, style)) {
                is ApiResult.Ok -> _messages.tryEmit("Đã đổi kiểu xe")
                is ApiResult.Err -> _messages.tryEmit(r.message)
            }
        }
    }

    fun selectBike(id: String) {
        if (id == _state.value.selectedBikeId) return
        _state.update { it.copy(selectedBikeId = id, notes = emptyList()) }
        loadNotes(showSpinner = true)
    }

    fun loadNotes(showSpinner: Boolean = true) {
        val bikeId = _state.value.selectedBikeId
        if (bikeId == null) {
            _state.update { it.copy(notes = emptyList(), notesLoading = false, notesError = null) }
            return
        }
        notesJob?.cancel()
        notesJob = viewModelScope.launch {
            if (showSpinner) _state.update { it.copy(notesLoading = true, notesError = null) }
            when (val r = repo.notes(bikeId)) {
                is ApiResult.Ok -> _state.update {
                    if (it.selectedBikeId == bikeId) it.copy(notesLoading = false, notesError = null, notes = r.value) else it
                }
                is ApiResult.Err -> _state.update { it.copy(notesLoading = false, notesError = r.message) }
            }
        }
    }

    fun createNote(onCreated: (String) -> Unit) {
        val bikeId = _state.value.selectedBikeId ?: return
        if (_state.value.creatingNote) return
        _state.update { it.copy(creatingNote = true) }
        viewModelScope.launch {
            val r = repo.createNote(bikeId, "Ghi chú mới")
            _state.update { it.copy(creatingNote = false) }
            when (r) {
                is ApiResult.Ok -> onCreated(r.value.id)
                is ApiResult.Err -> _messages.tryEmit(r.message)
            }
        }
    }

    fun deleteBike(id: String) {
        viewModelScope.launch {
            when (val r = repo.deleteBike(id)) {
                is ApiResult.Ok -> _messages.tryEmit("Đã xoá xe")
                is ApiResult.Err -> _messages.tryEmit(r.message)
            }
        }
    }

    fun setBikeCover(bikeId: String, uri: Uri) {
        viewModelScope.launch {
            _messages.tryEmit("Đang tải ảnh lên…")
            when (val r = repo.uploadPhoto(uri, PhotoKind.BIKE, bikeId = bikeId)) {
                is ApiResult.Ok -> _messages.tryEmit("Đã cập nhật ảnh xe")
                is ApiResult.Err -> _messages.tryEmit(r.message)
            }
        }
    }
}
