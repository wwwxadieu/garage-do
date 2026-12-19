# Garage Độ — API server

Máy chủ API cho app **Garage Độ** (ghi chú gói độ xe máy, riêng tư từng người).
Node 22 + TypeScript + Fastify 5 + PostgreSQL. Hợp đồng API: [`../API.md`](../API.md) (đọc cả mục *Changes by backend*).

## Cấu trúc

```
server/
├── migrations/          # file .sql, tự chạy theo thứ tự khi khởi động (bảng schema_migrations)
├── scripts/smoke.sh     # kiểm thử end-to-end bằng curl + jq
├── src/
│   ├── index.ts         # khởi động: listen → migrate (tự thử lại) → nạp danh mục xe
│   ├── app.ts           # Fastify, plugin, xử lý lỗi, phân quyền
│   ├── config.ts        # biến môi trường, kiểm tra JWT_SECRET, chọn SSL cho Postgres
│   ├── db.ts            # kết nối postgres + chạy migration
│   ├── routes/          # auth, me, catalog, bikes, notes, parts, photos
│   ├── catalog/         # danh mục hãng/model: seed + cập nhật từ NHTSA vPIC mỗi 24h
│   ├── quickadd/        # bộ đọc dòng nhập nhanh "Gương gù 350k shop ABC" (+ test)
│   └── photos/          # nhận diện ảnh theo magic bytes, đọc kích thước
├── railway.json
└── .env.example
```

## Chạy ở máy

Cần Node 22+ và một PostgreSQL (13+).

```bash
cd server
npm install
export DATABASE_URL=postgres://postgres:postgres@localhost:5432/garage_do
export JWT_SECRET=$(openssl rand -hex 32)      # ở dev có thể bỏ qua (dùng khoá tạm, có cảnh báo)
npm run dev        # chạy bằng tsx, tự reload
# hoặc
npm run build && npm start
```

Server nghe ở `0.0.0.0:$PORT` (mặc định 8080). Kiểm tra: `curl localhost:8080/health`.

### Kiểm thử

```bash
npm test                                   # build + unit test (quick-add, ảnh, danh mục, config)
TEST_DATABASE_URL=postgres://...test_db npm test   # thêm test tích hợp danh mục (dùng DB riêng để test!)
BASE=http://localhost:8080 npm run smoke   # end-to-end: đăng ký → xe → ghi chú → món đồ → ảnh → thống kê → cách ly dữ liệu
```

## Biến môi trường

| Biến | Bắt buộc | Ghi chú |
|---|---|---|
| `DATABASE_URL` | có | Chuỗi kết nối Postgres |
| `JWT_SECRET` | có (production) | ≥ 32 ký tự, không chứa `${{`. Thiếu/sai → server **không khởi động** khi `NODE_ENV=production` |
| `PORT` | không | Mặc định 8080 (Railway tự đặt) |
| `NODE_ENV` | không | `production` trên Railway |
| `PGSSLMODE` | không | Tự động: tắt SSL với `*.railway.internal`/localhost, bật `require` với host khác. Đặt `require`/`disable` để ép |
| `CATALOG_FETCH` | không | `0` = chỉ dùng danh sách seed, không gọi Internet |
| `LOG_LEVEL` | không | `info` (prod) / `debug` (dev) |

## Deploy lên Railway

1. Tạo project trên Railway, thêm **PostgreSQL**.
2. Thêm service từ repo GitHub, **Root Directory = `/server`**. Railway đọc `railway.json`
   (builder Railpack, `npm ci` → `npm run build`, start `npm run start`, healthcheck `/health`).
3. Biến môi trường của service:
   - `DATABASE_URL` = `${{Postgres.DATABASE_URL}}` (mạng nội bộ, không cần SSL)
   - `JWT_SECRET` = chuỗi ngẫu nhiên ≥ 32 ký tự (`openssl rand -hex 32`) — nhập giá trị thật, đừng để template chưa resolve
   - `NODE_ENV` = `production`
4. Settings → Networking → Generate Domain. App Android trỏ `BASE_URL` về domain này.
5. Lần khởi động đầu server tự tạo bảng và nạp danh mục xe. Không cần chạy lệnh migrate tay.

`typescript` và `@types/*` nằm trong `dependencies` để build vẫn chạy kể cả khi Railway bỏ qua devDependencies.

## Danh mục hãng & model xe

- Luôn có sẵn danh sách **seed** (Honda, Yamaha, Suzuki, Kawasaki, Piaggio/Vespa, SYM, Ducati, BMW Motorrad, KTM, Triumph, Harley-Davidson, Royal Enfield — ~100 model phổ biến ở VN, kèm loại xe/năm/phân khối).
- Bổ sung model mới từ **NHTSA vPIC** (API công khai, không cần key): khi khởi động nếu dữ liệu cũ hơn 24h, sau đó mỗi 24h, và khi gọi `POST /catalog/refresh` (tối đa 1 lần/10 phút). Timeout 10 giây/hãng, 3 request song song; lỗi mạng chỉ ghi log, app vẫn chạy với seed.
- Gộp trùng không phân biệt hoa/thường/dấu/ký tự (ví dụ `WINNER-X` = `Winner X`), giữ nguyên thông tin của seed.

## Ảnh

Lưu thẳng trong Postgres (`bytea`), tối đa 5 MB/ảnh, chỉ nhận JPEG/PNG/WebP (kiểm tra theo nội dung file).
App nên thu nhỏ ảnh ≤ 1600px JPEG q85 trước khi tải lên. Ảnh chỉ chủ sở hữu xem được (cần header `Authorization`).

## Bảo mật

- Mật khẩu băm bằng bcrypt; email được chuẩn hoá (trim + chữ thường).
- Mọi truy vấn đều lọc theo `owner_id`; dữ liệu của người khác trả về **404** (không lộ là có tồn tại).
- `/auth/*` giới hạn 10 request/phút/IP.
