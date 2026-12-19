package vn.garagedo.app.ui.garage

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.outlined.Category
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.PhotoCamera
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import vn.garagedo.app.data.Bike
import vn.garagedo.app.ui.common.BikePhoto
import vn.garagedo.app.ui.common.EmptyBox
import vn.garagedo.app.ui.common.ErrorBox
import vn.garagedo.app.ui.common.Fmt
import vn.garagedo.app.ui.common.LoadingBox
import vn.garagedo.app.ui.common.NoteCard
import vn.garagedo.app.ui.common.SectionHeader
import vn.garagedo.app.ui.common.StyleFilterRow
import vn.garagedo.app.ui.common.StyleSelectorFlow
import vn.garagedo.app.ui.common.StyleTag
import vn.garagedo.app.ui.common.activityViewModel
import vn.garagedo.app.ui.common.appContainer
import vn.garagedo.app.ui.theme.GarageColors
import vn.garagedo.app.ui.theme.GarageText

@Composable
fun GarageScreen(
    onOpenNote: (String) -> Unit,
    onAddBike: () -> Unit,
    onOpenAccount: () -> Unit,
    selectedNoteId: String?,
    modifier: Modifier = Modifier,
) {
    val vm = activityViewModel { GarageViewModel(it.repository) }
    val state by vm.state.collectAsStateWithLifecycle()
    val session by appContainer().session.session.collectAsStateWithLifecycle()
    val snackbar = remember { SnackbarHostState() }

    LaunchedEffect(vm) {
        vm.messages.collect { snackbar.showSnackbar(it) }
    }

    Scaffold(
        modifier = modifier,
        containerColor = GarageColors.Background,
        snackbarHost = { SnackbarHost(snackbar) },
        floatingActionButton = {
            if (state.selectedBike != null) {
                ExtendedFloatingActionButton(
                    onClick = { vm.createNote(onOpenNote) },
                    containerColor = GarageColors.Orange,
                    contentColor = GarageColors.OnOrange,
                    icon = { Icon(Icons.Filled.Add, contentDescription = null) },
                    text = { Text("GHI CHÚ MỚI", style = MaterialTheme.typography.labelLarge) },
                    expanded = !state.creatingNote,
                )
            }
        },
    ) { padding ->
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(
                top = padding.calculateTopPadding() + 8.dp,
                bottom = padding.calculateBottomPadding() + 96.dp,
            ),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            item(key = "header") {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(start = 20.dp, end = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(Modifier.weight(1f)) {
                        Text(
                            "Chào, ${session?.displayName?.ifBlank { null } ?: "biker"}",
                            style = MaterialTheme.typography.bodyMedium,
                            color = GarageColors.Muted,
                        )
                        Text("GARAGE", style = MaterialTheme.typography.headlineLarge, color = GarageColors.OnSurface)
                    }
                    IconButton(onClick = onOpenAccount) {
                        Icon(Icons.Outlined.Settings, contentDescription = "Cài đặt tài khoản", tint = GarageColors.Muted)
                    }
                }
            }
            item(key = "stats") {
                StatsRow(
                    bikes = state.stats?.bikes ?: state.bikes.size,
                    notes = state.stats?.notes ?: 0,
                    spent = state.stats?.spent ?: 0L,
                    modifier = Modifier.padding(horizontal = 20.dp),
                )
            }
            item(key = "bikes-header") {
                SectionHeader("Xe của tôi", Modifier.padding(start = 20.dp, end = 20.dp, top = 8.dp))
            }
            val ownedStyles = state.ownedStyles
            if (ownedStyles.size > 1) {
                item(key = "bike-styles") {
                    StyleFilterRow(
                        options = ownedStyles,
                        selected = state.styleFilter,
                        onSelect = vm::setStyleFilter,
                    )
                }
            }
            item(key = "bikes") {
                when {
                    state.loading && state.bikes.isEmpty() -> LoadingBox()
                    state.error != null && state.bikes.isEmpty() -> ErrorBox(state.error ?: "", onRetry = vm::refresh)
                    else -> BikeRow(
                        bikes = state.visibleBikes,
                        selectedId = state.selectedBikeId,
                        onSelect = vm::selectBike,
                        onAdd = onAddBike,
                        onDelete = vm::deleteBike,
                        onSetCover = vm::setBikeCover,
                        onSetStyle = vm::setBikeStyle,
                    )
                }
            }
            if (!state.loading && state.bikes.isEmpty() && state.error == null) {
                item(key = "empty-garage") {
                    EmptyBox("Chưa có xe nào — thêm chiếc đầu tiên nhé")
                }
            }
            val bike = state.selectedBike
            if (bike != null) {
                item(key = "notes-header") {
                    SectionHeader(
                        "Ghi chú độ · ${bike.displayName}",
                        Modifier.padding(start = 20.dp, end = 20.dp, top = 8.dp),
                    )
                }
                when {
                    state.notesLoading && state.notes.isEmpty() -> item(key = "notes-loading") { LoadingBox() }
                    state.notesError != null && state.notes.isEmpty() -> item(key = "notes-error") {
                        ErrorBox(state.notesError ?: "", onRetry = { vm.loadNotes() })
                    }
                    state.notes.isEmpty() -> item(key = "notes-empty") {
                        EmptyBox("Chưa có ghi chú độ nào cho xe này. Bấm \"Ghi chú mới\" để bắt đầu.")
                    }
                    else -> items(state.notes, key = { it.id }) { note ->
                        NoteCard(
                            note = note,
                            onClick = { onOpenNote(note.id) },
                            selected = note.id == selectedNoteId,
                            modifier = Modifier.padding(horizontal = 16.dp),
                        )
                    }
                }
            }
        }
    }
}

