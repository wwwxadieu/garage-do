package vn.garagedo.app.ui.common

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SelectableChipColors
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import vn.garagedo.app.ui.theme.GarageColors

@Composable
private fun styleChipColors(): SelectableChipColors = FilterChipDefaults.filterChipColors(
    selectedContainerColor = GarageColors.Orange,
    selectedLabelColor = GarageColors.OnOrange,
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun StyleChip(option: StyleOption, selected: Boolean, onClick: () -> Unit) {
    FilterChip(
        selected = selected,
        onClick = onClick,
        label = {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(option.label)
                val count = option.count
                if (count != null) {
                    Text(
                        " $count",
                        style = MaterialTheme.typography.labelSmall,
                        color = if (selected) GarageColors.OnOrange.copy(alpha = 0.7f) else GarageColors.Muted,
                    )
                }
            }
        },
        colors = styleChipColors(),
    )
}

/**
 * Horizontal filter row: "Tất cả" + one chip per style. Tapping the active chip clears the filter
 * (same as the web StyleChips with showAll).
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun StyleFilterRow(
    options: List<StyleOption>,
    selected: String?,
    onSelect: (String?) -> Unit,
    modifier: Modifier = Modifier,
    allLabel: String = "Tất cả",
) {
    LazyRow(
        modifier = modifier,
        contentPadding = PaddingValues(horizontal = 16.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        item(key = "style-all") {
            FilterChip(
                selected = selected == null,
                onClick = { onSelect(null) },
                label = { Text(allLabel) },
                colors = styleChipColors(),
            )
        }
        items(options, key = { "style-" + it.key }) { o ->
            val on = selected == o.key
            StyleChip(o, on, onClick = { onSelect(if (on) null else o.key) })
        }
    }
}

/** Single-choice selector (no "Tất cả"), horizontally scrolling — for compact forms. */
@Composable
fun StyleSelectorRow(
    selected: String,
    onSelect: (String) -> Unit,
    modifier: Modifier = Modifier,
    contentPadding: PaddingValues = PaddingValues(0.dp),
) {
    LazyRow(
        modifier = modifier,
        contentPadding = contentPadding,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        items(Labels.styles, key = { it.key }) { o ->
            StyleChip(o, selected == o.key, onClick = { onSelect(o.key) })
        }
    }
}

/** Single-choice selector (no "Tất cả"), wrapping — for dialogs. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun StyleSelectorFlow(
    selected: String,
    onSelect: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    FlowRow(
        modifier = modifier,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Labels.styles.forEach { o ->
            StyleChip(o, selected == o.key, onClick = { onSelect(o.key) })
        }
    }
}

/** Small uppercase style tag, e.g. on model rows and bike cards. */
@Composable
fun StyleTag(
    style: String?,
    modifier: Modifier = Modifier,
    solid: Boolean = false,
) {
    val shape = RoundedCornerShape(6.dp)
    val bg: Color = if (solid) GarageColors.Background.copy(alpha = 0.78f) else Color.Transparent
    Text(
        text = Labels.style(style).uppercase(),
        style = MaterialTheme.typography.labelSmall,
        color = GarageColors.Orange,
        maxLines = 1,
        modifier = modifier
            .background(bg, shape)
            .border(1.dp, GarageColors.Orange.copy(alpha = 0.45f), shape)
            .padding(horizontal = 6.dp, vertical = 2.dp),
    )
}
