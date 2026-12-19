package vn.garagedo.app.ui.catalog

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.union
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import vn.garagedo.app.data.BikeModel
import vn.garagedo.app.ui.common.BikePhoto
import vn.garagedo.app.ui.common.ErrorBox
import vn.garagedo.app.ui.common.Fmt
import vn.garagedo.app.ui.common.LoadingBox
import vn.garagedo.app.ui.common.StyleFilterRow
import vn.garagedo.app.ui.common.StyleSelectorRow
import vn.garagedo.app.ui.common.StyleTag
import vn.garagedo.app.ui.common.screenViewModel
import vn.garagedo.app.ui.theme.GarageColors
import vn.garagedo.app.ui.theme.GarageText

@Composable
fun CatalogScreen(
    title: String,
    onBack: (() -> Unit)?,
    onAdded: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val vm = screenViewModel { CatalogViewModel(it.repository) }
    val snackbar = remember { SnackbarHostState() }
    val msg = vm.message
    LaunchedEffect(msg) {
        if (msg != null) {
            snackbar.showSnackbar(msg)
            vm.message = null
        }
    }

    Scaffold(
        modifier = modifier,
        containerColor = GarageColors.Background,
        snackbarHost = { SnackbarHost(snackbar) },
        topBar = {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .statusBarsPadding()
                    .heightIn(min = 56.dp)
                    .padding(horizontal = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (onBack != null) {
                    IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Quay lại") }
                } else {
                    Spacer(Modifier.size(16.dp))
                }
                Text(title.uppercase(), style = MaterialTheme.typography.headlineMedium)
            }
        },
        bottomBar = {
            if (vm.selectedModel != null || vm.manualMode) {
                SelectionPanel(vm, onAdded)
            }
        },
    ) { padding ->
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(
                top = padding.calculateTopPadding(),
                bottom = padding.calculateBottomPadding() + 16.dp,
            ),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            item(key = "search") {
                OutlinedTextField(
                    value = vm.query,
                    onValueChange = vm::onQueryChange,
                    placeholder = { Text("Tìm model: Exciter, Winner, SH, Z900…") },
                    leadingIcon = { Icon(Icons.Outlined.Search, contentDescription = null) },
                    singleLine = true,
                    shape = RoundedCornerShape(12.dp),
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp),
                )
            }
            item(key = "status") {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(start = 20.dp, end = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    val st = vm.status
                    val updated = st?.updatedAt?.let { Fmt.relative(it) }?.ifBlank { null } ?: "chưa cập nhật"
                    Text(
                        "Hãng & model cập nhật từ internet · $updated",
                        style = MaterialTheme.typography.bodySmall,
                        color = GarageColors.Muted,
                        modifier = Modifier.weight(1f),
                        maxLines = 2,
                    )
                    IconButton(onClick = vm::refreshCatalog, enabled = !vm.refreshing) {
                        if (vm.refreshing) {
                            CircularProgressIndicator(Modifier.size(18.dp), color = GarageColors.Orange, strokeWidth = 2.dp)
                        } else {
                            Icon(Icons.Outlined.Refresh, contentDescription = "Cập nhật danh sách hãng & model", tint = GarageColors.Orange)
                        }
                    }
                }
            }
            item(key = "brands") {
                LazyRow(
                    contentPadding = PaddingValues(horizontal = 16.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    item(key = "all") {
                        FilterChip(
                            selected = vm.selectedBrandId == null,
                            onClick = { vm.selectBrand(null) },
                            label = { Text("Tất cả") },
                            colors = chipColors(),
                        )
                    }
                    items(vm.brands, key = { it.id }) { b ->
                        FilterChip(
                            selected = vm.selectedBrandId == b.id,
                            onClick = { vm.selectBrand(b.id) },
                            label = { Text(b.name) },
                            colors = chipColors(),
                        )
                    }
                }
            }
            val styleOptions = vm.styleOptions
            if (styleOptions.isNotEmpty()) {
                item(key = "styles") {
                    StyleFilterRow(
                        options = styleOptions,
                        selected = vm.selectedStyle,
                        onSelect = vm::selectStyle,
                    )
                }
            }
            when {
                vm.modelsLoading && vm.models.isEmpty() -> item(key = "loading") { LoadingBox() }
                vm.error != null && vm.models.isEmpty() -> item(key = "error") {
                    ErrorBox(vm.error ?: "", onRetry = { vm.searchModels(immediate = true) })
                }
                vm.models.isEmpty() -> item(key = "empty") {
                    Text(
                        "Không tìm thấy model phù hợp.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = GarageColors.Muted,
                        modifier = Modifier.padding(horizontal = 20.dp, vertical = 12.dp),
                    )
                }
                else -> items(vm.models, key = { it.id }) { m ->
                    ModelRow(m, selected = vm.selectedModel?.id == m.id, onClick = { vm.selectModel(m) })
                }
            }
            item(key = "manual") {
                TextButton(
                    onClick = vm::enterManual,
                    modifier = Modifier.padding(horizontal = 8.dp),
                ) {
                    Icon(Icons.Outlined.Edit, contentDescription = null, modifier = Modifier.size(18.dp), tint = GarageColors.Orange)
                    Text("  Không thấy model? Nhập tay tên xe", color = GarageColors.Orange)
                }
            }
        }
    }
}

