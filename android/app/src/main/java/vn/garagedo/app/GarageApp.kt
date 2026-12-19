package vn.garagedo.app

import android.app.Application
import coil.ImageLoader
import coil.ImageLoaderFactory
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import vn.garagedo.app.data.GarageRepository
import vn.garagedo.app.data.Network
import vn.garagedo.app.data.SessionStore

/** Manual DI container (no Hilt). */
class AppContainer(app: Application) {
    /** Outlives screens: used for autosave flush and delayed deletes. */
    val appScope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    val session = SessionStore(app, appScope)
    val network = Network(session, appScope)
    val repository = GarageRepository(app, network, session)
}

class GarageApp : Application(), ImageLoaderFactory {
    lateinit var container: AppContainer
        private set

    override fun onCreate() {
        super.onCreate()
        container = AppContainer(this)
    }

    override fun newImageLoader(): ImageLoader =
        ImageLoader.Builder(this)
            .okHttpClient(container.network.baseClient)
            .crossfade(true)
            .build()
}
