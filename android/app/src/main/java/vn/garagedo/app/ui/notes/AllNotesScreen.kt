package vn.garagedo.app.ui.notes

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import vn.garagedo.app.data.NoteStatus
import vn.garagedo.app.ui.common.EmptyBox
import vn.garagedo.app.ui.common.ErrorBox
import vn.garagedo.app.ui.common.LoadingBox
import vn.garagedo.app.ui.common.NoteCard
import vn.garagedo.app.ui.common.StyleFilterRow
import vn.garagedo.app.ui.common.activityViewModel
import vn.garagedo.app.ui.common.screenViewModel
import vn.garagedo.app.ui.garage.GarageViewModel
import vn.garagedo.app.ui.theme.GarageColors

@Composable
fun AllNotesScreen(
    onOpenNote: (String) -> Unit,
    selectedNoteId: String?,
    modifier: Modifier = Modifier,
) {
    val vm = screenViewModel { AllNotesViewModel(it.repository) }
    val state by vm.state.collectAsStateWithLifecycle()
    // Style filter is shared with the Garage tab and lives in the Activity-scoped GarageViewModel,
    // so it survives tab switches and fold/unfold (compact ⇄ two-pane).
    val garageVm = activityViewModel { GarageViewModel(it.repository) }
    val garageState by garageVm.state.collectAsStateWithLifecycle()
    val ownedStyles = garageState.ownedStyles
    val styleFilter = garageState.styleFilter
    val filters = listOf(
        null to "Tất cả",
        NoteStatus.PLANNING to "Lên kế hoạch",
        NoteStatus.IN_PROGRESS to "Đang lắp",
        NoteStatus.DONE to "Hoàn thành",
    )

    Scaffold(modifier = modifier, containerColor = GarageColors.Background) { padding ->
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(
                top = padding.calculateTopPadding() + 8.dp,
                bottom = padding.calculateBottomPadding() + 24.dp,
            ),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            item(key = "title") {
                Text(
                    "GHI CHÚ ĐỘ",
                    style = MaterialTheme.typography.headlineLarge,
                    modifier = Modifier.padding(horizontal = 20.dp),
                )
            }
            item(key = "search") {
                OutlinedTextField(
                    value = state.query,
                    onValueChange = vm::setQuery,
                    placeholder = { Text("Tìm theo tên ghi chú, xe…") },
                    leadingIcon = { Icon(Icons.Outlined.Search, contentDescription = null) },
                    singleLine = true,
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp),
                )
            }
            item(key = "filters") {
                LazyRow(
                    contentPadding = PaddingValues(horizontal = 16.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    items(filters, key = { it.second }) { (status, label) ->
                        FilterChip(
                            selected = state.filter == status,
                            onClick = { vm.setFilter(status) },
                            label = { Text(label) },
                            colors = FilterChipDefaults.filterChipColors(
                                selectedContainerColor = GarageColors.Orange,
                                selectedLabelColor = GarageColors.OnOrange,
                            ),
                        )
                    }
                }
            }
            if (ownedStyles.size > 1) {
                item(key = "styles") {
                    StyleFilterRow(
                        options = ownedStyles,
                        selected = styleFilter,
                        onSelect = garageVm::setStyleFilter,
                    )
                }
            }
            val visible = state.visibleFor(styleFilter)
            when {
                state.loading && state.items.isEmpty() -> item(key = "loading") { LoadingBox() }
                state.error != null && state.items.isEmpty() -> item(key = "error") {
                    ErrorBox(state.error ?: "", onRetry = { vm.load() })
                }
                visible.isEmpty() -> item(key = "empty") {
                    EmptyBox(
                        if (state.items.isEmpty()) "Chưa có ghi chú nào. Vào Garage, chọn xe rồi tạo ghi chú mới nhé."
                        else "Không có ghi chú phù hợp.",
                    )
                }
                else -> items(visible, key = { it.note.id }) { item ->
                    NoteCard(
                        note = item.note,
                        bikeLabel = item.bikeName,
                        onClick = { onOpenNote(item.note.id) },
                        selected = item.note.id == selectedNoteId,
                        modifier = Modifier.padding(horizontal = 16.dp),
                    )
                }
            }
        }
    }
}
