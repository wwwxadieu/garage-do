package vn.garagedo.app.ui.common

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.TwoWheeler
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.minimumInteractiveComponentSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import vn.garagedo.app.data.NoteStatus
import vn.garagedo.app.data.PartStatus
import vn.garagedo.app.ui.theme.GarageColors
import vn.garagedo.app.ui.theme.GarageText

@Composable
fun SectionHeader(text: String, modifier: Modifier = Modifier, trailing: @Composable (() -> Unit)? = null) {
    Row(
        modifier = modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = text.uppercase(),
            style = GarageText.section,
            color = GarageColors.Muted,
            modifier = Modifier.weight(1f),
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        if (trailing != null) trailing()
    }
}

/** Generic pill used for statuses. */
@Composable
fun Pill(
    text: String,
    fill: Color?,
    border: Color?,
    textColor: Color,
    modifier: Modifier = Modifier,
    onClick: (() -> Unit)? = null,
) {
    val shape = RoundedCornerShape(50)
    var m = if (onClick != null) modifier.minimumInteractiveComponentSize() else modifier
    m = m.clip(shape)
    if (fill != null) m = m.background(fill, shape)
    if (border != null) m = m.border(1.dp, border, shape)
    if (onClick != null) m = m.clickable(role = Role.Button, onClick = onClick)
    Box(
        modifier = m
            .defaultMinSize(minHeight = 26.dp)
            .padding(horizontal = 10.dp, vertical = 4.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(text = text, style = MaterialTheme.typography.labelMedium, color = textColor, maxLines = 1)
    }
}

/** installed = orange filled, bought = blue outlined, planned = grey outlined. */
@Composable
fun PartStatusChip(status: String, modifier: Modifier = Modifier, onClick: (() -> Unit)? = null) {
    val label = Labels.partStatus(status)
    when (status) {
        PartStatus.INSTALLED -> Pill(label, GarageColors.Orange, null, GarageColors.OnOrange, modifier, onClick)
        PartStatus.BOUGHT -> Pill(label, null, GarageColors.Blue, GarageColors.Blue, modifier, onClick)
        else -> Pill(label, null, GarageColors.Grey, GarageColors.Muted, modifier, onClick)
    }
}

@Composable
fun NoteStatusChip(status: String, modifier: Modifier = Modifier) {
    val label = Labels.noteStatus(status)
    when (status) {
        NoteStatus.DONE -> Pill(label, GarageColors.Orange, null, GarageColors.OnOrange, modifier)
        NoteStatus.IN_PROGRESS -> Pill(label, null, GarageColors.Blue, GarageColors.Blue, modifier)
        else -> Pill(label, null, GarageColors.Grey, GarageColors.Muted, modifier)
    }
}

/** Stacked bar: installed (orange) + bought (blue) over total. */
@Composable
fun StackedProgress(
    installed: Long,
    bought: Long,
    total: Long,
    modifier: Modifier = Modifier,
    height: Dp = 6.dp,
) {
    val safeTotal = total.coerceAtLeast(1)
    val fi = (installed.toFloat() / safeTotal).coerceIn(0f, 1f)
    val fb = (bought.toFloat() / safeTotal).coerceIn(0f, 1f - fi)
    val rest = (1f - fi - fb).coerceAtLeast(0f)
    Row(
        modifier = modifier
            .fillMaxWidth()
            .height(height)
            .clip(RoundedCornerShape(50))
            .background(GarageColors.Outline),
    ) {
        if (fi > 0f) Box(Modifier.weight(fi).fillMaxSize().background(GarageColors.Orange))
        if (fb > 0f) Box(Modifier.weight(fb).fillMaxSize().background(GarageColors.Blue))
        if (rest > 0f) Spacer(Modifier.weight(rest))
    }
}

@Composable
fun Dot(color: Color, size: Dp = 8.dp) {
    Box(Modifier.size(size).clip(CircleShape).background(color))
}

@Composable
fun MoneyText(value: Long, modifier: Modifier = Modifier, large: Boolean = false, color: Color = GarageColors.OnSurface) {
    Text(
        text = Fmt.money(value),
        style = if (large) GarageText.monoLarge else GarageText.mono,
        color = color,
        modifier = modifier,
        maxLines = 1,
    )
}

/**
 * Photo from our server (auth header added by the shared OkHttp client only for our host) or an
 * external model image (Wikimedia, no auth). Falls back to the bike line icon on null URL or load error.
 */
@Composable
fun BikePhoto(
    url: String?,
    modifier: Modifier = Modifier,
    iconSize: Dp = 40.dp,
    contentDescription: String? = null,
) {
    var failed by remember(url) { mutableStateOf(false) }
    Box(
        modifier = modifier.background(GarageColors.SurfaceVariant),
        contentAlignment = Alignment.Center,
    ) {
        if (url != null && !failed) {
            AsyncImage(
                model = url,
                contentDescription = contentDescription,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize(),
                onError = { failed = true },
            )
        } else {
            Icon(
                imageVector = Icons.Outlined.TwoWheeler,
                contentDescription = null,
                tint = GarageColors.Muted,
                modifier = Modifier.size(iconSize),
            )
        }
    }
}

@Composable
fun LoadingBox(modifier: Modifier = Modifier) {
    Box(modifier.fillMaxWidth().padding(32.dp), contentAlignment = Alignment.Center) {
        CircularProgressIndicator(color = GarageColors.Orange, strokeWidth = 3.dp)
    }
}

@Composable
fun ErrorBox(message: String, onRetry: (() -> Unit)?, modifier: Modifier = Modifier) {
    Column(
        modifier = modifier.fillMaxWidth().padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Icon(Icons.Outlined.ErrorOutline, contentDescription = null, tint = GarageColors.Error)
        Text(message, style = MaterialTheme.typography.bodyMedium, color = GarageColors.Muted, textAlign = TextAlign.Center)
        if (onRetry != null) {
            OutlinedButton(onClick = onRetry) { Text("THỬ LẠI") }
        }
    }
}

@Composable
fun EmptyBox(message: String, modifier: Modifier = Modifier, action: @Composable (() -> Unit)? = null) {
    Column(
        modifier = modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 32.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Icon(Icons.Outlined.TwoWheeler, contentDescription = null, tint = GarageColors.Outline, modifier = Modifier.size(48.dp))
        Text(message, style = MaterialTheme.typography.bodyMedium, color = GarageColors.Muted, textAlign = TextAlign.Center)
        if (action != null) action()
    }
}

@Composable
fun HSpace(w: Dp) = Spacer(Modifier.width(w))

@Composable
fun VSpace(h: Dp) = Spacer(Modifier.height(h))
