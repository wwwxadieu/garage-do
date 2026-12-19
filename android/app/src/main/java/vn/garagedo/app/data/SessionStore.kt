package vn.garagedo.app.data

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import vn.garagedo.app.BuildConfig

private val Context.sessionDataStore: DataStore<Preferences> by preferencesDataStore(name = "garage_session")

data class Session(
    val token: String?,
    val displayName: String,
    val email: String,
    val baseUrlOverride: String?,
) {
    val isLoggedIn: Boolean get() = !token.isNullOrBlank()
    val effectiveBaseUrl: String get() = baseUrlOverride?.takeIf { it.isNotBlank() } ?: BuildConfig.API_BASE_URL
}

class SessionStore(context: Context, scope: CoroutineScope) {
    private val store = context.applicationContext.sessionDataStore

    private object Keys {
        val TOKEN = stringPreferencesKey("token")
        val NAME = stringPreferencesKey("display_name")
        val EMAIL = stringPreferencesKey("email")
        val BASE_URL = stringPreferencesKey("base_url_override")
    }

    /** null while the DataStore is still loading. */
    val session: StateFlow<Session?> = store.data
        .map { p ->
            Session(
                token = p[Keys.TOKEN],
                displayName = p[Keys.NAME] ?: "",
                email = p[Keys.EMAIL] ?: "",
                baseUrlOverride = p[Keys.BASE_URL],
            )
        }
        .stateIn(scope, SharingStarted.Eagerly, null)

    val token: String? get() = session.value?.token

    val baseUrl: HttpUrl
        get() = (session.value?.effectiveBaseUrl ?: BuildConfig.API_BASE_URL).toHttpUrlOrNull()
            ?: BuildConfig.API_BASE_URL.toHttpUrlOrNull()
            ?: "https://localhost/".toHttpUrlOrNull()!!

    fun absoluteUrl(path: String): String {
        val base = baseUrl.toString().trimEnd('/')
        return base + "/" + path.trimStart('/')
    }

    suspend fun saveLogin(token: String, user: User) {
        store.edit {
            it[Keys.TOKEN] = token
            it[Keys.NAME] = user.displayName
            it[Keys.EMAIL] = user.email
        }
    }

    suspend fun saveUser(user: User) {
        store.edit {
            it[Keys.NAME] = user.displayName
            it[Keys.EMAIL] = user.email
        }
    }

    suspend fun logout() {
        store.edit {
            it.remove(Keys.TOKEN)
        }
    }

    suspend fun setBaseUrlOverride(url: String?) {
        store.edit {
            if (url.isNullOrBlank()) it.remove(Keys.BASE_URL) else it[Keys.BASE_URL] = normalizeBaseUrl(url)
        }
    }

    companion object {
        fun normalizeBaseUrl(raw: String): String {
            var u = raw.trim()
            if (!u.startsWith("http://") && !u.startsWith("https://")) u = "https://$u"
            if (!u.endsWith("/")) u += "/"
            return u
        }
    }
}
