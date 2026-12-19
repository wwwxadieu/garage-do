package vn.garagedo.app.ui.common

import androidx.activity.ComponentActivity
import androidx.compose.runtime.Composable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelStoreOwner
import androidx.lifecycle.viewmodel.compose.LocalViewModelStoreOwner
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import vn.garagedo.app.AppContainer
import vn.garagedo.app.GarageApp

/** Activity-level ViewModelStoreOwner: ViewModels stored here survive navigation + fold/unfold layout switches. */
val LocalActivityVmOwner = staticCompositionLocalOf<ViewModelStoreOwner?> { null }

@Composable
fun appContainer(): AppContainer = (LocalContext.current.applicationContext as GarageApp).container

/** ViewModel scoped to the current nav destination. */
@Composable
inline fun <reified VM : ViewModel> screenViewModel(
    key: String? = null,
    crossinline create: (AppContainer) -> VM,
): VM {
    val container = appContainer()
    val owner = checkNotNull(LocalViewModelStoreOwner.current) { "No ViewModelStoreOwner" }
    return viewModel(
        viewModelStoreOwner = owner,
        key = key,
        factory = viewModelFactory { initializer { create(container) } },
    )
}

/** ViewModel scoped to the Activity (shared between single-pane and two-pane layouts). */
@Composable
inline fun <reified VM : ViewModel> activityViewModel(
    key: String? = null,
    crossinline create: (AppContainer) -> VM,
): VM {
    val container = appContainer()
    val owner = LocalActivityVmOwner.current
        ?: (LocalContext.current as? ComponentActivity)
        ?: checkNotNull(LocalViewModelStoreOwner.current) { "No ViewModelStoreOwner" }
    return viewModel(
        viewModelStoreOwner = owner,
        key = key,
        factory = viewModelFactory { initializer { create(container) } },
    )
}