@Composable
private fun chipColors() = FilterChipDefaults.filterChipColors(
    selectedContainerColor = GarageColors.Orange,
    selectedLabelColor = GarageColors.OnOrange,
)

@Composable
private fun ModelRow(m: BikeModel, selected: Boolean, onClick: () -> Unit) {
    Card(
        onClick = onClick,
        modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp),
        shape = RoundedCornerShape(12.dp),
        colors = CardDefaults.cardColors(
            containerColor = if (selected) GarageColors.SurfaceVariant else GarageColors.Surface,
            contentColor = GarageColors.OnSurface,
        ),
        border = BorderStroke(1.dp, if (selected) GarageColors.Orange else GarageColors.Outline),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = 10.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            BikePhoto(
                url = m.imageUrl,
                iconSize = 24.dp,
                modifier = Modifier
                    .size(width = 64.dp, height = 48.dp)
                    .clip(RoundedCornerShape(8.dp)),
            )
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(
                    listOfNotNull(m.brandName, m.name).joinToString(" "),
                    style = MaterialTheme.typography.titleSmall,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    modifier = Modifier.padding(top = 2.dp),
                ) {
                    StyleTag(m.styleKey)
                    val sub = listOfNotNull(m.type, m.years).joinToString(" · ")
                    if (sub.isNotEmpty()) {
                        Text(
                            sub,
                            style = MaterialTheme.typography.bodySmall,
                            color = GarageColors.Muted,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
            }
            m.cc?.let { Text("${it}cc", style = GarageText.mono, color = GarageColors.Muted) }
            if (selected) {
                Icon(
                    Icons.Outlined.CheckCircle,
                    contentDescription = "Đã chọn",
                    tint = GarageColors.Orange,
                    modifier = Modifier.padding(start = 8.dp),
                )
            }
        }
    }
}

