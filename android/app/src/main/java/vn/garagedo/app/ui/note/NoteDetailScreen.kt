package vn.garagedo.app.ui.note

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.union
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.outlined.AddAPhoto
import androidx.compose.material.icons.outlined.Bolt
import androidx.compose.material.icons.outlined.ContentCopy
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.Link
import androidx.compose.material.icons.outlined.PhotoCamera
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarDuration
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.SnackbarResult
import androidx.compose.material3.Surface
import androidx.compose.material3.SwipeToDismissBox
import androidx.compose.material3.SwipeToDismissBoxValue
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TextField
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.material3.minimumInteractiveComponentSize
import androidx.compose.material3.rememberSwipeToDismissBoxState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInWindow
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import kotlin.math.roundToInt
import kotlinx.coroutines.launch
import vn.garagedo.app.data.Note
import vn.garagedo.app.data.NoteStatus
import vn.garagedo.app.data.Part
import vn.garagedo.app.data.PartStatus
import vn.garagedo.app.data.PhotoKind
import vn.garagedo.app.ui.adaptive.FoldInfo
import vn.garagedo.app.ui.common.Dot
import vn.garagedo.app.ui.common.ErrorBox
import vn.garagedo.app.ui.common.Fmt
import vn.garagedo.app.ui.common.Labels
import vn.garagedo.app.ui.common.LoadingBox
import vn.garagedo.app.ui.common.MoneyText
import vn.garagedo.app.ui.common.NoteStatusChip
import vn.garagedo.app.ui.common.PartStatusChip
import vn.garagedo.app.ui.common.SectionHeader
import vn.garagedo.app.ui.common.StackedProgress
import vn.garagedo.app.ui.common.activityViewModel
import vn.garagedo.app.ui.theme.GarageColors
import vn.garagedo.app.ui.theme.GarageText

private const val NEW_PART = "__new__"

