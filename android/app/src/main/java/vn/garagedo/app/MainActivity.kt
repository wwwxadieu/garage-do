package vn.garagedo.app

import android.graphics.Color
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.material3.windowsizeclass.ExperimentalMaterial3WindowSizeClassApi
import androidx.compose.material3.windowsizeclass.calculateWindowSizeClass
import androidx.compose.runtime.getValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.window.layout.WindowInfoTracker
import vn.garagedo.app.ui.AppRoot
import vn.garagedo.app.ui.adaptive.toFoldInfo
import vn.garagedo.app.ui.theme.GarageTheme

class MainActivity : ComponentActivity() {

    @OptIn(ExperimentalMaterial3WindowSizeClassApi::class)
    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
        )
        super.onCreate(savedInstanceState)
        val layoutInfoFlow = WindowInfoTracker.getOrCreate(this).windowLayoutInfo(this)
        setContent {
            GarageTheme {
                val windowSize = calculateWindowSizeClass(this)
                val layoutInfo by layoutInfoFlow.collectAsStateWithLifecycle(initialValue = null)
                AppRoot(
                    windowSizeClass = windowSize,
                    foldInfo = layoutInfo.toFoldInfo(),
                )
            }
        }
    }
}
