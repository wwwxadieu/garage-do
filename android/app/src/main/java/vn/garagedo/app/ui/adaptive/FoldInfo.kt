package vn.garagedo.app.ui.adaptive

import androidx.compose.runtime.Immutable
import androidx.window.layout.FoldingFeature
import androidx.window.layout.WindowLayoutInfo

/** Hinge information in window pixel coordinates. */
@Immutable
data class FoldInfo(
    val hasHinge: Boolean = false,
    val left: Int = 0,
    val top: Int = 0,
    val right: Int = 0,
    val bottom: Int = 0,
    /** Vertical hinge that physically separates content (e.g. dual-screen / visible hinge). */
    val isVerticalSeparating: Boolean = false,
    /** Horizontal hinge, half opened: tabletop / Flex mode. */
    val isTabletop: Boolean = false,
    /** Vertical hinge, half opened: book mode. */
    val isBook: Boolean = false,
) {
    companion object {
        val None = FoldInfo()
    }
}

fun WindowLayoutInfo?.toFoldInfo(): FoldInfo {
    val feature = this?.displayFeatures?.filterIsInstance<FoldingFeature>()?.firstOrNull() ?: return FoldInfo.None
    val b = feature.bounds
    val vertical = feature.orientation == FoldingFeature.Orientation.VERTICAL
    val halfOpened = feature.state == FoldingFeature.State.HALF_OPENED
    return FoldInfo(
        hasHinge = true,
        left = b.left,
        top = b.top,
        right = b.right,
        bottom = b.bottom,
        isVerticalSeparating = vertical && (feature.isSeparating || halfOpened),
        isTabletop = !vertical && halfOpened,
        isBook = vertical && halfOpened,
    )
}
