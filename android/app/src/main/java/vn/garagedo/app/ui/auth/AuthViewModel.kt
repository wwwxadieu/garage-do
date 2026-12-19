package vn.garagedo.app.ui.auth

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.launch
import vn.garagedo.app.data.ApiResult
import vn.garagedo.app.data.GarageRepository

class AuthViewModel(private val repo: GarageRepository) : ViewModel() {
    var isRegister by mutableStateOf(false)
    var name by mutableStateOf("")
    var email by mutableStateOf("")
    var password by mutableStateOf("")
    var loading by mutableStateOf(false)
        private set
    var error by mutableStateOf<String?>(null)
        private set

    fun switchTab(register: Boolean) {
        isRegister = register
        error = null
    }

    private fun validate(): String? {
        if (isRegister && name.isBlank()) return "Nhập tên hiển thị."
        if (isRegister && name.trim().length > 40) return "Tên hiển thị tối đa 40 ký tự."
        if (!email.contains('@') || email.trim().length < 5) return "Email chưa đúng."
        if (password.length < 8) return "Mật khẩu cần ít nhất 8 ký tự."
        return null
    }

    fun submit() {
        if (loading) return
        validate()?.let { error = it; return }
        loading = true
        error = null
        viewModelScope.launch {
            val r = if (isRegister) repo.register(name, email, password) else repo.login(email, password)
            loading = false
            if (r is ApiResult.Err) error = r.message else password = ""
            // On success the session flow switches the app to the main screen.
        }
    }
}
