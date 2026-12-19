package vn.garagedo.app.ui.common

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelStore
import androidx.lifecycle.ViewModelStoreOwner

/**
 * Lives in the Activity's ViewModelStore (survives configuration changes) and owns a child
 * ViewModelStore for the signed-in session. Switching account (or logging out) clears it so no
 * data of the previous user leaks into the next session.
 */
class ShellScopeViewModel : ViewModel() {
    private var store = ViewModelStore()
    private var key: String? = null

    fun ownerFor(sessionKey: String): ViewModelStoreOwner {
        if (sessionKey != key) {
            store.clear()
            store = ViewModelStore()
            key = sessionKey
        }
        val current = store
        return object : ViewModelStoreOwner {
            override val viewModelStore: ViewModelStore = current
        }
    }

    fun reset() {
        store.clear()
        store = ViewModelStore()
        key = null
    }

    override fun onCleared() {
        store.clear()
    }
}
