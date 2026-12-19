package vn.garagedo.app.data

import android.content.Context
import android.net.Uri
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody

/** Emitted whenever server data changed, so list screens can refresh. */
enum class DataChange { Bikes, Notes, Stats }

class GarageRepository(
    private val context: Context,
    private val network: Network,
    val session: SessionStore,
) {
    private val api get() = network.api
    private val json get() = network.json

    private val _changes = MutableSharedFlow<DataChange>(extraBufferCapacity = 16)
    val changes: SharedFlow<DataChange> = _changes.asSharedFlow()

    fun notifyChanged(vararg what: DataChange) {
        what.forEach { _changes.tryEmit(it) }
    }

    private suspend fun <T> call(block: suspend () -> T): ApiResult<T> = safeCall(json, block)

    private suspend fun callUnit(block: suspend () -> retrofit2.Response<Unit>): ApiResult<Unit> = call {
        val r = block()
        if (!r.isSuccessful) throw retrofit2.HttpException(r)
    }

    fun photoUrl(photoId: String): String = session.absoluteUrl("photos/$photoId")

    // ---------- Auth ----------
    suspend fun login(email: String, password: String): ApiResult<User> =
        call { api.login(LoginRequest(email.trim(), password)) }.let { r ->
            if (r is ApiResult.Ok) {
                session.saveLogin(r.value.token, r.value.user); ApiResult.Ok(r.value.user)
            } else r as ApiResult.Err
        }

    suspend fun register(name: String, email: String, password: String): ApiResult<User> =
        call { api.register(RegisterRequest(email.trim(), password, name.trim())) }.let { r ->
            if (r is ApiResult.Ok) {
                session.saveLogin(r.value.token, r.value.user); ApiResult.Ok(r.value.user)
            } else r as ApiResult.Err
        }

    suspend fun logout() = session.logout()

    suspend fun me(): ApiResult<User> = call { api.me() }.onOk { session.saveUser(it) }

    suspend fun updateDisplayName(name: String): ApiResult<User> =
        call { api.updateMe(UpdateMeRequest(displayName = name.trim())) }.onOk { session.saveUser(it) }

    suspend fun stats(): ApiResult<Stats> = call { api.stats() }
    suspend fun shops(): ApiResult<List<String>> = call { api.shops() }
    suspend fun health(): ApiResult<Health> = call { api.health() }

    // ---------- Catalog ----------
    suspend fun catalogStatus() = call { api.catalogStatus() }
    suspend fun brands() = call { api.brands() }
    suspend fun models(brandId: String?, q: String?, style: String? = null) =
        call { api.models(brandId, q?.trim()?.takeIf { it.isNotEmpty() }, style) }
    suspend fun styles() = call { api.styles() }
    suspend fun refreshCatalog() = call { api.refreshCatalog() }

    // ---------- Bikes ----------
    suspend fun bikes() = call { api.bikes() }

    suspend fun createBike(req: CreateBikeRequest): ApiResult<Bike> =
        call { api.createBike(req) }.onOk { notifyChanged(DataChange.Bikes, DataChange.Stats) }

    suspend fun setBikeStyle(id: String, style: String): ApiResult<Bike> =
        call { api.updateBike(id, UpdateBikeRequest(style = style)) }.onOk { notifyChanged(DataChange.Bikes) }

    suspend fun deleteBike(id: String): ApiResult<Unit> =
        callUnit { api.deleteBike(id) }.onOk { notifyChanged(DataChange.Bikes, DataChange.Notes, DataChange.Stats) }

    // ---------- Notes ----------
    suspend fun notes(bikeId: String) = call { api.notes(bikeId) }

    suspend fun createNote(bikeId: String, title: String): ApiResult<Note> =
        call { api.createNote(bikeId, CreateNoteRequest(title = title)) }
            .onOk { notifyChanged(DataChange.Notes, DataChange.Bikes, DataChange.Stats) }

    suspend fun note(id: String) = call { api.note(id) }

    suspend fun updateNote(id: String, title: String?, body: String?): ApiResult<Note> =
        call { api.updateNote(id, UpdateNoteRequest(title = title, body = body)) }
            .onOk { notifyChanged(DataChange.Notes) }

    /** status = null + auto = true → computed status; otherwise manual status. */
    suspend fun setNoteStatus(id: String, status: String?): ApiResult<Note> =
        call {
            api.updateNote(
                id,
                if (status == null) UpdateNoteRequest(statusAuto = true) else UpdateNoteRequest(status = status),
            )
        }.onOk { notifyChanged(DataChange.Notes) }

    suspend fun deleteNote(id: String): ApiResult<Unit> =
        callUnit { api.deleteNote(id) }.onOk { notifyChanged(DataChange.Notes, DataChange.Bikes, DataChange.Stats) }

    suspend fun duplicateNote(id: String): ApiResult<Note> =
        call { api.duplicateNote(id) }.onOk { notifyChanged(DataChange.Notes, DataChange.Bikes, DataChange.Stats) }

    // ---------- Parts ----------
    suspend fun createPart(noteId: String, req: PartRequest): ApiResult<Part> =
        call { api.createPart(noteId, req) }.onOk { notifyChanged(DataChange.Notes, DataChange.Stats) }

    suspend fun updatePart(id: String, req: PartRequest): ApiResult<Part> =
        call { api.updatePart(id, req) }.onOk { notifyChanged(DataChange.Notes, DataChange.Stats) }

    suspend fun setPartStatus(id: String, status: String): ApiResult<Part> =
        call { api.updatePartStatus(id, PartStatusRequest(status)) }.onOk { notifyChanged(DataChange.Notes, DataChange.Stats) }

    suspend fun deletePart(id: String): ApiResult<Unit> =
        callUnit { api.deletePart(id) }.onOk { notifyChanged(DataChange.Notes, DataChange.Stats) }

    suspend fun quickAdd(noteId: String, text: String): ApiResult<Part> =
        call { api.quickAdd(noteId, QuickAddRequest(text)) }.onOk { notifyChanged(DataChange.Notes, DataChange.Stats) }

    // ---------- Photos ----------
    suspend fun uploadPhoto(
        uri: Uri,
        kind: String,
        noteId: String? = null,
        partId: String? = null,
        bikeId: String? = null,
    ): ApiResult<Photo> = call {
        val bytes = ImageCompressor.compress(context, uri)
        val text = "text/plain".toMediaType()
        val filePart = MultipartBody.Part.createFormData(
            "file",
            "photo.jpg",
            bytes.toRequestBody("image/jpeg".toMediaType()),
        )
        fun field(v: String?): RequestBody? = v?.toRequestBody(text)
        api.uploadPhoto(
            file = filePart,
            kind = kind.toRequestBody(text),
            noteId = field(noteId),
            partId = field(partId),
            bikeId = field(bikeId),
        )
    }.onOk {
        if (kind == PhotoKind.BIKE) notifyChanged(DataChange.Bikes) else notifyChanged(DataChange.Notes)
    }

    suspend fun deletePhoto(id: String): ApiResult<Unit> = callUnit { api.deletePhoto(id) }
}
