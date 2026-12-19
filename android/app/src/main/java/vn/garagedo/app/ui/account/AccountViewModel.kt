package vn.garagedo.app.ui.account

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.launch
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import vn.garagedo.app.BuildConfig
import vn.garagedo.app.data.ApiResult
import vn.garagedo.app.data.GarageRepository
import vn.garagedo.app.data.SessionStore

class AccountViewModel(private val repo: GarageRepository) : ViewModel() {
    private val session = repo.session

    var displayName by mutableStateOf(session.session.value?.displayName ?: "")
    var email by mutableStateOf(session.session.value?.email ?: "")
        private set
    var serverUrl by mutableStateOf(session.session.value?.baseUrlOverride ?: "")
    var savingName by mutableStateOf(false)
        private set
    var checking by mutableStateOf(false)
        private set
    var message by mutableStateOf<String?>(null)

    val defaultUrl: String = BuildConfig.API_BASE_URL
    val effectiveUrl: String get() = session.session.value?.effectiveBaseUrl ?: BuildConfig.API_BASE_URL

    init {
        viewModelScope.launch {
            val r = repo.me()
            if (r is ApiResult.Ok) {
                displayName = r.value.displayName
                email = r.value.email
            }
        }
    }

    fun saveName() {
        val n = displayName.trim()
        if (n.isEmpty() || n.length > 40) {
            message = "Tên hiển thị cần 1–40 ký tự."
            return
        }
        savingName = true
        viewModelScope.launch {
            message = when (val r = repo.updateDisplayName(n)) {
                is ApiResult.Ok -> "Đã lưu tên hiển thị"
                is ApiResult.Err -> r.message
            }
            savingName = false
        }
    }

    fun saveServerUrl() {
        val raw = serverUrl.trim()
        if (raw.isNotEmpty() && SessionStore.normalizeBaseUrl(raw).toHttpUrlOrNull() == null) {
            message = "Địa chỉ server không hợp lệ."
            return
        }
        viewModelScope.launch {
            session.setBaseUrlOverride(raw.ifEmpty { null })
            serverUrl = if (raw.isEmpty()) "" else SessionStore.normalizeBaseUrl(raw)
            message = if (raw.isEmpty()) "Đã dùng lại server mặc định" else "Đã lưu địa chỉ server"
        }
    }

    fun resetServerUrl() {
        serverUrl = ""
        saveServerUrl()
    }

    fun checkConnection() {
        checking = true
        viewModelScope.launch {
            message = when (val r = repo.health()) {
                is ApiResult.Ok ->
                    if (r.value.ok) "Kết nối tốt · server v${r.value.version ?: "?"}"
                    else "Máy chủ đang khởi động, cơ sở dữ liệu chưa sẵn sàng."
                is ApiResult.Err -> r.message
            }
            checking = false
        }
    }

    fun logout() {
        viewModelScope.launch { repo.logout() }
    }
}
