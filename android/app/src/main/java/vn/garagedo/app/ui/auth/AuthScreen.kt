package vn.garagedo.app.ui.auth

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.Speed
import androidx.compose.material.icons.outlined.Visibility
import androidx.compose.material.icons.outlined.VisibilityOff
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRow
import androidx.compose.material3.TabRowDefaults
import androidx.compose.material3.TabRowDefaults.tabIndicatorOffset
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import vn.garagedo.app.ui.common.VSpace
import vn.garagedo.app.ui.common.screenViewModel
import vn.garagedo.app.ui.theme.GarageColors

@OptIn(ExperimentalMaterial3Api::class) // SecondaryIndicator was experimental before material3 1.3
@Composable
fun AuthScreen() {
    val vm = screenViewModel { AuthViewModel(it.repository) }
    var showPassword by rememberSaveable { mutableStateOf(false) }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(GarageColors.Background)
            .safeDrawingPadding()
            .imePadding(),
        contentAlignment = Alignment.Center,
    ) {
        Column(
            modifier = Modifier
                .widthIn(max = 460.dp)
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 24.dp, vertical = 24.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(
                    Modifier
                        .size(40.dp)
                        .background(GarageColors.Orange, RoundedCornerShape(10.dp)),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(Icons.Outlined.Speed, contentDescription = null, tint = GarageColors.OnOrange)
                }
                Text(
                    "  GARAGE ĐỘ",
                    style = MaterialTheme.typography.titleLarge,
                    color = GarageColors.OnSurface,
                )
            }
            VSpace(32.dp)
            Text(
                "SỔ TAY ĐỘ XE CỦA BẠN.",
                style = MaterialTheme.typography.displaySmall,
                color = GarageColors.OnSurface,
            )
            VSpace(8.dp)
            Text(
                "Ghi lại từng món độ, giá, shop và trạng thái lắp — gọn như một cuốn sổ tay.",
                style = MaterialTheme.typography.bodyLarge,
                color = GarageColors.Muted,
            )
            VSpace(28.dp)

            val selected = if (vm.isRegister) 1 else 0
            TabRow(
                selectedTabIndex = selected,
                containerColor = GarageColors.Background,
                contentColor = GarageColors.OnSurface,
                indicator = { positions ->
                    TabRowDefaults.SecondaryIndicator(
                        modifier = Modifier.tabIndicatorOffset(positions[selected]),
                        color = GarageColors.Orange,
                    )
                },
            ) {
                Tab(
                    selected = selected == 0,
                    onClick = { vm.switchTab(false) },
                    text = { Text("ĐĂNG NHẬP", style = MaterialTheme.typography.labelLarge) },
                    selectedContentColor = GarageColors.OnSurface,
                    unselectedContentColor = GarageColors.Muted,
                )
                Tab(
                    selected = selected == 1,
                    onClick = { vm.switchTab(true) },
                    text = { Text("ĐĂNG KÝ", style = MaterialTheme.typography.labelLarge) },
                    selectedContentColor = GarageColors.OnSurface,
                    unselectedContentColor = GarageColors.Muted,
                )
            }
            VSpace(20.dp)

            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                if (vm.isRegister) {
                    OutlinedTextField(
                        value = vm.name,
                        onValueChange = { vm.name = it.take(40) },
                        label = { Text("Tên hiển thị") },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Next),
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
                OutlinedTextField(
                    value = vm.email,
                    onValueChange = { vm.email = it.trim() },
                    label = { Text("Email") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Next),
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = vm.password,
                    onValueChange = { vm.password = it },
                    label = { Text(if (vm.isRegister) "Mật khẩu (ít nhất 8 ký tự)" else "Mật khẩu") },
                    singleLine = true,
                    visualTransformation = if (showPassword) VisualTransformation.None else PasswordVisualTransformation(),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
                    keyboardActions = KeyboardActions(onDone = { vm.submit() }),
                    trailingIcon = {
                        IconButton(onClick = { showPassword = !showPassword }) {
                            Icon(
                                if (showPassword) Icons.Outlined.VisibilityOff else Icons.Outlined.Visibility,
                                contentDescription = if (showPassword) "Ẩn mật khẩu" else "Hiện mật khẩu",
                            )
                        }
                    },
                    modifier = Modifier.fillMaxWidth(),
                )
            }

            vm.error?.let {
                VSpace(12.dp)
                Text(it, color = GarageColors.Error, style = MaterialTheme.typography.bodyMedium)
            }

            VSpace(20.dp)
            Button(
                onClick = { vm.submit() },
                enabled = !vm.loading,
                modifier = Modifier.fillMaxWidth().height(52.dp),
                shape = RoundedCornerShape(12.dp),
                colors = ButtonDefaults.buttonColors(
                    containerColor = GarageColors.Orange,
                    contentColor = GarageColors.OnOrange,
                ),
            ) {
                if (vm.loading) {
                    CircularProgressIndicator(Modifier.size(22.dp), color = GarageColors.OnOrange, strokeWidth = 2.dp)
                } else {
                    Text(
                        if (vm.isRegister) "TẠO TÀI KHOẢN" else "VÀO GARAGE",
                        style = MaterialTheme.typography.labelLarge,
                    )
                }
            }
            VSpace(28.dp)
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.Center,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(Icons.Outlined.Lock, contentDescription = null, tint = GarageColors.Muted, modifier = Modifier.size(14.dp))
                Text(
                    "  Ghi chú của bạn là riêng tư · chỉ bạn xem được",
                    style = MaterialTheme.typography.bodySmall,
                    color = GarageColors.Muted,
                    textAlign = TextAlign.Center,
                )
            }
        }
    }
}
