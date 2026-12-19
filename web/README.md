# Garage Độ — bản Web

Web-app sổ tay ghi chú gói độ xe máy (cùng tài khoản và dữ liệu với app Android). Giao diện "Garage tối" theo concept đã duyệt, tự co giãn cho điện thoại, máy tính bảng / máy gập và desktop.

- **Công nghệ:** Vite + React 18 + TypeScript + react-router-dom. Không dùng UI kit — CSS thuần với biến CSS (`src/styles.css`).
- **API:** mặc định `https://api-production-69f30041.up.railway.app`. Đổi bằng biến môi trường lúc build `VITE_API_BASE_URL`.
- **Đăng nhập:** JWT lưu trong `localStorage`; server trả 401 → tự đăng xuất về màn hình đăng nhập.

## Chạy thử trên máy

```bash
cd web
npm install
npm run dev          # http://localhost:5173
```

Trỏ tới server khác (ví dụ server chạy local):

```bash
VITE_API_BASE_URL=http://localhost:3000 npm run dev
```

## Build & chạy bản production

```bash
npm run build        # tsc --noEmit && vite build → dist/
npm start            # node server.mjs, cổng $PORT (mặc định 8080)
```

`server.mjs` là server Node không phụ thuộc thư viện nào:

- phục vụ `dist/` với đúng Content-Type;
- `/assets/*` (file có hash) cache 1 năm `immutable`; `index.html` gửi `no-cache`;
- mọi đường dẫn khác (`/ghi-chu/abc`, `/them-xe`…) trả `index.html` (SPA fallback); file tĩnh không tồn tại trả 404;
- `GET /healthz` → `200 ok` (dùng làm health check);
- lắng nghe `0.0.0.0:$PORT`.

## Deploy lên Railway

Tạo một service mới trỏ vào thư mục `web/` của repo (Root Directory = `web`):

- Build command: `npm ci && npm run build` (cần cài cả devDependencies để build)
- Start command: `npm start`
- Health check path: `/healthz`
- Biến môi trường (tuỳ chọn, phải có **lúc build**): `VITE_API_BASE_URL`

Server API đã bật CORS cho mọi origin nên web chạy ở domain riêng vẫn gọi được.

## Màn hình & đường dẫn

| Đường dẫn | Màn hình |
|---|---|
| `/dang-nhap` | Đăng nhập / Đăng ký (không cần mã mời) |
| `/` | Garage: tên, thống kê Xe / Ghi chú / Đã chi, danh sách xe, ghi chú của xe đang chọn |
| `/ghi-chu` | Tất cả ghi chú (có tìm kiếm) |
| `/ghi-chu/:id` | Chi tiết ghi chú gói độ |
| `/them-xe` | Thêm xe: chọn hãng/model (cập nhật từ internet) hoặc nhập tay |
| `/tai-khoan` | Tên hiển thị, đăng xuất |

Bố cục:

- **Điện thoại (< 1024px):** thanh tab dưới Garage / Ghi chú / Model xe / Tài khoản; trình sửa món đồ mở dạng bottom sheet.
- **Desktop (≥ 1024px):** thanh bên trái (logo, menu, danh sách xe, người dùng); bảng món đồ dạng `<table>`; trình sửa món đồ là hộp thoại giữa màn hình.
- **Desktop rộng (≥ 1280px):** trang Garage và Ghi chú hiển thị danh sách + chi tiết ghi chú cạnh nhau.

## Tính năng ghi chú

- Tự lưu tiêu đề và nội dung sau 0,8 giây ngừng gõ ("Đã lưu tự động · HH:mm"); rời trang sẽ lưu nốt.
- Gõ nhanh món đồ: `Gương gù 350k shop ABC` (server tự tách tên, giá, shop, hạng mục).
- Bấm vào chip trạng thái để chuyển Dự định → Đã mua → Đã lắp.
- Xoá món có nút **Hoàn tác** trong 4,5 giây.
- Ảnh trước/sau khi độ, ảnh món đồ, ảnh bìa xe: thu nhỏ còn ≤ 1600px JPEG 85% trước khi tải lên. Ảnh tải về kèm header Authorization và hiển thị qua object URL.
- Gợi ý lại shop đã ghi; nhân bản gói; xuất danh sách món ra CSV (mở được bằng Excel).