@Composable
fun NoteDetailScreen(
    noteId: String,
    largeScreen: Boolean,
    fold: FoldInfo,
    onBack: (() -> Unit)?,
    onNoteDeleted: () -> Unit,
    onOpenNote: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val vm = activityViewModel(key = "note-$noteId") { c ->
        NoteDetailViewModel(c.repository, c.appScope, noteId)
    }
    val snackbar = remember { SnackbarHostState() }
    val scope = rememberCoroutineScope()
    var editingPartId by rememberSaveable(noteId) { mutableStateOf<String?>(null) }
    var confirmDeleteNote by rememberSaveable(noteId) { mutableStateOf(false) }

    // Re-entering a cached note: refresh from server.
    LaunchedEffect(noteId) {
        if (vm.note != null) vm.load()
    }
    val currentOnNoteDeleted by rememberUpdatedState(onNoteDeleted)
    val currentOnOpenNote by rememberUpdatedState(onOpenNote)
    LaunchedEffect(vm) {
        vm.events.collect { e ->
            when (e) {
                is NoteEvent.Message -> scope.launch { snackbar.showSnackbar(e.text) }
                is NoteEvent.PartDeleted -> scope.launch {
                    val r = snackbar.showSnackbar(
                        message = "Đã xoá \"${e.part.name}\"",
                        actionLabel = "HOÀN TÁC",
                        duration = SnackbarDuration.Short,
                    )
                    if (r == SnackbarResult.ActionPerformed) vm.undoDelete(e.part.id)
                }
                NoteEvent.NoteDeleted -> currentOnNoteDeleted()
                is NoteEvent.Duplicated -> currentOnOpenNote(e.newId)
            }
        }
    }

    val photoPicker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null) vm.uploadNotePhoto(uri)
    }
    val pickPhoto = { photoPicker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) }

    Scaffold(
        modifier = modifier,
        containerColor = GarageColors.Background,
        snackbarHost = { SnackbarHost(snackbar) },
        topBar = {
            NoteTopBar(
                vm = vm,
                onBack = onBack,
                onDuplicate = { vm.duplicate() },
                onDelete = { confirmDeleteNote = true },
            )
        },
        bottomBar = {
            if (vm.note != null) {
                QuickAddBar(
                    busy = vm.quickAddBusy,
                    onSubmit = { text, done -> vm.quickAdd(text, done) },
                )
            }
        },
    ) { padding ->
        val note = vm.note
        Box(Modifier.fillMaxSize().padding(padding)) {
            if (note == null) {
                if (vm.loading) {
                    LoadingBox()
                } else {
                    ErrorBox(vm.error ?: "Không tải được ghi chú.", onRetry = { vm.load() })
                }
            } else if (fold.isTabletop) {
                TabletopNoteLayout(
                    fold = fold,
                    top = {
                        Column(
                            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
                            verticalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            TitleField(vm)
                            PhotoSection(vm, pickPhoto)
                            CostSummaryCard(note)
                        }
                    },
                    bottom = {
                        LazyColumn(
                            contentPadding = PaddingValues(vertical = 12.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            item(key = "body") { BodyField(vm) }
                            partsSection(vm, onEdit = { editingPartId = it }, onAdd = { editingPartId = NEW_PART })
                        }
                    },
                )
            } else {
                LazyColumn(
                    contentPadding = PaddingValues(top = 4.dp, bottom = 24.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    item(key = "title") { TitleField(vm) }
                    item(key = "photo") {
                        Box(Modifier.padding(horizontal = 16.dp)) { PhotoSection(vm, pickPhoto) }
                    }
                    item(key = "cost") {
                        Box(Modifier.padding(horizontal = 16.dp, vertical = 4.dp)) { CostSummaryCard(note) }
                    }
                    item(key = "body") { BodyField(vm) }
                    partsSection(vm, onEdit = { editingPartId = it }, onAdd = { editingPartId = NEW_PART })
                }
            }
        }
    }

    val editingId = editingPartId
    if (editingId != null) {
        val part = vm.note?.parts?.firstOrNull { it.id == editingId }
        if (editingId == NEW_PART || part != null) {
            PartEditorHost(
                asDialog = largeScreen,
                part = part,
                existingPhotoUrl = part?.let { p -> vm.partPhoto(p.id)?.let { vm.photoUrl(it) } },
                shops = vm.shops,
                onDismiss = { editingPartId = null },
                onSave = { req, uri, done -> vm.savePart(part, req, uri, done) },
            )
        }
    }

    if (confirmDeleteNote) {
        AlertDialog(
            onDismissRequest = { confirmDeleteNote = false },
            title = { Text("Xoá ghi chú này?") },
            text = { Text("Ghi chú, các món đồ và ảnh bên trong sẽ bị xoá vĩnh viễn.") },
            confirmButton = {
                TextButton(onClick = {
                    confirmDeleteNote = false
                    vm.deleteNote()
                }) { Text("XOÁ", color = GarageColors.Error) }
            },
            dismissButton = { TextButton(onClick = { confirmDeleteNote = false }) { Text("HUỶ") } },
            containerColor = GarageColors.SurfaceVariant,
        )
    }
}

@Composable
private fun NoteTopBar(
    vm: NoteDetailViewModel,
    onBack: (() -> Unit)?,
    onDuplicate: () -> Unit,
    onDelete: () -> Unit,
) {
    var menu by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxWidth().background(GarageColors.Background).statusBarsPadding()) {
        Row(
            modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (onBack != null) {
                IconButton(onClick = onBack) {
                    Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Quay lại")
                }
            } else {
                Spacer(Modifier.size(12.dp))
            }
            Column(Modifier.weight(1f)) {
                val n = vm.note
                Text(
                    (n?.bikeName ?: "").uppercase(),
                    style = MaterialTheme.typography.labelSmall,
                    color = GarageColors.Orange,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                SaveIndicator(vm)
            }
            vm.note?.let { n -> NoteStatusMenu(status = n.status, onSelect = vm::setNoteStatus) }
            Box {
                IconButton(onClick = { menu = true }) {
                    Icon(Icons.Filled.MoreVert, contentDescription = "Thêm tuỳ chọn")
                }
                DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                    DropdownMenuItem(
                        text = { Text("Nhân bản") },
                        leadingIcon = { Icon(Icons.Outlined.ContentCopy, contentDescription = null) },
                        onClick = {
                            menu = false
                            onDuplicate()
                        },
                    )
                    DropdownMenuItem(
                        text = { Text("Xoá ghi chú", color = GarageColors.Error) },
                        leadingIcon = { Icon(Icons.Outlined.Delete, contentDescription = null, tint = GarageColors.Error) },
                        onClick = {
                            menu = false
                            onDelete()
                        },
                    )
                }
            }
        }
        HorizontalDivider(color = GarageColors.Outline)
    }
}