@Composable
private fun SelectionPanel(vm: CatalogViewModel, onAdded: () -> Unit) {
    Surface(color = GarageColors.Surface) {
        Column(
            Modifier
                .windowInsetsPadding(WindowInsets.ime.union(WindowInsets.navigationBars))
                .fillMaxWidth(),
        ) {
            HorizontalDivider(color = GarageColors.Outline)
            // Keep the panel from covering the whole screen (image + fields + IME): cap and scroll.
            val maxPanel = (LocalConfiguration.current.screenHeightDp * 0.7f).dp
            val imeVisible = WindowInsets.ime.getBottom(LocalDensity.current) > 0
            Box(
                Modifier.fillMaxWidth().heightIn(max = maxPanel).verticalScroll(rememberScrollState()),
                contentAlignment = Alignment.TopCenter,
            ) {
                Column(
                    modifier = Modifier.widthIn(max = 720.dp).fillMaxWidth().padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    val model = vm.selectedModel
                    if (model != null) {
                        Text("ĐÃ CHỌN", style = MaterialTheme.typography.labelSmall, color = GarageColors.Muted)
                        Text(
                            listOfNotNull(model.brandName, model.name).joinToString(" "),
                            style = MaterialTheme.typography.titleLarge,
                            color = GarageColors.Orange,
                        )
                        if (!imeVisible) ModelHero(model)
                    } else {
                        Text("NHẬP TAY", style = MaterialTheme.typography.labelSmall, color = GarageColors.Muted)
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            OutlinedTextField(
                                value = vm.manualBrand,
                                onValueChange = { vm.manualBrand = it },
                                label = { Text("Hãng") },
                                singleLine = true,
                                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Next),
                                modifier = Modifier.weight(1f),
                            )
                            OutlinedTextField(
                                value = vm.manualModel,
                                onValueChange = { vm.manualModel = it },
                                label = { Text("Tên xe / model") },
                                singleLine = true,
                                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Next),
                                modifier = Modifier.weight(1.4f),
                            )
                        }
                        Text("Kiểu xe", style = MaterialTheme.typography.labelMedium, color = GarageColors.Muted)
                        StyleSelectorRow(
                            selected = vm.manualStyle,
                            onSelect = { vm.manualStyle = it },
                        )
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        OutlinedTextField(
                            value = vm.year,
                            onValueChange = { v -> vm.year = v.filter { it.isDigit() }.take(4) },
                            label = { Text("Đời xe") },
                            singleLine = true,
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Next),
                            modifier = Modifier.weight(0.8f),
                        )
                        OutlinedTextField(
                            value = vm.color,
                            onValueChange = { vm.color = it },
                            label = { Text("Màu gốc") },
                            singleLine = true,
                            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Next),
                            modifier = Modifier.weight(1f),
                        )
                    }
                    OutlinedTextField(
                        value = vm.nickname,
                        onValueChange = { vm.nickname = it.take(40) },
                        label = { Text("Tên gọi riêng (tuỳ chọn)") },
                        placeholder = { Text("VD: Con Ex đỏ") },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                        TextButton(onClick = {
                            vm.selectModel(null)
                            vm.manualMode = false
                        }) { Text("HUỶ", color = GarageColors.Muted) }
                        Button(
                            onClick = { vm.save(onAdded) },
                            enabled = vm.canSave,
                            modifier = Modifier.weight(1f).heightIn(min = 52.dp),
                            shape = RoundedCornerShape(12.dp),
                            colors = ButtonDefaults.buttonColors(
                                containerColor = GarageColors.Orange,
                                contentColor = GarageColors.OnOrange,
                            ),
                        ) {
                            if (vm.saving) {
                                CircularProgressIndicator(Modifier.size(22.dp), color = GarageColors.OnOrange, strokeWidth = 2.dp)
                            } else {
                                Text("THÊM VÀO GARAGE", style = MaterialTheme.typography.labelLarge)
                            }
                        }
                    }
                }
            }
        }
    }
}

/** 16:9 model image with style tag + Wikimedia credit (opens [BikeModel.imageSourceUrl]). */
@Composable
private fun ModelHero(model: BikeModel) {
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Box(
            Modifier
                .widthIn(max = 360.dp)
                .fillMaxWidth()
                .aspectRatio(16f / 9f)
                .clip(RoundedCornerShape(12.dp)),
        ) {
            BikePhoto(
                url = model.imageUrl,
                iconSize = 56.dp,
                contentDescription = listOfNotNull(model.brandName, model.name).joinToString(" "),
                modifier = Modifier.fillMaxSize(),
            )
            StyleTag(
                model.styleKey,
                solid = true,
                modifier = Modifier.align(Alignment.TopStart).padding(8.dp),
            )
        }
        if (model.imageUrl != null) {
            val uriHandler = LocalUriHandler.current
            val source = model.imageSourceUrl
            val license = licenseOf(model.imageCredit)
            val credit = "Ảnh: Wikipedia / Wikimedia Commons" + if (license.isNotEmpty()) " · $license" else ""
            Text(
                credit,
                style = MaterialTheme.typography.bodySmall.copy(
                    textDecoration = if (source != null) TextDecoration.Underline else TextDecoration.None,
                ),
                color = GarageColors.Muted,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                modifier = if (source != null) {
                    Modifier
                        .clip(RoundedCornerShape(4.dp))
                        .clickable(role = Role.Button, onClickLabel = "Mở trang nguồn ảnh") {
                            runCatching { uriHandler.openUri(source) }
                        }
                        .padding(vertical = 6.dp)
                } else {
                    Modifier.padding(vertical = 6.dp)
                },
            )
        }
    }
}

/** "Wikimedia Commons · CC BY-SA 4.0" → "CC BY-SA 4.0" (mirrors web licenseOf). */
private fun licenseOf(credit: String?): String =
    (credit ?: "").replace(Regex("^\\s*(wikipedia|wikimedia commons)\\s*[·\\-–|]\\s*", RegexOption.IGNORE_CASE), "").trim()
