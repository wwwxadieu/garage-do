package vn.garagedo.app.ui.adaptive

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInWindow
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.dp
import kotlin.math.roundToInt
import vn.garagedo.app.ui.theme.GarageColors

/**
 * Two-pane list–detail. If the device reports a separating vertical hinge, the split happens
 * exactly at the hinge bounds (no content under the hinge); otherwise the list takes ~40%
 * (clamped 320–440dp) with a 1dp divider.
 */
@Composable
fun ListDetailLayout(
    fold: FoldInfo,
    list: @Composable () -> Unit,
    detail: @Composable () -> Unit,
    modifier: Modifier = Modifier,
) {
    val density = LocalDensity.current
    var originX by remember { mutableIntStateOf(0) }
    var widthPx by remember { mutableIntStateOf(0) }

    val hingeStart = fold.left - originX
    val hingeWidth = (fold.right - fold.left).coerceAtLeast(0)
    val minPanePx = with(density) { 240.dp.roundToPx() }
    val useHinge = fold.isVerticalSeparating &&
        widthPx > 0 &&
        hingeStart >= minPanePx &&
        hingeStart + hingeWidth <= widthPx - minPanePx

    val listWidthPx: Int
    val gapPx: Int
    if (useHinge) {
        listWidthPx = hingeStart
        gapPx = hingeWidth
    } else {
        val min = with(density) { 320.dp.roundToPx() }
        val max = with(density) { 440.dp.roundToPx() }
        listWidthPx = if (widthPx > 0) (widthPx * 0.4f).roundToInt().coerceIn(min, max) else min
        gapPx = with(density) { 1.dp.roundToPx() }.coerceAtLeast(1)
    }

    Row(
        modifier = modifier
            .fillMaxSize()
            .onGloballyPositioned {
                originX = it.positionInWindow().x.roundToInt()
                widthPx = it.size.width
            },
    ) {
        Box(Modifier.width(with(density) { listWidthPx.toDp() }).fillMaxHeight()) { list() }
        Box(
            Modifier
                .width(with(density) { gapPx.toDp() })
                .fillMaxHeight()
                .background(if (useHinge) GarageColors.Background else GarageColors.Outline),
        )
        Box(Modifier.weight(1f).fillMaxHeight()) { detail() }
    }
}