@Composable
private fun NoteStatusMenu(status: String, onSelect: (String?) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box {
        NoteStatusChip(
            status = status,
            modifier = Modifier
                .minimumInteractiveComponentSize()
                .clip(RoundedCornerShape(50))
                .clickable(onClickLabel = "Đổi trạng thái ghi chú") { open = true },
        )
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            DropdownMenuItem(
                text = { Text("Tự động theo món đồ") },
                onClick = {
                    open = false
                    onSelect(null)
                },
            )
            listOf(NoteStatus.PLANNING, NoteStatus.IN_PROGRESS, NoteStatus.DONE).forEach { s ->
                DropdownMenuItem(
                    text = { Text(Labels.noteStatus(s)) },
                    onClick = {
                        open = false
                        onSelect(s)
                    },
                )
            }
        }
    }
}

@Composable
private fun SaveIndicator(vm: NoteDetailViewModel) {
    val s = vm.saveState
    val (text, color) = when (s) {
        SaveState.Idle -> {
            val rel = Fmt.relative(vm.note?.updatedAt)
            (if (rel.isEmpty()) "Đã lưu tự động" else "Đã lưu tự động · $rel") to GarageColors.Muted
        }
        SaveState.Pending -> "Đang chỉnh sửa…" to GarageColors.Muted
        SaveState.Saving -> "Đang lưu…" to GarageColors.Muted
        is SaveState.Saved -> "Đã lưu tự động · ${Fmt.clock(s.at)}" to GarageColors.Muted
        is SaveState.Failed -> "Chưa lưu được — chạm để thử lại" to GarageColors.Error
    }
    Text(
        text,
        style = MaterialTheme.typography.bodySmall,
        color = color,
        maxLines = 1,
        overflow = TextOverflow.Ellipsis,
        modifier = if (s is SaveState.Failed) Modifier.clickable { vm.retrySave() } else Modifier,
    )
}

private val transparentFieldColors
    @Composable get() = TextFieldDefaults.colors(
        focusedContainerColor = Color.Transparent,
        unfocusedContainerColor = Color.Transparent,
        disabledContainerColor = Color.Transparent,
        focusedIndicatorColor = Color.Transparent,
        unfocusedIndicatorColor = Color.Transparent,
        cursorColor = GarageColors.Orange,
    )

@Composable
private fun TitleField(vm: NoteDetailViewModel) {
    TextField(
        value = vm.title,
        onValueChange = vm::onTitleChange,
        textStyle = MaterialTheme.typography.headlineMedium,
        placeholder = { Text("Tiêu đề ghi chú", style = MaterialTheme.typography.headlineMedium) },
        colors = transparentFieldColors,
        keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Next),
        modifier = Modifier.fillMaxWidth(),
    )
}

@Composable
private fun BodyField(vm: NoteDetailViewModel) {
    Column(Modifier.fillMaxWidth().padding(top = 8.dp)) {
        SectionHeader("Ghi chú", Modifier.padding(horizontal = 20.dp))
        TextField(
            value = vm.body,
            onValueChange = vm::onBodyChange,
            textStyle = MaterialTheme.typography.bodyLarge,
            placeholder = { Text("Ý tưởng, thông số, lưu ý khi lắp…", color = GarageColors.Grey) },
            colors = transparentFieldColors,
            minLines = 3,
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
            modifier = Modifier.fillMaxWidth(),
        )
    }
}

