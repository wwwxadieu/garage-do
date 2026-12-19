package vn.garagedo.app.ui.account

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.outlined.Dns
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.PowerSettingsNew
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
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
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import vn.garagedo.app.BuildConfig
import vn.garagedo.app.ui.common.SectionHeader
import vn.garagedo.app.ui.common.screenViewModel
import vn.garagedo.app.ui.theme.GarageColors

@Composable
fun AccountScreen(onBack: (() -> Unit)?, modifier: Modifier = Modifier) {
    val vm = screenViewModel { AccountViewModel(it.repository) }
    val snackbar = remember { SnackbarHostState() }
    var confirmLogout by rememberSaveable { mutableStateOf(false) }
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
    ) { padding ->
        Box(
            Modifier
                .fillMaxSize()
                .padding(padding)
                .imePadding(),
            contentAlignment = Alignment.TopCenter,
        ) {
            Column(
                modifier = Modifier
                    .widthIn(max = 640.dp)
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = 16.dp, vertical = 8.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    if (onBack != null) {
                        IconButton(onClick = onBack) {
                            Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Quay lại")
                        }
                    }
                    Text("TÀI KHOẢN", style = MaterialTheme.typography.headlineLarge, modifier = Modifier.padding(start = 4.dp))
                }

                SettingsCard(icon = Icons.Outlined.Person, title = "Hồ sơ") {
                    Text(vm.email, style = MaterialTheme.typography.bodyMedium, color = GarageColors.Muted)
                    OutlinedTextField(
                        value = vm.displayName,
                        onValueChange = { vm.displayName = it.take(40) },
                        label = { Text("Tên hiển thị") },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Button(
                        onClick = vm::saveName,
                        enabled = !vm.savingName,
                        colors = ButtonDefaults.buttonColors(containerColor = GarageColors.Orange, contentColor = GarageColors.OnOrange),
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier.heightIn(min = 48.dp),
                    ) {
                        if (vm.savingName) {
                            CircularProgressIndicator(Modifier.size(20.dp), color = GarageColors.OnOrange, strokeWidth = 2.dp)
                        } else {
                            Text("LƯU TÊN", style = MaterialTheme.typography.labelLarge)
                        }
                    }
                }

                SettingsCard(icon = Icons.Outlined.Dns, title = "Máy chủ") {
                    Text(
                        "Đang dùng: ${vm.effectiveUrl}",
                        style = MaterialTheme.typography.bodySmall,
                        color = GarageColors.Muted,
                    )
                    OutlinedTextField(
                        value = vm.serverUrl,
                        onValueChange = { vm.serverUrl = it.trim() },
                        label = { Text("Địa chỉ server (để trống = mặc định)") },
                        placeholder = { Text(vm.defaultUrl) },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Done),
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(onClick = vm::saveServerUrl, modifier = Modifier.heightIn(min = 48.dp)) { Text("LƯU") }
                        OutlinedButton(onClick = vm::resetServerUrl, modifier = Modifier.heightIn(min = 48.dp)) { Text("MẶC ĐỊNH") }
                        OutlinedButton(
                            onClick = vm::checkConnection,
                            enabled = !vm.checking,
                            modifier = Modifier.heightIn(min = 48.dp),
                        ) { Text(if (vm.checking) "…" else "KIỂM TRA") }
                    }
                }

                SettingsCard(icon = Icons.Outlined.Lock, title = "Riêng tư") {
                    Text(
                        "Ghi chú của bạn là riêng tư · chỉ bạn xem được. Giá và tên shop do bạn tự nhập.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = GarageColors.Muted,
                    )
                }

                OutlinedButton(
                    onClick = { confirmLogout = true },
                    modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp),
                    shape = RoundedCornerShape(12.dp),
                    border = BorderStroke(1.dp, GarageColors.Error),
                ) {
                    Icon(Icons.Outlined.PowerSettingsNew, contentDescription = null, tint = GarageColors.Error)
                    Text("  ĐĂNG XUẤT", color = GarageColors.Error, style = MaterialTheme.typography.labelLarge)
                }
                Text(
                    "Garage Độ v${BuildConfig.VERSION_NAME}",
                    style = MaterialTheme.typography.bodySmall,
                    color = GarageColors.Grey,
                    modifier = Modifier.align(Alignment.CenterHorizontally),
                )
                Spacer(Modifier.size(24.dp))
            }
        }
    }

    if (confirmLogout) {
        AlertDialog(
            onDismissRequest = { confirmLogout = false },
            title = { Text("Đăng xuất?") },
            text = { Text("Ghi chú vẫn được lưu trên máy chủ, đăng nhập lại để xem.") },
            confirmButton = {
                TextButton(onClick = {
                    confirmLogout = false
                    vm.logout()
                }) { Text("ĐĂNG XUẤT", color = GarageColors.Error) }
            },
            dismissButton = { TextButton(onClick = { confirmLogout = false }) { Text("HUỶ") } },
            containerColor = GarageColors.SurfaceVariant,
        )
    }
}

@Composable
private fun SettingsCard(icon: ImageVector, title: String, content: @Composable () -> Unit) {
    Surface(
        color = GarageColors.Surface,
        shape = RoundedCornerShape(16.dp),
        border = BorderStroke(1.dp, GarageColors.Outline),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(icon, contentDescription = null, tint = GarageColors.Orange)
                SectionHeader(title, Modifier.padding(start = 10.dp))
            }
            content()
        }
    }
}
