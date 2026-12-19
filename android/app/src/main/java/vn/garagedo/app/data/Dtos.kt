package vn.garagedo.app.data

import kotlinx.serialization.Serializable

// ---------- Errors ----------
@Serializable
data class ErrorBody(val code: String = "internal", val message: String = "")

@Serializable
data class ErrorEnvelope(val error: ErrorBody? = null)

// ---------- Auth / user ----------
@Serializable
data class RegisterRequest(val email: String, val password: String, val displayName: String)

@Serializable
data class LoginRequest(val email: String, val password: String)

@Serializable
data class User(
    val id: String,
    val email: String = "",
    val displayName: String = "",
    val createdAt: String? = null,
)

@Serializable
data class AuthResponse(val token: String, val user: User)

@Serializable
data class UpdateMeRequest(val displayName: String? = null)

@Serializable
data class Stats(val bikes: Int = 0, val notes: Int = 0, val spent: Long = 0)

// ---------- Catalog ----------
@Serializable
data class CatalogStatus(
    val updatedAt: String? = null,
    val source: String = "",
    val brandCount: Int = 0,
    val modelCount: Int = 0,
)

@Serializable
data class Brand(val id: String, val name: String)

@Serializable
data class BikeModel(
    val id: String,
    val brandId: String? = null,
    val brandName: String? = null,
    val name: String,
    val type: String? = null,
    val years: String? = null,
    val cc: Int? = null,
    /** Bike style enum (see [BikeStyles]); unknown/missing → "other". */
    val style: String = BikeStyles.OTHER,
    /** Absolute https URL (Wikimedia) — external host, loaded without auth. */
    val imageUrl: String? = null,
    val imageCredit: String? = null,
    val imageSourceUrl: String? = null,
) {
    val styleKey: String get() = BikeStyles.normalize(style)
}

/** GET /catalog/styles item. */
@Serializable
data class StyleCount(val key: String = BikeStyles.OTHER, val label: String = "", val count: Int = 0)

/** Style enum keys in API order (v1.1). Labels live in ui.common.Labels. */
object BikeStyles {
    const val OTHER = "other"
    val KEYS: List<String> = listOf(
        "sport", "naked", "scooter", "underbone", "adventure",
        "touring", "cruiser", "classic", "offroad", OTHER,
    )

    fun normalize(key: String?): String = if (key != null && key in KEYS) key else OTHER
}

// ---------- Bikes ----------
@Serializable
data class Bike(
    val id: String,
    val brandName: String = "",
    val modelName: String = "",
    val modelId: String? = null,
    val year: Int? = null,
    val color: String? = null,
    val nickname: String? = null,
    val coverPhotoId: String? = null,
    val noteCount: Int = 0,
    val createdAt: String? = null,
    val updatedAt: String? = null,
    val style: String = BikeStyles.OTHER,
    /** From the linked catalog model; null for manual bikes. External URL. */
    val modelImageUrl: String? = null,
) {
    val styleKey: String get() = BikeStyles.normalize(style)
    val displayName: String
        get() = nickname?.takeIf { it.isNotBlank() } ?: "$brandName $modelName".trim()
    val fullModel: String
        get() = "$brandName $modelName".trim()
}

@Serializable
data class CreateBikeRequest(
    val brandName: String,
    val modelName: String,
    val modelId: String? = null,
    val year: Int? = null,
    val color: String? = null,
    val nickname: String? = null,
    /** Optional; omitted (null) → server copies the model's style, or "other" for manual bikes. */
    val style: String? = null,
)

@Serializable
data class UpdateBikeRequest(val style: String? = null)

// ---------- Notes ----------
object NoteStatus {
    const val PLANNING = "planning"
    const val IN_PROGRESS = "in_progress"
    const val DONE = "done"
}

@Serializable
data class NoteSummary(
    val id: String,
    val bikeId: String = "",
    val title: String = "",
    val snippet: String = "",
    val status: String = NoteStatus.PLANNING,
    val partCount: Int = 0,
    val installedCount: Int = 0,
    val boughtCount: Int = 0,
    val plannedCount: Int = 0,
    val total: Long = 0,
    val spent: Long = 0,
    val updatedAt: String? = null,
)

@Serializable
data class Note(
    val id: String,
    val bikeId: String = "",
    val title: String = "",
    val snippet: String = "",
    val status: String = NoteStatus.PLANNING,
    val partCount: Int = 0,
    val installedCount: Int = 0,
    val boughtCount: Int = 0,
    val plannedCount: Int = 0,
    val total: Long = 0,
    val spent: Long = 0,
    val updatedAt: String? = null,
    val body: String = "",
    val bikeName: String = "",
    val parts: List<Part> = emptyList(),
    val photos: List<Photo> = emptyList(),
    val installedTotal: Long = 0,
    val boughtTotal: Long = 0,
    val plannedTotal: Long = 0,
)

@Serializable
data class CreateNoteRequest(val title: String, val body: String? = null)

@Serializable
data class UpdateNoteRequest(
    val title: String? = null,
    val body: String? = null,
    /** planning | in_progress | done — sets a manual status (auto off). */
    val status: String? = null,
    /** true = back to computed status. */
    val statusAuto: Boolean? = null,
)

// ---------- Parts ----------
object PartStatus {
    const val PLANNED = "planned"
    const val BOUGHT = "bought"
    const val INSTALLED = "installed"

    fun next(status: String): String = when (status) {
        PLANNED -> BOUGHT
        BOUGHT -> INSTALLED
        else -> PLANNED
    }
}

@Serializable
data class Part(
    val id: String,
    val noteId: String = "",
    val name: String = "",
    val category: String = "other",
    val price: Long = 0,
    val quantity: Int = 1,
    val shop: String? = null,
    val link: String? = null,
    val status: String = PartStatus.PLANNED,
    val note: String? = null,
    val position: Int = 0,
    val createdAt: String? = null,
    val updatedAt: String? = null,
) {
    val lineTotal: Long get() = price * quantity.coerceAtLeast(1)
}

/**
 * Full part payload. Json uses explicitNulls=false, so null fields are omitted (= unchanged on PATCH);
 * send "" for shop/link/note to clear them (server treats "" as null).
 */
@Serializable
data class PartRequest(
    val name: String,
    val category: String,
    val price: Long,
    val quantity: Int,
    val shop: String?,
    val link: String?,
    val status: String,
    val note: String?,
)

@Serializable
data class PartStatusRequest(val status: String)

@Serializable
data class QuickAddRequest(val text: String)

// ---------- Photos ----------
object PhotoKind {
    const val BEFORE = "before"
    const val AFTER = "after"
    const val PART = "part"
    const val BIKE = "bike"
}

@Serializable
data class Photo(
    val id: String,
    val noteId: String? = null,
    val partId: String? = null,
    val kind: String = PhotoKind.PART,
    val url: String = "",
    val width: Int? = null,
    val height: Int? = null,
    val createdAt: String? = null,
)

@Serializable
data class Health(val ok: Boolean = false, val version: String? = null)