@Composable
private fun PhotoSection(vm: NoteDetailViewModel, onPick: () -> Unit) {
    val kind = if (vm.showAfterPhoto) PhotoKind.AFTER else PhotoKind.BEFORE
    val photo = vm.photo(kind)
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .aspectRatio(16f / 9f)
            .clip(RoundedCornerShape(16.dp))
            .background(GarageColors.Surface)
            .border(1.dp, GarageColors.Outline, RoundedCornerShape(16.dp)),
    ) {
        if (photo != null) {
            AsyncImage(
                model = vm.photoUrl(photo),
                contentDescription = if (vm.showAfterPhoto) "Ảnh sau khi độ" else "Ảnh trước khi độ",
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize(),
            )
        } else {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .clickable(onClick = onPick),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center,
            ) {
                Icon(Icons.Outlined.AddAPhoto, contentDescription = null, tint = GarageColors.Muted, modifier = Modifier.size(32.dp))
                Text(
                    if (vm.showAfterPhoto) "Thêm ảnh SAU khi độ" else "Thêm ảnh TRƯỚC khi độ",
                    style = MaterialTheme.typography.bodyMedium,
                    color = GarageColors.Muted,
                )
            }
        }
        // Trước / Sau toggle
        Row(
            modifier = Modifier
                .align(Alignment.TopStart)
                .padding(10.dp)
                .clip(RoundedCornerShape(50))
                .background(GarageColors.Background.copy(alpha = 0.75f)),
        ) {
            listOf(false to "TRƯỚC", true to "SAU").forEach { (after, label) ->
                val sel = vm.showAfterPhoto == after
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(50))
                        .background(if (sel) GarageColors.Orange else Color.Transparent)
                        .clickable { vm.showAfterPhoto = after }
                        .heightIn(min = 36.dp)
                        .padding(horizontal = 14.dp, vertical = 8.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        label,
                        style = MaterialTheme.typography.labelSmall,
                        color = if (sel) GarageColors.OnOrange else GarageColors.OnSurface,
                    )
                }
            }
        }
        // Upload / replace
        Surface(
            onClick = onPick,
            enabled = !vm.uploadingPhoto,
            shape = RoundedCornerShape(50),
            color = GarageColors.Background.copy(alpha = 0.75f),
            modifier = Modifier.align(Alignment.BottomEnd).padding(10.dp).size(48.dp),
        ) {
            Box(contentAlignment = Alignment.Center) {
                if (vm.uploadingPhoto) {
                    CircularProgressIndicator(Modifier.size(20.dp), color = GarageColors.Orange, strokeWidth = 2.dp)
                } else {
                    Icon(Icons.Outlined.PhotoCamera, contentDescription = "Chọn ảnh", tint = GarageColors.OnSurface)
                }
            }
        }
    }
}

@Composable
fun CostSummaryCard(note: Note, modifier: Modifier = Modifier) {
    Surface(
        modifier = modifier.fillMaxWidth(),
        color = GarageColors.Surface,
        shape = RoundedCornerShape(16.dp),
        border = BorderStroke(1.dp, GarageColors.Outline),
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.Bottom) {
                Column(Modifier.weight(1f)) {
                    Text("TỔNG GÓI ĐỘ", style = MaterialTheme.typography.labelSmall, color = GarageColors.Muted)
                    MoneyText(note.total, large = true)
                }
                Column(horizontalAlignment = Alignment.End) {
                    Text("ĐÃ CHI", style = MaterialTheme.typography.labelSmall, color = GarageColors.Muted)
                    MoneyText(note.spent, color = GarageColors.Orange)
                }
            }
            StackedProgress(
                installed = note.installedTotal,
                bought = note.boughtTotal,
                total = note.total,
                height = 8.dp,
            )
            CostLegendRow(GarageColors.Orange, "Đã lắp", note.installedCount, note.installedTotal)
            CostLegendRow(GarageColors.Blue, "Đã mua", note.boughtCount, note.boughtTotal)
            CostLegendRow(GarageColors.Grey, "Dự định", note.plannedCount, note.plannedTotal)
        }
    }
}

@Composable
private fun CostLegendRow(color: Color, label: String, count: Int, total: Long) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Dot(color)
        Text(
            "  $label · $count món",
            style = MaterialTheme.typography.bodyMedium,
            color = GarageColors.Muted,
            modifier = Modifier.weight(1f),
        )
        Text(Fmt.money(total), style = GarageText.mono, color = GarageColors.OnSurface)
    }
}

