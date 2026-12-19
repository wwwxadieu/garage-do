package vn.garagedo.app.ui.note

import android.net.Uri
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import java.time.Instant
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.launch
import vn.garagedo.app.data.ApiResult
import vn.garagedo.app.data.GarageRepository
import vn.garagedo.app.data.Note
import vn.garagedo.app.data.Part
import vn.garagedo.app.data.PartRequest
import vn.garagedo.app.data.PartStatus
import vn.garagedo.app.data.Photo
import vn.garagedo.app.data.PhotoKind

sealed interface SaveState {
    data object Idle : SaveState
    data object Pending : SaveState
    data object Saving : SaveState
    data class Saved(val at: Instant) : SaveState
    data class Failed(val message: String) : SaveState
}

sealed interface NoteEvent {
    data class Message(val text: String) : NoteEvent
    data class PartDeleted(val part: Part) : NoteEvent
    data object NoteDeleted : NoteEvent
    data class Duplicated(val newId: String) : NoteEvent
}

class NoteDetailViewModel(
    private val repo: GarageRepository,
    private val appScope: CoroutineScope,
    val noteId: String,
) : ViewModel() {

    var note by mutableStateOf<Note?>(null)
        private set
    var loading by mutableStateOf(true)
        private set
    var error by mutableStateOf<String?>(null)
        private set

    var title by mutableStateOf("")
        private set
    var body by mutableStateOf("")
        private set
    var saveState by mutableStateOf<SaveState>(SaveState.Idle)
        private set

    /** null = all, otherwise a PartStatus value. */
    var partFilter by mutableStateOf<String?>(null)
    var showAfterPhoto by mutableStateOf(false)
    var uploadingPhoto by mutableStateOf(false)
        private set
    var quickAddBusy by mutableStateOf(false)
        private set
    var shops by mutableStateOf<List<String>>(emptyList())
        private set

    private var pendingDeletes by mutableStateOf<Set<String>>(emptySet())
    private var dirty = false
    private var saveJob: Job? = null
    private var loadedOnce = false

    private val _events = MutableSharedFlow<NoteEvent>(extraBufferCapacity = 8)
    val events: SharedFlow<NoteEvent> = _events.asSharedFlow()

    val visibleParts: List<Part>
        get() {
            val all = note?.parts.orEmpty().filter { it.id !in pendingDeletes }
            val f = partFilter ?: return all
            return all.filter { it.status == f }
        }

    fun photo(kind: String): Photo? = note?.photos?.firstOrNull { it.kind == kind }
    fun partPhoto(partId: String): Photo? = note?.photos?.lastOrNull { it.partId == partId }
    fun photoUrl(photo: Photo): String = repo.photoUrl(photo.id)

    init {
        load()
        loadShops()
    }

    fun load() {
        viewModelScope.launch {
            if (note == null) loading = true
            when (val r = repo.note(noteId)) {
                is ApiResult.Ok -> applyNote(r.value)
                is ApiResult.Err -> error = r.message
            }
            loading = false
        }
    }

    private fun loadShops() {
        viewModelScope.launch {
            val r = repo.shops()
            if (r is ApiResult.Ok) shops = r.value
        }
    }

    private fun applyNote(n: Note) {
        note = n
        error = null
        if (!dirty) {
            title = n.title
            body = n.body
        }
        if (!loadedOnce) {
            loadedOnce = true
            showAfterPhoto = n.photos.none { it.kind == PhotoKind.BEFORE } && n.photos.any { it.kind == PhotoKind.AFTER }
        }
    }

    // ---------- Autosave (debounced ~800ms) ----------
    fun onTitleChange(v: String) {
        title = v
        scheduleSave()
    }

    fun onBodyChange(v: String) {
        body = v
        scheduleSave()
    }

    private fun scheduleSave() {
        dirty = true
        saveState = SaveState.Pending
        saveJob?.cancel()
        saveJob = viewModelScope.launch {
            delay(800)
            saveNow()
        }
    }

    private suspend fun saveNow() {
        val t = title
        val b = body
        saveState = SaveState.Saving
        when (val r = repo.updateNote(noteId, title = t, body = b)) {
            is ApiResult.Ok -> {
                // Only clear dirty flag if nothing changed while the request was in flight.
                if (t == title && b == body) dirty = false
                val keepTitle = title
                val keepBody = body
                note = r.value
                title = keepTitle
                body = keepBody
                saveState = SaveState.Saved(Instant.now())
            }
            is ApiResult.Err -> saveState = SaveState.Failed(r.message)
        }
    }

    fun retrySave() = scheduleSave()

    override fun onCleared() {
        // Flush pending edits when the screen goes away.
        if (dirty) {
            val t = title
            val b = body
            val id = noteId
            saveJob?.cancel()
            appScope.launch { repo.updateNote(id, title = t, body = b) }
        }
        super.onCleared()
    }

    // ---------- Parts ----------
    fun cyclePartStatus(part: Part) {
        val next = PartStatus.next(part.status)
        // Optimistic update
        note = note?.let { n -> n.copy(parts = n.parts.map { if (it.id == part.id) it.copy(status = next) else it }) }
        viewModelScope.launch {
            when (val r = repo.setPartStatus(part.id, next)) {
                is ApiResult.Ok -> refreshSilently()
                is ApiResult.Err -> {
                    _events.tryEmit(NoteEvent.Message(r.message))
                    refreshSilently()
                }
            }
        }
    }

    /** Hides the part immediately; really deletes after the undo window unless [undoDelete] is called. */
    fun deletePart(part: Part) {
        if (part.id in pendingDeletes) return
        pendingDeletes = pendingDeletes + part.id
        _events.tryEmit(NoteEvent.PartDeleted(part))
        appScope.launch {
            delay(UNDO_WINDOW_MS)
            if (part.id in pendingDeletes) {
                val r = repo.deletePart(part.id)
                pendingDeletes = pendingDeletes - part.id
                if (r is ApiResult.Err) _events.tryEmit(NoteEvent.Message(r.message))
                refreshSilently()
            }
        }
    }

    fun undoDelete(partId: String) {
        pendingDeletes = pendingDeletes - partId
    }

    fun quickAdd(text: String, onDone: (Boolean) -> Unit) {
        val t = text.trim()
        if (t.isEmpty() || quickAddBusy) return
        quickAddBusy = true
        viewModelScope.launch {
            val r = repo.quickAdd(noteId, t)
            quickAddBusy = false
            when (r) {
                is ApiResult.Ok -> {
                    _events.tryEmit(NoteEvent.Message("Đã thêm: ${r.value.name}"))
                    refreshSilently()
                    loadShops()
                    onDone(true)
                }
                is ApiResult.Err -> {
                    _events.tryEmit(NoteEvent.Message(r.message))
                    onDone(false)
                }
            }
        }
    }

    fun savePart(existing: Part?, req: PartRequest, photo: Uri?, onDone: (Boolean) -> Unit) {
        viewModelScope.launch {
            val r = if (existing == null) {
                repo.createPart(
                    noteId,
                    req.copy(
                        shop = req.shop?.ifBlank { null },
                        link = req.link?.ifBlank { null },
                        note = req.note?.ifBlank { null },
                    ),
                )
            } else {
                repo.updatePart(existing.id, req)
            }
            when (r) {
                is ApiResult.Ok -> {
                    if (photo != null) {
                        val up = repo.uploadPhoto(photo, PhotoKind.PART, noteId = noteId, partId = r.value.id)
                        if (up is ApiResult.Err) _events.tryEmit(NoteEvent.Message(up.message))
                    }
                    refreshSilently()
                    loadShops()
                    onDone(true)
                }
                is ApiResult.Err -> {
                    _events.tryEmit(NoteEvent.Message(r.message))
                    onDone(false)
                }
            }
        }
    }

    // ---------- Photos ----------
    fun uploadNotePhoto(uri: Uri) {
        val kind = if (showAfterPhoto) PhotoKind.AFTER else PhotoKind.BEFORE
        uploadingPhoto = true
        viewModelScope.launch {
            val r = repo.uploadPhoto(uri, kind, noteId = noteId)
            uploadingPhoto = false
            when (r) {
                is ApiResult.Ok -> refreshSilently()
                is ApiResult.Err -> _events.tryEmit(NoteEvent.Message(r.message))
            }
        }
    }

    fun deleteNotePhoto(photo: Photo) {
        viewModelScope.launch {
            when (val r = repo.deletePhoto(photo.id)) {
                is ApiResult.Ok -> refreshSilently()
                is ApiResult.Err -> _events.tryEmit(NoteEvent.Message(r.message))
            }
        }
    }

    // ---------- Note actions ----------
    /** null = automatic (computed from parts). */
    fun setNoteStatus(status: String?) {
        viewModelScope.launch {
            when (val r = repo.setNoteStatus(noteId, status)) {
                is ApiResult.Ok -> {
                    val keepTitle = title
                    val keepBody = body
                    note = r.value
                    title = keepTitle
                    body = keepBody
                }
                is ApiResult.Err -> _events.tryEmit(NoteEvent.Message(r.message))
            }
        }
    }

    fun duplicate() {
        viewModelScope.launch {
            when (val r = repo.duplicateNote(noteId)) {
                is ApiResult.Ok -> _events.tryEmit(NoteEvent.Duplicated(r.value.id))
                is ApiResult.Err -> _events.tryEmit(NoteEvent.Message(r.message))
            }
        }
    }

    fun deleteNote() {
        saveJob?.cancel()
        dirty = false
        viewModelScope.launch {
            when (val r = repo.deleteNote(noteId)) {
                is ApiResult.Ok -> _events.tryEmit(NoteEvent.NoteDeleted)
                is ApiResult.Err -> _events.tryEmit(NoteEvent.Message(r.message))
            }
        }
    }

    private fun refreshSilently() {
        viewModelScope.launch {
            val r = repo.note(noteId)
            if (r is ApiResult.Ok) applyNote(r.value)
        }
    }

    companion object {
        const val UNDO_WINDOW_MS = 4500L
    }
}
