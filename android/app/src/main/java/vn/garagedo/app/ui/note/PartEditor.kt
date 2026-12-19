package vn.garagedo.app.ui.note

import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AddAPhoto
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.SuggestionChip
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.OffsetMapping
import androidx.compose.ui.text.input.TransformedText
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import coil.compose.AsyncImage
import vn.garagedo.app.data.Part
import vn.garagedo.app.data.PartRequest
import vn.garagedo.app.data.PartStatus
import vn.garagedo.app.ui.common.Labels
import vn.garagedo.app.ui.common.SectionHeader
import vn.garagedo.app.ui.theme.GarageColors
import vn.garagedo.app.ui.theme.GarageText

/** Formats digits as 18.450.000 while the field keeps raw digits. */
class ThousandsVisualTransformation : VisualTransformation {
    override fun filter(text: AnnotatedString): TransformedText {
        val digits = text.text
        val out = StringBuilder()
        val originalToTransformed = IntArray(digits.length + 1)
        for (i in digits.indices) {
            if (i > 0 && (digits.length - i) % 3 == 0) out.append('.')
            originalToTransformed[i] = out.length
            out.append(digits[i])
        }
        originalToTransformed[digits.length] = out.length
        val transformedToOriginal = IntArray(out.length + 1)
        var count = 0
        for (j in 0..out.length) {
            transformedToOriginal[j] = count
            if (j < out.length && out[j] != '.') count++
        }
        val mapping = object : OffsetMapping {
            override fun originalToTransformed(offset: Int): Int =
                originalToTransformed[offset.coerceIn(0, digits.length)]

            override fun transformedToOriginal(offset: Int): Int =
                transformedToOriginal[offset.coerceIn(0, out.length)]
        }
        return TransformedText(AnnotatedString(out.toString()), mapping)
    }
}