/** Parts header, filter chips and rows — shared by the normal and tabletop layouts. */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalFoundationApi::class)
private fun LazyListScope.partsSection(
    vm: NoteDetailViewModel,
    onEdit: (String) -> Unit,
    onAdd: () -> Unit,
) {
    item(key = "parts-header") {
        Row(
            modifier = Modifier.fillMaxWidth().padding(start = 20.dp, end = 8.dp, top = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            val count = vm.note?.parts?.size ?: 0
            SectionHeader("Món đồ ($count)", Modifier.weight(1f))
            TextButton(onClick = onAdd) {
                Icon(Icons.Filled.Add, contentDescription = null, tint = GarageColors.Orange, modifier = Modifier.size(18.dp))
                Text(" Thêm món", color = GarageColors.Orange, style = MaterialTheme.typography.titleSmall)
            }
        }
    }
    item(key = "parts-filter") {
        val filters = listOf(
            null to "Tất cả",
            PartStatus.INSTALLED to "Đã lắp",
            PartStatus.BOUGHT to "Đã mua",
            PartStatus.PLANNED to "Dự định",
        )
        LazyRow(
            contentPadding = PaddingValues(horizontal = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            items(filters, key = { it.second }) { (status, label) ->
                FilterChip(
                    selected = vm.partFilter == status,
                    onClick = { vm.partFilter = status },
                    label = { Text(label) },
                    colors = FilterChipDefaults.filterChipColors(
                        selectedContainerColor = GarageColors.Orange,
                        selectedLabelColor = GarageColors.OnOrange,
                    ),
                )
            }
        }
    }
    val parts = vm.visibleParts
    if (parts.isEmpty()) {
        item(key = "parts-empty") {
            Text(
                if (vm.partFilter == null) "Chưa có món nào. Gõ nhanh ở dưới hoặc bấm \"Thêm món\"."
                else "Không có món nào ở trạng thái này.",
                style = MaterialTheme.typography.bodyMedium,
                color = GarageColors.Muted,
                modifier = Modifier.padding(horizontal = 20.dp, vertical = 16.dp),
            )
        }
    } else {
        items(parts, key = { "part-" + it.id }) { part ->
            val dismissState = rememberSwipeToDismissBoxState(
                confirmValueChange = { value ->
                    if (value == SwipeToDismissBoxValue.EndToStart) {
                        vm.deletePart(part)
                        true
                    } else {
                        false
                    }
                },
            )
            SwipeToDismissBox(
                state = dismissState,
                enableDismissFromStartToEnd = false,
                backgroundContent = {
                    Box(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(horizontal = 16.dp)
                            .clip(RoundedCornerShape(12.dp))
                            .background(GarageColors.Error.copy(alpha = 0.85f))
                            .padding(horizontal = 20.dp),
                        contentAlignment = Alignment.CenterEnd,
                    ) {
                        Icon(Icons.Outlined.Delete, contentDescription = "Xoá", tint = GarageColors.Background)
                    }
                },
            ) {
                PartRow(
                    part = part,
                    onClick = { onEdit(part.id) },
                    onLongClick = { vm.deletePart(part) },
                    onCycleStatus = { vm.cyclePartStatus(part) },
                )
            }
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun PartRow(
    part: Part,
    onClick: () -> Unit,
    onLongClick: () -> Unit,
    onCycleStatus: () -> Unit,
) {
    val uriHandler = LocalUriHandler.current
    Row(
        modifier = Modifier
            .padding(horizontal = 16.dp)
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(GarageColors.Surface)
            .border(1.dp, GarageColors.Outline, RoundedCornerShape(12.dp))
            .combinedClickable(onClick = onClick, onLongClick = onLongClick, onLongClickLabel = "Xoá món")
            .padding(start = 14.dp, end = 6.dp, top = 10.dp, bottom = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(
                Labels.category(part.category).uppercase(),
                style = MaterialTheme.typography.labelSmall,
                color = GarageColors.Muted,
            )
            Text(
                part.name + if (part.quantity > 1) "  ×${part.quantity}" else "",
                style = MaterialTheme.typography.titleSmall,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    part.shop?.takeIf { it.isNotBlank() } ?: "Chưa có shop",
                    style = MaterialTheme.typography.bodySmall,
                    color = GarageColors.Muted,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f, fill = false),
                )
            }
        }
        val link = part.link?.takeIf { it.isNotBlank() }
        if (link != null) {
            IconButton(onClick = {
                val url = if (link.startsWith("http://") || link.startsWith("https://")) link else "https://$link"
                runCatching { uriHandler.openUri(url) }
            }) {
                Icon(Icons.Outlined.Link, contentDescription = "Mở link mua", tint = GarageColors.Blue)
            }
        }
        Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(
                if (part.price > 0) Fmt.money(part.lineTotal) else "Chưa có giá",
                style = GarageText.mono,
                color = if (part.price > 0) GarageColors.OnSurface else GarageColors.Grey,
            )
            PartStatusChip(
                status = part.status,
                onClick = onCycleStatus,
                modifier = Modifier.heightIn(min = 32.dp),
            )
        }
    }
}

@Composable
private fun QuickAddBar(busy: Boolean, onSubmit: (String, (Boolean) -> Unit) -> Unit) {
    var text by rememberSaveable { mutableStateOf("") }
    val submit = {
        val t = text
        if (t.isNotBlank()) onSubmit(t) { ok -> if (ok) text = "" }
    }
    Surface(color = GarageColors.Surface) {
        Column(Modifier.windowInsetsPadding(WindowInsets.ime.union(WindowInsets.navigationBars))) {
            HorizontalDivider(color = GarageColors.Outline)
            Row(
                modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                OutlinedTextField(
                    value = text,
                    onValueChange = { text = it },
                    placeholder = { Text("Gõ nhanh: Gương gù 350k shop ABC", maxLines = 1, overflow = TextOverflow.Ellipsis) },
                    leadingIcon = { Icon(Icons.Outlined.Bolt, contentDescription = null, tint = GarageColors.Orange) },
                    singleLine = true,
                    shape = RoundedCornerShape(24.dp),
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Send),
                    keyboardActions = KeyboardActions(onSend = { submit() }),
                    modifier = Modifier.weight(1f),
                )
                IconButton(onClick = { submit() }, enabled = !busy && text.isNotBlank()) {
                    if (busy) {
                        CircularProgressIndicator(Modifier.size(20.dp), color = GarageColors.Orange, strokeWidth = 2.dp)
                    } else {
                        Icon(Icons.AutoMirrored.Filled.Send, contentDescription = "Thêm", tint = GarageColors.Orange)
                    }
                }
            }
        }
    }
}

/** Tabletop / Flex mode: photo + cost above the hinge, parts list below it. */
@Composable
private fun TabletopNoteLayout(
    fold: FoldInfo,
    top: @Composable () -> Unit,
    bottom: @Composable () -> Unit,
) {
    val density = LocalDensity.current
    var originY by remember { mutableIntStateOf(0) }
    var heightPx by remember { mutableIntStateOf(0) }
    Box(
        Modifier
            .fillMaxSize()
            .onGloballyPositioned {
                originY = it.positionInWindow().y.roundToInt()
                heightPx = it.size.height
            },
    ) {
        val topPx = fold.top - originY
        val hingePx = (fold.bottom - fold.top).coerceAtLeast(0)
        val valid = heightPx > 0 && topPx > 120 && topPx + hingePx < heightPx - 120
        Column(Modifier.fillMaxSize()) {
            if (valid) {
                Box(Modifier.fillMaxWidth().height(with(density) { topPx.toDp() })) { top() }
                Spacer(Modifier.height(with(density) { hingePx.toDp() }))
                Box(Modifier.fillMaxWidth().weight(1f)) { bottom() }
            } else {
                Box(Modifier.fillMaxWidth().weight(1f)) { top() }
                HorizontalDivider(color = GarageColors.Outline)
                Box(Modifier.fillMaxWidth().weight(1f)) { bottom() }
            }
        }
    }
}
