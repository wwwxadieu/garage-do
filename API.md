# Garage Độ — API contract (v1)

Shared contract between `server/` (Node 22 + TypeScript + Fastify + PostgreSQL) and `android/` (Kotlin + Jetpack Compose).
All JSON, UTF-8. Money is integer VND (no decimals). Timestamps ISO-8601 UTC strings. IDs are UUID strings.
Auth: `Authorization: Bearer <JWT>` on everything except `/health`, `/auth/*`. Token lifetime 90 days.
Errors: HTTP status + `{ "error": { "code": "string", "message": "Vietnamese human message" } }`.
Codes used: `validation`, `unauthorized`, `not_found`, `conflict` (email taken), `too_large`, `internal`.

## Health
GET /health → `{ "ok": true, "version": "1.0.0" }`

## Auth (open registration, no invite code)
POST /auth/register `{ email, password (>=8), displayName (1..40) }` → 201 `{ token, user }`
POST /auth/login `{ email, password }` → 200 `{ token, user }`
User = `{ id, email, displayName, createdAt }`
GET /me → User. PATCH /me `{ displayName? }` → User.
GET /me/stats → `{ bikes: Int, notes: Int, spent: Long }` (spent = sum of price*quantity of parts with status bought|installed)
GET /me/shops → `[String]` distinct shop names the user has used, most recent first, max 20 (for suggestion chips).

## Catalog (brands & models, refreshed from the internet)
GET /catalog/status → `{ updatedAt: String?, source: String, brandCount: Int, modelCount: Int }`
GET /catalog/brands → `[ { id, name } ]` sorted by popularity (Honda, Yamaha, Suzuki, Kawasaki, Piaggio, SYM, Ducati, BMW, KTM, Triumph, Harley-Davidson, Royal Enfield, then A→Z)
GET /catalog/models?brandId=&q= → `[ { id, brandId, brandName, name, type, years, cc } ]` (type e.g. "Tay ga", "Côn tay", "Naked", "Sport", "Touring"; years e.g. "2021–nay"; cc Int?; any may be null). `q` = case/diacritic-insensitive contains, max 100 results.
POST /catalog/refresh → triggers a refresh (rate-limited to once per 10 min per server) → returns status.
Server refreshes automatically at boot if older than 24h, then every 24h.

## Bikes
Bike = `{ id, brandName, modelName, modelId?, year?, color?, nickname?, coverPhotoId?, noteCount, createdAt, updatedAt }`
GET /bikes → `[Bike]` (newest first)
POST /bikes `{ brandName, modelName, modelId?, year?, color?, nickname? }` → 201 Bike   (modelId optional: manual entry allowed)
PATCH /bikes/:id (same fields, all optional) → Bike
DELETE /bikes/:id → 204 (cascades notes/parts/photos)

## Notes ("ghi chú gói độ", private to owner)
NoteSummary = `{ id, bikeId, title, snippet (first 140 chars of body), status, partCount, installedCount, boughtCount, plannedCount, total, spent, updatedAt }`
  status ∈ `planning` (Lên kế hoạch) | `in_progress` (Đang lắp) | `done` (Hoàn thành) — computed server-side if `statusAuto=true` (default): no parts or all planned → planning; all installed → done; else in_progress.
  total = Σ price*quantity of all parts; spent = Σ over bought|installed.
GET /bikes/:id/notes → `[NoteSummary]` (updatedAt desc)
POST /bikes/:id/notes `{ title, body? }` → 201 Note
GET /notes/:id → Note = NoteSummary + `{ body, bikeName, parts: [Part], photos: [Photo], installedTotal, boughtTotal, plannedTotal }`
PATCH /notes/:id `{ title?, body? }` → Note   (client autosaves with ~800ms debounce)
DELETE /notes/:id → 204
POST /notes/:id/duplicate → 201 Note (copy, title + " (bản sao)", parts reset to planned)

## Parts (món đồ)
Part = `{ id, noteId, name, category, price, quantity, shop?, link?, status, note?, position, createdAt, updatedAt }`
  category ∈ `exhaust` (Pô & hút gió) | `suspension` (Phuộc & khung) | `brakes` (Phanh) | `wheels` (Lốp & mâm) | `controls` (Điều khiển) | `electrical` (Đèn & điện) | `body` (Ngoại hình) | `engine` (Động cơ) | `other` (Khác)
  status ∈ `planned` | `bought` | `installed`. price ≥ 0 (user-entered, may be 0 = chưa có giá). quantity ≥ 1.