@Composable
fun StatsRow(bikes: Int, notes: Int, spent: Long, modifier: Modifier = Modifier) {
    Row(modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        StatTile("Xe", bikes.toString(), Modifier.weight(1f))
        StatTile("Ghi chú", notes.toString(), Modifier.weight(1f))
        StatTile("Đã chi", Fmt.moneyShort(spent), Modifier.weight(1.4f), highlight = true)
    }
}

@Composable
private fun StatTile(label: String, value: String, modifier: Modifier, highlight: Boolean = false) {
    Surface(
        modifier = modifier,
        color = GarageColors.Surface,
        shape = RoundedCornerShape(12.dp),
        border = BorderStroke(1.dp, GarageColors.Outline),
    ) {
        Column(Modifier.padding(horizontal = 12.dp, vertical = 10.dp)) {
            Text(label.uppercase(), style = MaterialTheme.typography.labelSmall, color = GarageColors.Muted)
            Text(
                value,
                style = GarageText.monoLarge.copy(fontSize = MaterialTheme.typography.titleLarge.fontSize),
                color = if (highlight) GarageColors.Orange else GarageColors.OnSurface,
                maxLines = 1,
            )
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun BikeRow(
    bikes: List<Bike>,
    selectedId: String?,
    onSelect: (String) -> Unit,
    onAdd: () -> Unit,
    onDelete: (String) -> Unit,
    onSetCover: (String, android.net.Uri) -> Unit,
    onSetStyle: (String, String) -> Unit,
) {
    val repo = appContainer().repository
    var menuFor by rememberSaveable { mutableStateOf<String?>(null) }
    var confirmDelete by rememberSaveable { mutableStateOf<String?>(null) }
    var coverFor by rememberSaveable { mutableStateOf<String?>(null) }
    var restyleFor by rememberSaveable { mutableStateOf<String?>(null) }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        val id = coverFor
        if (uri != null && id != null) onSetCover(id, uri)
        coverFor = null
    }

    LazyRow(
        contentPadding = PaddingValues(horizontal = 16.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        items(bikes, key = { it.id }) { bike ->
            val selected = bike.id == selectedId
            Box {
                Column(
                    modifier = Modifier
                        .width(168.dp)
                        .clip(RoundedCornerShape(14.dp))
                        .background(GarageColors.Surface)
                        .border(
                            width = if (selected) 2.dp else 1.dp,
                            color = if (selected) GarageColors.Orange else GarageColors.Outline,
                            shape = RoundedCornerShape(14.dp),
                        )
                        .combinedClickable(
                            onClick = { onSelect(bike.id) },
                            onLongClick = { menuFor = bike.id },
                            onLongClickLabel = "Tuỳ chọn xe",
                        ),
                ) {
                    // Priority: own cover photo → catalog model image (external) → line icon.
                    BikePhoto(
                        url = bike.coverPhotoId?.let { repo.photoUrl(it) } ?: bike.modelImageUrl,
                        contentDescription = bike.fullModel,
                        modifier = Modifier.fillMaxWidth().aspectRatio(16f / 10f),
                    )
                    Column(Modifier.padding(horizontal = 12.dp, vertical = 10.dp)) {
                        StyleTag(bike.styleKey, modifier = Modifier.padding(bottom = 4.dp))
                        Text(
                            bike.displayName,
                            style = MaterialTheme.typography.titleSmall,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Text(
                            listOfNotNull(
                                bike.fullModel.takeIf { bike.nickname?.isNotBlank() == true },
                                bike.year?.toString(),
                                "${bike.noteCount} ghi chú",
                            ).joinToString(" · "),
                            style = MaterialTheme.typography.bodySmall,
                            color = GarageColors.Muted,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
                DropdownMenu(expanded = menuFor == bike.id, onDismissRequest = { menuFor = null }) {
                    DropdownMenuItem(
                        text = { Text("Đổi ảnh xe") },
                        leadingIcon = { Icon(Icons.Outlined.PhotoCamera, contentDescription = null) },
                        onClick = {
                            menuFor = null
                            coverFor = bike.id
                            picker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
                        },
                    )
                    DropdownMenuItem(
                        text = { Text("Đổi kiểu xe") },
                        leadingIcon = { Icon(Icons.Outlined.Category, contentDescription = null) },
                        onClick = {
                            menuFor = null
                            restyleFor = bike.id
                        },
                    )
                    DropdownMenuItem(
                        text = { Text("Xoá xe", color = GarageColors.Error) },
                        leadingIcon = { Icon(Icons.Outlined.Delete, contentDescription = null, tint = GarageColors.Error) },
                        onClick = {
                            menuFor = null
                            confirmDelete = bike.id
                        },
                    )
                }
            }
        }
        item(key = "add-bike") {
            Column(
                modifier = Modifier
                    .width(132.dp)
                    .height(168.dp)
                    .clip(RoundedCornerShape(14.dp))
                    .border(1.dp, GarageColors.Outline, RoundedCornerShape(14.dp))
                    .combinedClickable(onClick = onAdd),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center,
            ) {
                Icon(Icons.Filled.Add, contentDescription = null, tint = GarageColors.Orange, modifier = Modifier.size(32.dp))
                Text("Thêm xe", style = MaterialTheme.typography.titleSmall, color = GarageColors.OnSurface)
            }
        }
    }

    val restyling = bikes.firstOrNull { it.id == restyleFor }
    if (restyling != null) {
        StyleDialog(
            bike = restyling,
            onDismiss = { restyleFor = null },
            onSave = { style ->
                onSetStyle(restyling.id, style)
                restyleFor = null
            },
        )
    }

    val deleting = bikes.firstOrNull { it.id == confirmDelete }
    if (deleting != null) {
        AlertDialog(
            onDismissRequest = { confirmDelete = null },
            title = { Text("Xoá ${deleting.displayName}?") },
            text = { Text("Toàn bộ ghi chú, món đồ và ảnh của xe này sẽ bị xoá vĩnh viễn.") },
            confirmButton = {
                TextButton(onClick = {
                    onDelete(deleting.id)
                    confirmDelete = null
                }) { Text("XOÁ", color = GarageColors.Error) }
            },
            dismissButton = {
                TextButton(onClick = { confirmDelete = null }) { Text("HUỶ") }
            },
            containerColor = GarageColors.SurfaceVariant,
        )
    }
}

/** "Đổi kiểu xe" dialog → PATCH /bikes/:id { style }. */
@Composable
private fun StyleDialog(bike: Bike, onDismiss: () -> Unit, onSave: (String) -> Unit) {
    var value by rememberSaveable(bike.id) { mutableStateOf(bike.styleKey) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Đổi kiểu xe") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(bike.displayName, style = MaterialTheme.typography.bodyMedium, color = GarageColors.Muted)
                StyleSelectorFlow(selected = value, onSelect = { value = it })
            }
        },
        confirmButton = {
            TextButton(
                onClick = { onSave(value) },
                enabled = value != bike.styleKey,
            ) { Text("LƯU", color = if (value != bike.styleKey) GarageColors.Orange else GarageColors.Muted) }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("HUỶ") }
        },
        containerColor = GarageColors.SurfaceVariant,
    )
}
