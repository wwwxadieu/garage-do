package vn.garagedo.app.ui.common

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import vn.garagedo.app.data.NoteSummary
import vn.garagedo.app.ui.theme.GarageColors

@Composable
fun NoteCard(
    note: NoteSummary,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    bikeLabel: String? = null,
    selected: Boolean = false,
) {
    Card(
        onClick = onClick,
        modifier = modifier.fillMaxWidth(),
        shape = RoundedCornerShape(14.dp),
        colors = CardDefaults.cardColors(
            containerColor = if (selected) GarageColors.SurfaceVariant else GarageColors.Surface,
            contentColor = GarageColors.OnSurface,
        ),
        border = BorderStroke(1.dp, if (selected) GarageColors.Orange else GarageColors.Outline),
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (bikeLabel != null) {
                Text(
                    bikeLabel.uppercase(),
                    style = MaterialTheme.typography.labelSmall,
                    color = GarageColors.Orange,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    note.title.ifBlank { "Không có tiêu đề" },
                    style = MaterialTheme.typography.titleMedium,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f).padding(end = 8.dp),
                )
                NoteStatusChip(note.status)
            }
            if (note.snippet.isNotBlank()) {
                Text(
                    note.snippet,
                    style = MaterialTheme.typography.bodyMedium,
                    color = GarageColors.Muted,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            if (note.partCount > 0) {
                StackedProgress(
                    installed = note.installedCount.toLong(),
                    bought = note.boughtCount.toLong(),
                    total = note.partCount.toLong(),
                )
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    "${note.partCount} món · ${note.installedCount} đã lắp · ${note.boughtCount} đã mua",
                    style = MaterialTheme.typography.bodySmall,
                    color = GarageColors.Muted,
                    modifier = Modifier.weight(1f),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                MoneyText(note.total)
            }
            val updated = Fmt.relative(note.updatedAt)
            if (updated.isNotEmpty()) {
                Text("Sửa $updated", style = MaterialTheme.typography.bodySmall, color = GarageColors.Grey)
            }
        }
    }
}