POST /notes/:id/parts `{ name, category?="other", price?=0, quantity?=1, shop?, link?, status?="planned", note? }` → 201 Part
PATCH /parts/:id (any field) → Part
DELETE /parts/:id → 204
POST /notes/:id/quick-add `{ text }` → 201 Part. Parses one line of Vietnamese shorthand:
  price tokens: `350k`, `350K`, `1tr2`, `1.2tr`, `1,5 triệu`, `2tr`, `350.000`, `350000đ`, `350000 vnd`;
  shop: text after `shop ` / `tại ` / `ở ` / `@`; status keywords: `đã lắp`→installed, `đã mua`→bought; category guessed by keywords (pô, lọc gió→exhaust; phuộc→suspension; đĩa, heo, thắng, phanh, bố→brakes; lốp, vỏ, mâm, vành→wheels; tay, gương, bao tay→controls; đèn, xi nhan, còi→electrical; dàn áo, sơn, đuôi, dè, ốp, tem→body; nồi, côn, bugi, ecu, xy lanh→engine). Remaining text = name.
  Example: "Gương gù 350k shop ABC" → name "Gương gù", price 350000, shop "ABC", category controls.

## Photos
Photo = `{ id, noteId?, partId?, kind, url, width?, height?, createdAt }` kind ∈ `before` | `after` | `part` | `bike`
POST /photos (multipart/form-data: `file` (jpeg/png/webp ≤ 5 MB), `kind`, `noteId?`, `partId?`, `bikeId?`) → 201 Photo. For kind=bike sets bike.coverPhotoId. For before/after: replaces any existing photo of the same kind on that note.
GET /photos/:id → image bytes (requires auth header). `url` field = "/photos/{id}".
DELETE /photos/:id → 204
Storage v1: PostgreSQL `bytea` (small private group). Client must downscale to ≤ 1600px JPEG q85 before upload.

## Changes by backend
Clarifications/extensions made while implementing `server/` (v1.0.0). Nothing in the contract above was renamed or removed.

1. **Extra error codes**: `rate_limited` (HTTP 429 — `/auth/*` is limited to 10 req/min per IP per route) and `unavailable` (HTTP 503 — server is up but the database is not ready yet / unreachable). Malformed JSON or wrong content-type → 400 `validation`.
2. **GET /health** → `200 { ok: true, version }` when the DB answers, `503 { ok: false, version }` otherwise. The process never crashes on DB failure; it retries the connection/migrations in the background.
3. **Malformed ids** in paths (`/notes/abc`) → 404 `not_found`, same as "belongs to another user".
4. **Nulls**: optional fields are always present in responses with `null` (e.g. `"color": null`), never omitted. Clients should treat them as nullable with defaults; Kotlin: `Json { ignoreUnknownKeys = true; explicitNulls = false }` recommended.
5. **PATCH semantics**: nullable fields (`modelId`, `year`, `color`, `nickname`, `shop`, `link`, `note`) accept `null` (or `""` for text) to clear; omitted = unchanged. `modelId` that is not in the catalog → 400. Bike `year` must be 1950–2100.
6. **Limits**: displayName 1–40, password 8–200, brandName ≤60, modelName ≤80, color/nickname ≤40, note title 1–120, body ≤20 000, part name 1–200, shop ≤120, link ≤2000, part note ≤2000, quantity 1–9999, price 0–100 000 000 000, quick-add text ≤500.
7. **PATCH /notes/:id** additionally accepts `status` (`planning|in_progress|done`, sets a manual status → auto off) and `statusAuto: true` (back to computed status). `statusAuto` is not echoed in Note JSON (to keep the shape unchanged).
8. **Note.bikeName** = `"<brandName> <modelName>"`. `snippet` = first 140 characters of body (Unicode code points). Part changes (create/patch/delete, quick-add, photo upload/delete) bump the note's `updatedAt`.
9. **POST /notes/:id/duplicate** copies title/body/parts (all parts → `planned`, status auto), not photos.
10. **POST /notes/:id/quick-add**: if no name is left after parsing (e.g. `"350k"`) → 400 `validation`. Extra formats understood: `150 nghìn`, bare numbers ≥ 5 digits (`85000`), `1.250.000đ`, quantity `x2` / `2 cái|bộ|cặp`, status without diacritics (`da lap`, `da mua`), `chưa mua` → planned. Earliest category keyword wins ("Ốp pô" → body, "Pô kèm ốp" → exhaust). Price may also appear after the shop ("Gương gù shop ABC 350k").
11. **Photos**: `kind=part` requires `partId` (response `noteId` is set to the part's note so it appears in `Note.photos`); `before|after` require `noteId`; `bike` requires `bikeId` and **replaces** the previous cover photo of that bike (old one deleted). Note.photos lists before/after/part photos of that note, oldest first. Mime is checked by magic bytes (JPEG/PNG/WebP), not by the declared type; width/height are read from the image header. `GET /photos/:id` sends `Cache-Control: private, max-age=31536000, immutable`.
12. **Catalog**: `GET /catalog/models` without filters returns the first 100 (brand popularity, then seed popularity, then A→Z). Unknown/malformed `brandId` → `[]`. Models merged from NHTSA vPIC have `type/years/cc = null`. `source` is `"seed"` or `"seed+nhtsa"`. `POST /catalog/refresh` within 10 min of the previous manual refresh returns the current status (200) without refreshing; otherwise it waits up to ~20 s for the refresh and returns the status (the refresh continues in background if slower).
13. **Auth**: JWT HS256, `sub` = user id, 90 days. A token for a deleted user → 401.
