package vn.garagedo.app.ui.notes

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import vn.garagedo.app.data.ApiResult
import vn.garagedo.app.data.DataChange
import vn.garagedo.app.data.GarageRepository
import vn.garagedo.app.data.NoteSummary

data class NoteWithBike(val note: NoteSummary, val bikeName: String, val bikeStyle: String)

data class AllNotesState(
    val loading: Boolean = true,
    val error: String? = null,
    val items: List<NoteWithBike> = emptyList(),
    val filter: String? = null, // note status or null = all
    val query: String = "",
) {
    val visible: List<NoteWithBike>
        get() = visibleFor(null)

    /** [style] = effective bike-style filter shared with the Garage tab (null = all). */
    fun visibleFor(style: String?): List<NoteWithBike> =
        items.filter {
            (filter == null || it.note.status == filter) &&
                (style == null || it.bikeStyle == style) &&
                matches(it)
        }

    private fun matches(n: NoteWithBike): Boolean {
        val q = query.trim()
        if (q.isEmpty()) return true
        return n.note.title.contains(q, ignoreCase = true) ||
            n.note.snippet.contains(q, ignoreCase = true) ||
            n.bikeName.contains(q, ignoreCase = true)
    }
}

class AllNotesViewModel(private val repo: GarageRepository) : ViewModel() {
    private val _state = MutableStateFlow(AllNotesState())
    val state: StateFlow<AllNotesState> = _state.asStateFlow()

    init {
        load(true)
        viewModelScope.launch {
            repo.changes.collect { if (it != DataChange.Stats) load(false) }
        }
    }

    fun setFilter(status: String?) = _state.update { it.copy(filter = status) }
    fun setQuery(q: String) = _state.update { it.copy(query = q) }

    fun load(showSpinner: Boolean = true) {
        viewModelScope.launch {
            if (showSpinner) _state.update { it.copy(loading = true, error = null) }
            when (val bikesResult = repo.bikes()) {
                is ApiResult.Err -> _state.update { it.copy(loading = false, error = bikesResult.message) }
                is ApiResult.Ok -> {
                    val bikes = bikesResult.value
                    val results = bikes.map { bike ->
                        async { bike to repo.notes(bike.id) }
                    }.awaitAll()
                    val firstErr = results.firstNotNullOfOrNull { (it.second as? ApiResult.Err)?.message }
                    val all = results.flatMap { (bike, r) ->
                        (r as? ApiResult.Ok)?.value.orEmpty().map { NoteWithBike(it, bike.displayName, bike.styleKey) }
                    }.sortedByDescending { it.note.updatedAt ?: "" }
                    _state.update {
                        it.copy(
                            loading = false,
                            error = if (all.isEmpty()) firstErr else null,
                            items = all,
                        )
                    }
                }
            }
        }
    }
}
