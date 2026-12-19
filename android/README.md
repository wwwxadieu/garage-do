# Garage Độ — App Android

Sổ tay ghi chú gói độ xe máy (Kotlin + Jetpack Compose). Hỗ trợ điện thoại thanh và điện thoại gập
(màn hình ngoài 1 cột + thanh điều hướng dưới; mở ra 2 cột danh sách – chi tiết, tách đúng bản lề;
chế độ "để bàn" (Flex/tabletop) đưa ảnh + chi phí lên nửa trên, danh sách món đồ xuống nửa dưới).

## Tải APK (cách nhanh nhất)
Mỗi lần push lên `main` có thay đổi trong `android/`, GitHub Actions tự build:
- Vào tab **Releases** của repo → bản `latest-debug` → tải **GarageDo-debug.apk**, hoặc
- Tab **Actions** → lần chạy mới nhất → mục *Artifacts* → `garage-do-apk`.

Có thể build thủ công: Actions → **Android APK** → *Run workflow*.

## Cài APK lên điện thoại
1. Mở file `GarageDo-debug.apk` vừa tải trên điện thoại.
2. Nếu Android hỏi, bật **Cho phép cài ứng dụng từ nguồn này** (Cài đặt → Bảo mật / Ứng dụng đặc biệt → Cài ứng dụng không rõ nguồn).
3. Bấm **Cài đặt**. Bản mới cài đè lên bản cũ, dữ liệu vẫn giữ (dữ liệu nằm trên server).

Yêu cầu Android 8.0 (API 26) trở lên.

## Build trên máy
Cần JDK 17, Android SDK (platform 35) và Gradle 8.11.1 (repo không kèm gradle wrapper jar).

```bash
cd android
# Lần đầu có thể tạo wrapper: gradle wrapper --gradle-version 8.11.1
gradle :app:assembleDebug
# APK: app/build/outputs/apk/debug/app-debug.apk
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

Mở bằng Android Studio (Ladybug trở lên) cũng được: *Open* → chọn thư mục `android/`.

## Đổi địa chỉ server
Mặc định: `https://api-production-69f30041.up.railway.app/`.

- **Lúc build**: truyền tham số `-PapiBaseUrl=https://ten-server-cua-ban/`
  (hoặc sửa `apiBaseUrl` trong `gradle.properties`). Trên GitHub Actions: đặt biến repo
  `API_BASE_URL` (Settings → Secrets and variables → Actions → Variables).
- **Ngay trong app** (không cần build lại): tab **Tài khoản** → mục **Máy chủ** → nhập địa chỉ → **LƯU**.
  Bấm **KIỂM TRA** để thử kết nối (`/health`), **MẶC ĐỊNH** để quay về địa chỉ lúc build.

## Cấu trúc mã
```
app/src/main/java/vn/garagedo/app/
  GarageApp.kt, MainActivity.kt      Application + DI thủ công (AppContainer), Coil ImageLoader
  data/                              Retrofit API, DTO theo API.md, Repository, DataStore phiên đăng nhập
  ui/AppRoot.kt                      Điều hướng, NavigationBar / NavigationRail, 2 cột
  ui/adaptive/                       Thông tin bản lề (WindowManager), layout danh sách – chi tiết
  ui/auth, garage, notes, note, catalog, account   Các màn hình + ViewModel
  ui/theme                           Màu "Garage tối", font Barlow / Barlow Condensed / JetBrains Mono
```