/** Shows the editor as a bottom sheet (phones) or a centered dialog (unfolded / tablets). */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PartEditorHost(
    asDialog: Boolean,
    part: Part?,
    existingPhotoUrl: String?,
    shops: List<String>,
    onDismiss: () -> Unit,
    onSave: (PartRequest, Uri?, (Boolean) -> Unit) -> Unit,
) {
    if (asDialog) {
        Dialog(
            onDismissRequest = onDismiss,
            properties = DialogProperties(usePlatformDefaultWidth = false),
        ) {
            Surface(
                shape = RoundedCornerShape(20.dp),
                color = GarageColors.Surface,
                modifier = Modifier
                    .widthIn(max = 560.dp)
                    .fillMaxWidth(0.92f)
                    .fillMaxHeight(0.9f)
                    .imePadding(),
            ) {
                PartEditorContent(part, existingPhotoUrl, shops, onDismiss, onSave)
            }
        }
    } else {
        val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
        ModalBottomSheet(
            onDismissRequest = onDismiss,
            sheetState = sheetState,
            containerColor = GarageColors.Surface,
            contentColor = GarageColors.OnSurface,
        ) {
            Box(Modifier.imePadding()) {
                PartEditorContent(part, existingPhotoUrl, shops, onDismiss, onSave)
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class, ExperimentalFoundationApi::class)
@Composable
private fun PartEditorContent(
    part: Part?,
    existingPhotoUrl: String?,
    shops: List<String>,
    onDismiss: () -> Unit,
    onSave: (PartRequest, Uri?, (Boolean) -> Unit) -> Unit,
) {
    var name by rememberSaveable { mutableStateOf(part?.name ?: "") }
    var category by rememberSaveable { mutableStateOf(part?.category ?: "other") }
    var priceDigits by rememberSaveable { mutableStateOf(part?.price?.takeIf { it > 0 }?.toString() ?: "") }
    var quantity by rememberSaveable { mutableStateOf((part?.quantity ?: 1).toString()) }
    var shop by rememberSaveable { mutableStateOf(part?.shop ?: "") }
    var link by rememberSaveable { mutableStateOf(part?.link ?: "") }
    var status by rememberSaveable { mutableStateOf(part?.status ?: PartStatus.PLANNED) }
    var extra by rememberSaveable { mutableStateOf(part?.note ?: "") }
    var photoUri by rememberSaveable { mutableStateOf<Uri?>(null) }
    var saving by rememberSaveable { mutableStateOf(false) }
    var nameError by rememberSaveable { mutableStateOf(false) }

    val picker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null) photoUri = uri
    }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp)
            .padding(bottom = 20.dp)
            .navigationBarsPadding(),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(top = 12.dp)) {
            Text(
                if (part == null) "THÊM MÓN ĐỒ" else "SỬA MÓN ĐỒ",
                style = MaterialTheme.typography.headlineSmall,
                modifier = Modifier.weight(1f),
            )
            IconButton(onClick = onDismiss) { Icon(Icons.Outlined.Close, contentDescription = "Đóng") }
        }

        OutlinedTextField(
            value = name,
            onValueChange = { name = it; nameError = false },
            label = { Text("Tên món") },
            placeholder = { Text("VD: Pô Akrapovic, phuộc Ohlins…") },
            isError = nameError,
            supportingText = { if (nameError) Text("Nhập tên món đồ") },
            singleLine = true,
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Next),
            modifier = Modifier.fillMaxWidth(),
        )

        SectionHeader("Hạng mục")
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Labels.categories.forEach { c ->
                FilterChip(
                    selected = category == c.key,
                    onClick = { category = c.key },
                    label = { Text(c.label) },
                    colors = FilterChipDefaults.filterChipColors(
                        selectedContainerColor = GarageColors.Orange,
                        selectedLabelColor = GarageColors.OnOrange,
                    ),
                )
            }
        }

        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            OutlinedTextField(
                value = priceDigits,
                onValueChange = { v ->
                    priceDigits = v.filter { it.isDigit() }.trimStart('0').take(12)
                },
                label = { Text("Giá (đ)") },
                placeholder = { Text("0") },
                suffix = { Text("đ") },
                singleLine = true,
                textStyle = GarageText.mono,
                visualTransformation = ThousandsVisualTransformation(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Next),
                modifier = Modifier.weight(2f),
            )
            OutlinedTextField(
                value = quantity,
                onValueChange = { v -> quantity = v.filter { it.isDigit() }.take(3) },
                label = { Text("Số lượng") },
                singleLine = true,
                textStyle = GarageText.mono,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Next),
                modifier = Modifier.weight(1f),
            )
        }

        OutlinedTextField(
            value = shop,
            onValueChange = { shop = it },
            label = { Text("Shop") },
            singleLine = true,
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Next),
            modifier = Modifier.fillMaxWidth(),
        )
        val suggestions = shops.filter { it.isNotBlank() && it != shop }.take(8)
        if (suggestions.isNotEmpty()) {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                suggestions.forEach { s ->
                    SuggestionChip(onClick = { shop = s }, label = { Text(s) })
                }
            }
        }

        OutlinedTextField(
            value = link,
            onValueChange = { link = it.trim() },
            label = { Text("Link mua") },
            placeholder = { Text("https://…") },
            singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Next),
            modifier = Modifier.fillMaxWidth(),
        )

        SectionHeader("Trạng thái")
        StatusSegmented(selected = status, onSelect = { status = it })

        OutlinedTextField(
            value = extra,
            onValueChange = { extra = it },
            label = { Text("Ghi chú thêm") },
            minLines = 2,
            modifier = Modifier.fillMaxWidth(),
        )

        SectionHeader("Ảnh món đồ")
        val previewModel: Any? = photoUri ?: existingPhotoUrl
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(140.dp)
                .clip(RoundedCornerShape(12.dp))
                .background(GarageColors.SurfaceVariant)
                .border(1.dp, GarageColors.Outline, RoundedCornerShape(12.dp))
                .clickable {
                    picker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
                },
            contentAlignment = Alignment.Center,
        ) {
            if (previewModel != null) {
                AsyncImage(
                    model = previewModel,
                    contentDescription = "Ảnh món đồ",
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxWidth().height(140.dp),
                )
            } else {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Icon(Icons.Outlined.AddAPhoto, contentDescription = null, tint = GarageColors.Muted)
                    Text("Chọn ảnh từ thư viện", style = MaterialTheme.typography.bodySmall, color = GarageColors.Muted)
                }
            }
        }

        Button(
            onClick = {
                if (name.isBlank()) {
                    nameError = true
                } else {
                    saving = true
                    val req = PartRequest(
                        name = name.trim(),
                        category = category,
                        price = priceDigits.toLongOrNull() ?: 0L,
                        quantity = (quantity.toIntOrNull() ?: 1).coerceAtLeast(1),
                        // "" clears the field on the server (null would mean "unchanged").
                        shop = shop.trim(),
                        link = link.trim(),
                        status = status,
                        note = extra.trim(),
                    )
                    onSave(req, photoUri) { ok ->
                        saving = false
                        if (ok) onDismiss()
                    }
                }
            },
            enabled = !saving,
            modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp),
            shape = RoundedCornerShape(12.dp),
            colors = ButtonDefaults.buttonColors(containerColor = GarageColors.Orange, contentColor = GarageColors.OnOrange),
        ) {
            if (saving) {
                CircularProgressIndicator(Modifier.size(22.dp), color = GarageColors.OnOrange, strokeWidth = 2.dp)
            } else {
                Text("LƯU MÓN ĐỒ", style = MaterialTheme.typography.labelLarge)
            }
        }
    }
}

@Composable
fun StatusSegmented(selected: String, onSelect: (String) -> Unit, modifier: Modifier = Modifier) {
    val options = listOf(PartStatus.PLANNED, PartStatus.BOUGHT, PartStatus.INSTALLED)
    Row(
        modifier = modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .border(1.dp, GarageColors.Outline, RoundedCornerShape(12.dp)),
    ) {
        options.forEach { opt ->
            val isSel = opt == selected
            val bg = when {
                !isSel -> GarageColors.Surface
                opt == PartStatus.INSTALLED -> GarageColors.Orange
                opt == PartStatus.BOUGHT -> GarageColors.Blue
                else -> GarageColors.SurfaceVariant
            }
            val fg = when {
                !isSel -> GarageColors.Muted
                opt == PartStatus.PLANNED -> GarageColors.OnSurface
                else -> GarageColors.OnOrange
            }
            Box(
                modifier = Modifier
                    .weight(1f)
                    .heightIn(min = 48.dp)
                    .background(bg)
                    .clickable { onSelect(opt) },
                contentAlignment = Alignment.Center,
            ) {
                Text(Labels.partStatus(opt), color = fg, style = MaterialTheme.typography.labelMedium)
            }
        }
    }
}
