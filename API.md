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

## v1.1 — Model images & bike styles (added 2026-12-19)

### Style enum (`style`)
`sport` (Sport) | `naked` (Naked) | `scooter` (Tay ga) | `underbone` (Xe số / Côn tay) | `adventure` (Adventure) | `touring` (Touring) | `cruiser` (Cruiser) | `classic` (Classic / Cafe racer) | `offroad` (Cào cào / Offroad) | `other` (Khác)
Vietnamese labels exactly as in parentheses.

### Catalog
- Model gains: `style` (enum, never null — `other` if unknown), `imageUrl` (String? — absolute https URL, Wikimedia), `imageCredit` (String? — e.g. "Wikimedia Commons · CC BY-SA 4.0"), `imageSourceUrl` (String? — page to credit/link).
- GET /catalog/models accepts `style=<enum>` (combinable with brandId and q).
- GET /catalog/styles → `[ { key, label, count } ]` in the enum order above, count = models in catalog with that style (all included, even count 0 except `other` if 0).
- Images are fetched server-side from the internet in the background (Wikipedia search API → page thumbnail ~640px) for every seed model at boot/refresh, and lazily for any model returned by /catalog/models that was never checked (queued, max 2 concurrent, ≥300ms apart). A model checked with no result is not re-checked for 7 days. Clients must handle `imageUrl == null` (show the line icon).

### Bikes
- Bike gains: `style` (enum) and `modelImageUrl` (String?) — `modelImageUrl` comes from the linked catalog model (null for manual bikes).
- POST /bikes and PATCH /bikes/:id accept `style` (optional). On POST with `modelId` and no `style`, the server copies the model's style; manual bikes default to `other`.
- GET /bikes accepts `style=<enum>` filter.
- Existing bikes get their style back-filled from their model by migration.

### v1.1 changes by backend
Clarifications made while implementing v1.1 in `server/`. No v1.0 field was renamed or removed; `GET /health` still reports `version: "1.0.0"`.

1. **imageCredit** is always `"Wikipedia / Wikimedia Commons"` (the pageimages API does not return the file licence). Clients should show it with a link to `imageSourceUrl` (the Wikipedia article URL, `https://en.wikipedia.org/wiki/...`). `imageUrl` is always `https://upload.wikimedia.org/...` (≈640 px thumbnail) or `null`.
2. **Image lookup**: query `"<Brand> <Model>" motorcycle`, then `<Brand> <Model> motorcycle` if the phrase search finds nothing usable (`BMW Motorrad` → `BMW`; `Vespa …` models searched without `Piaggio`; `(Grom)`-style aliases dropped). A result is used only if its title contains the brand and the model words, has no conflicting model number (MT-07 page is never used for MT-03; Ninja 650 never for Ninja 400), is not a list/disambiguation page, and its image is not an SVG/logo. Many Vietnam-market models (e.g. Future, Wave Alpha, Winner X) have no matching Wikipedia page → `imageUrl: null` is normal. User-Agent `GarageDo/1.1 (contact.vndrift@gmail.com)`, 8 s timeout.
3. **Offline / errors**: network errors, timeouts and non-2xx answers are *not* recorded as "checked" (so they are not subject to the 7-day rule); that model is retried after 30 min, and after 3 consecutive failures all lookups pause for 15 min (one warning in the log). Requests never wait for lookups. `CATALOG_FETCH=0` disables image lookups as well as NHTSA.
4. **Styles in the catalog**: seed models carry a curated style (re-applied at every boot). NHTSA-merged names get a style from a keyword classifier (`server/src/catalog/style.ts`), and rows still `other` are re-classified at boot and on every refresh. `GET /catalog/styles` counts the whole catalog (seed + NHTSA).
5. **Validation**: an invalid `style` (query or body) → 400 `validation`, message `"Kiểu xe không hợp lệ"`.
6. **PATCH /bikes/:id**: if `modelId` changes to another catalog model and `style` is omitted, the bike takes the new model's style. Setting `modelId: null` keeps the current style. An explicit `style` always wins (POST and PATCH).
7. **Back-fill**: migration 002 back-fills `bikes.style` from the linked model (using the model's seed type), and once per database after the curated seed styles are loaded, bikes created before migration 002 that are still `other` take their model's style (covers models whose seed type, e.g. "Mini", did not map to a style).
8. **Bike.modelImageUrl** is `null` for manual bikes and also while the linked model has no image yet; it fills in by itself once the background lookup finds one.

## v1.2 — Survey-driven part fields (added 2026-12-19)
Source: user research doc "Khảo sát người dùng Garage Độ" (legal fear 17%, fit/compatibility 15%, fake parts 10%, stock parts 9%, labor/price 9% of 128 forum posts). Web only; Android frozen.

### Part gains
- `laborCost` Int ≥ 0 (VND, default 0) — tiền công lắp, separate from `price`. Totals: `total` = Σ(price*quantity + laborCost); `spent` = same over bought|installed; Note adds `laborTotal`. /me/stats `spent` includes labor.
- `installNote` String? (≤ 2000) — ghi chú lắp đặt: vừa đời xe nào, có chế pát không, ai lắp.
- `warrantyUntil` String? (YYYY-MM-DD) — ngày hết bảo hành.
- `stockPart` String? enum `kept` (Đang giữ đồ zin) | `sold` (Đã bán đồ zin) | `discarded` (Đã bỏ) | null (không thay đồ zin / không áp dụng).
- `stockNote` String? (≤ 500) — đồ zin để ở đâu / bán bao nhiêu.
- `legalRisk` enum `none` (Không rủi ro) | `low` (Ít rủi ro) | `high` (Dễ bị phạt) | `unknown` (Chưa rõ) — default computed by server from `legalRuleKey`.
- `legalRuleKey` String? — key into GET /legal/rules; server auto-suggests on create/quick-add from category + name keywords when client sends none; client may override (PATCH `legalRuleKey: null` + `legalRisk` to set manually).
- `legalAuto` Boolean (read-only) — true when the current rule came from the server's suggestion.
- Photos: new kind `receipt` (ảnh hoá đơn / tem chống giả / phiếu bảo hành) — requires `partId`, many allowed per part (unlike before/after). Part DTO adds `photos: [Photo]` (kinds part + receipt) in Note detail.

### Note gains
- `laborTotal` Int, `legal: { highCount, lowCount, maxFine }` where `maxFine` = Σ over distinct rules of parts with legalRisk=high of the rule's `fineMax` (VND) — "mức phạt tối đa nếu bị kiểm tra".
- `stockSummary: { kept, sold, discarded }` counts.

### GET /legal/rules (public to logged-in users)
`{ updatedAt: "2026-12-19", source: "Nghị định 168/2024/NĐ-CP (sửa đổi bởi NĐ 238/2026/NĐ-CP)", disclaimer: "Thông tin tham khảo, không phải tư vấn pháp lý.", rules: [ { key, title, risk ("high"|"low"), article, who ("Chủ xe"|"Người điều khiển"), fineMin, fineMax, extra?, sourceUrl, keywords: [String], categories: [category] } ] }`
Seed rules (from the research doc's fine table):
- `structure_change` high — Tự ý thay đổi khung, máy, hình dáng, kích thước, đặc tính (pô đổi kết cấu, lốp/vành sai cỡ, cắt đuôi, chế khung) — Đ32 k8 điểm b — Chủ xe — 4.000.000–6.000.000 — keywords: chế khung, cắt đuôi, đuôi cụt, lốp to, vành, mâm, độ máy, lên nòng, swingarm, gắp — categories: suspension, wheels, engine, body
- `exhaust` high — Pô không đạt quy chuẩn khí thải/tiếng ồn hoặc không có giảm thanh — Đ14 k2 điểm d — Người điều khiển — 2.000.000–3.000.000 — keywords: pô, po, ống xả, lon pô, cổ pô, tiêu pô — categories: exhaust
- `horn` high — Còi không đúng quy chuẩn — Đ14 k2 điểm đ — Người điều khiển — 2.000.000–3.000.000 — keywords: còi, kèn — categories: electrical
- `lights` low — Đèn chiếu sáng không đúng thiết kế, lắp đèn chiếu về phía sau, thiếu gương trái/xi nhan — Đ14 k1 — Người điều khiển — 400.000–600.000 — keywords: đèn, bi cầu, led, xenon, trợ sáng, xi nhan, gương — categories: electrical, controls
- `light_sound_device` high — Lắp thiết bị âm thanh, ánh sáng gây mất trật tự ATGT — Đ32 k3 điểm c — Chủ xe — 800.000–1.000.000 — keywords: loa, đèn chớp, đèn nháy, stop nháy, đèn gầm
- `paint_color` low — Đổi màu sơn không đúng giấy đăng ký — Đ32 k1 điểm a — Chủ xe — 200.000–300.000 — keywords: sơn, đổi màu, dàn áo màu — categories: body
- `plate` high — Biển số sai vị trí, bị che, bẻ cong, sửa chữ số — Đ14 k3 điểm b — Người điều khiển — 4.000.000–6.000.000 — extra: Trừ 6 điểm GPLX — keywords: biển số, pát biển, bảng số, che biển
Matching: first rule whose keyword appears in the folded (no diacritics, lowercase) part name; else category-only match for suspension/wheels/engine → `structure_change` risk `unknown` (rule kept as hint, legalAuto true); nothing → `none`. Parts with categories controls (bao tay, gác chân, tay thắng), decals/tem without color change → `none`.

### UI scope changes (web)
- Hide garage style filter chips and "Nhân bản" (keep code behind a flag `FEATURES.garageStyleFilter=false`, `FEATURES.duplicateNote=false`).

### v1.2 changes by backend
Clarifications made while implementing v1.2 in `server/`. No v1.0/v1.1 field was renamed or removed; `GET /health` still reports `version: "1.0.0"`.

1. **Totals**: `installedTotal`, `boughtTotal`, `plannedTotal` also include `laborCost` (so they still add up to `total`). `laborTotal` = Σ laborCost of all parts (any status).
2. **Note aggregates everywhere**: `laborTotal`, `legal`, `stockSummary` are also in every `NoteSummary` (GET /bikes/:id/notes), not only in Note detail. `legal.maxFine` counts only high-risk parts that have a `legalRuleKey` (a manual `legalRisk: "high"` without a rule adds to `highCount` but not to `maxFine`).
3. **Part.photos**: present in Note detail and in the responses of `PATCH /parts/:id` (current part+receipt photos, oldest first) and `POST /notes/:id/parts` / quick-add (`[]`). `Note.photos` keeps its v1.0 meaning (before/after/part) — receipts appear only under their part.
4. **Receipt upload**: `kind=receipt` requires `partId` (noteId alone → 400 "Thiếu partId cho ảnh hoá đơn / bảo hành"); response `noteId` = the part's note. Unlimited per part.
5. **Legal matcher** (`server/src/legal/rules.ts`): keywords are matched as whole words; a word typed **with** diacritics must match exactly ("đen" ≠ "đèn", so "Sơn dàn áo đen" → `paint_color`), a word typed without diacritics matches the folded keyword ("po" = "pô", "den" = "đèn"). When several rules match, the **longest keyword wins** (ties → rule order) so "Đèn nháy", "Stop nháy" → `light_sound_device` instead of `lights`. Decal words (`tem`, `decal`, `sticker`, `dán`) without a matching keyword → `none`. Category-only hint applies **only** to structure categories `suspension`, `wheels`, `engine` → `structure_change`/`unknown`. Every other category with no keyword match (`electrical` e.g. ắc quy/sạc/cầu chì, `body` e.g. yên, `exhaust` e.g. lọc gió, `controls`, `brakes`, `other`) → `none`.
6. **Legal on create / quick-add**: no `legalRuleKey` and no `legalRisk` → suggestion (`legalAuto: true`). Otherwise manual (`legalAuto: false`): `legalRuleKey` alone → that rule's risk (`null` → `none`); `legalRisk` alone → `legalRuleKey: null`.
7. **Legal on PATCH**: `legalRuleKey` and/or `legalRisk` → manual (`legalAuto: false`); a lone `legalRisk` keeps the current rule key, a lone `legalRuleKey` takes that rule's risk. While `legalAuto` is true, changing `name` or `category` re-suggests. Extension: `legalAuto: true` (without legalRuleKey/legalRisk) drops the manual choice and re-suggests; `legalAuto: false` freezes the current suggestion.
8. **Validation** (400 `validation`, "<label> không hợp lệ"): `laborCost` integer 0–1 000 000 000 ("Tiền công"), `installNote` ≤ 2000, `stockNote` ≤ 500, `warrantyUntil` real date `YYYY-MM-DD` (1950–2200, "Ngày hết bảo hành"), `stockPart` enum ("Tình trạng đồ zin"), `legalRisk` enum ("Mức rủi ro pháp lý"), unknown `legalRuleKey` ("Quy định"). Nullable v1.2 fields accept `null` or `""` to clear on PATCH.
9. **Quick-add labor**: `công 200k`, `tiền công 200k`, `công lắp 150k`, `tien cong: 1tr`, `công thợ …` — the marker must be immediately followed by a price (any format); otherwise "công" stays in the name ("Pô công nghệ mới 2tr"). Labor is taken out before shop/price, so it may appear anywhere, also after the shop. A line with only labor and no name → 400.
10. **Duplicate**: copies `laborCost`, `installNote` and the legal fields; resets `warrantyUntil`, `stockPart`, `stockNote` (and photos, as before).
11. **Back-fill**: parts created before migration 003 get the server suggestion once per database at boot (`catalog_meta` key `part_legal_backfill`, `legalAuto: true`).
12. `GET /legal/rules` requires login; `extra` is `null` when absent; `categories` may be `[]` (light_sound_device, plate).

### v1.3 image coverage
Server-only change (added 2026-12-19): more catalog models get a photo, and the server is polite to Wikimedia (a shared Railway IP was getting HTTP 429). No field renamed or removed.

1. **GET /catalog/status** gains `imageCount` (Int — models with `imageUrl`) and `imageChecked` (Int — models whose lookup is finished, found or not). Progress for the UI: `imageChecked / modelCount`; coverage: `imageCount / modelCount`.
   Example: `{ "updatedAt": "…", "source": "seed+nhtsa", "brandCount": 12, "modelCount": 1400, "imageCount": 620, "imageChecked": 900 }`.
2. **Lookup passes** (first hit wins):
   1. *Batch titles* — `en.wikipedia.org` `action=query&titles=…&prop=pageimages|info|pageprops&redirects=1`, ≤ 50 candidate titles per request (≈ 10 models): `Brand Model`, `Brand Model (motorcycle)`, `Brand Model (scooter)`, curated aliases (`IMAGE_TITLE_ALIASES` in `server/src/catalog/seed.ts`, e.g. Wave Alpha → "Honda Wave series", Vario → "Honda Click", Exciter 150 → "Yamaha Y15ZR", MSX 125 (Grom) → "Honda Grom"), and for scooters/underbones the name without displacement/variant (`Air Blade 125` → `Honda Air Blade`). Normalized titles and redirects are followed; disambiguation/list pages, SVG/logos are skipped; non-alias titles must pass the brand + model word check of v1.1 item 2.
   2. *Wikimedia Commons* file search `"Brand Model" filetype:bitmap` (then the base name if different): results ordered by `index` (1 = best); first JPEG/PNG whose file name has the brand and model words — or, without any brand, ALL model words when the model has a distinctive word (≥ 4 letters, not generic like sport/street/scooter) and no other known brand is named, and the file name starts with the model (after an optional year) not followed by another name word ("Future 125 FI.jpg" for Honda Future; not "Vision Express …" for Vision); model-number and variant conflicts (Wave RSX ≠ Wave Alpha) always reject, and model words must match whole words (Blade ≠ Fireblade) — and is not a logo/engine/dashboard/speedometer/emblem/badge/part/… photo. `imageUrl` = its thumbnail (`https://thumb.wikimedia.org/…`, ~640–960 px), `imageCredit` = `"Wikimedia Commons · <licence>"` (e.g. `"Wikimedia Commons · CC BY-SA 4.0"`, or just `"Wikimedia Commons"` if the file has no licence name), `imageSourceUrl` = the file page `https://commons.wikimedia.org/wiki/File:…`.
   3. *Wikipedia search* (v1.1 lookup) — credit stays `"Wikipedia / Wikimedia Commons"`, source = article URL.
   So v1.1 item 1 is relaxed: `imageCredit` is one of the two forms above; `imageSourceUrl` is a Wikipedia article **or** a Commons file page. `imageUrl` is `https://thumb.wikimedia.org/…` or `https://upload.wikimedia.org/…` (no other host, `utm_*` parameters removed) or `null` — Wikimedia moved API thumbnails to thumb.wikimedia.org, which v1.1 wrongly rejected (so v1.1 found almost nothing). Clients must allow both hosts (e.g. in an `img-src` CSP).
3. **Rate limiting** (Wikimedia API etiquette): one request at a time for the whole server, ≥ 1000 ms between requests, `maxlag=5`, `User-Agent` and `Api-User-Agent` = `GarageDo/1.1 (https://github.com/wwwxadieu/garage-do)` (replaces the UA in v1.1 item 2). HTTP 429/503, any API `error` body (`maxlag`, `ratelimited`, `cirrussearch-too-busy-error`, …), other non-2xx answers and network errors pause **all** lookups: for `Retry-After` seconds (or HTTP date) when sent, otherwise 1 → 2 → 4 → … → 30 min (reset after a success). Such errors are never recorded as "no image"; the models stay queued and are retried after the pause (replaces v1.1 item 3's 30 min / 3 failures / 15 min rule). Exception: clearly permanent API errors (`badvalue`, `paramvalidation`, `toomanyvalues`, …) are logged once per code and the model is skipped (in memory, not recorded) until the next recheck period.
4. **Background coverage**: at boot and after every catalog refresh the server queues **every** model still due (not only seed models): seed models first, then Honda/Yamaha/Suzuki/Kawasaki/Piaggio/SYM, then the rest. Models returned by `GET /catalog/models` that are due are looked up first (priority). Progress is stored per model (`image_checked_at`), so a restart does not repeat finished models; a model with no image is re-checked after 7 days. Once per database and lookup version (`catalog_meta` key `image_algo`, now `v1.3.1`), misses recorded by the v1.1 lookup are cleared so they get the new passes.
5. **Volume**: ≈ 1 batch request per 10 models + 1–2 Commons requests and up to 2 search requests per model not found by the batch pass; for ~1,400 models about 2,000–3,000 requests, i.e. roughly 45–75 min at the polite rate (longer if Wikimedia asks to slow down).

## v1.4 — Official manufacturer images (added 2026-12-19)
Model photos come from the brand's official site where possible; Wikimedia (v1.3) stays the fallback. Server + small web change; no field renamed or removed.

### API
- Model (GET /catalog/models) gains `imageKind`: `"official"` | `"wikimedia"` | `null` (no image).
- Official images: `imageUrl` = image on the brand's own CDN (https, host allow-listed per brand, hotlinked — clients must load it with `referrerPolicy="no-referrer"`, as web already does), `imageCredit` = e.g. `"Honda Việt Nam · ảnh chính hãng"`, `"Yamaha Motor Việt Nam · ảnh chính hãng"`, `"Ducati · ảnh chính hãng"` (show as-is), `imageSourceUrl` = the official product page.
- GET /catalog/status gains `officialImageCount`.
- So v1.3's "`imageUrl` is always on *.wikimedia.org" holds only when `imageKind = "wikimedia"`.

### Sources (researched 2026-12-19)
| Brand | Source | Result |
|---|---|---|
| Honda | listing https://www.honda.com.vn/xe-may/san-pham → product page → 360° frame on cdn.honda.com.vn (¾ view `1.png` if a HEAD shows it exists, else `0.png`) | works (robots allows all) |
| Yamaha | https://yamaha-motor.com.vn/product-sitemap.xml → product page `og:image` (yamaha-motor.com.vn/wp/wp-content/uploads) | works |
| Ducati | https://www.ducati.com/ww/en/sitemap-ww-en.xml (`/ww/en/bikes/<family>/<model>`) → `og:image` on images.ctfassets.net (`?w=640`) | works (no /vn/ site; worldwide pages) |
| Suzuki | suzuki.com.vn | 403 to non-browser clients → skipped |
| Piaggio / Vespa | vespa.com/vn_VI | refuses non-browser fetches → skipped |
| SYM, Kawasaki | sym.com.vn, kawasaki-motors.vn | robots.txt unreachable → skipped |
| Royal Enfield, KTM, BMW Motorrad, Triumph, Harley-Davidson | — | not verified (JS-heavy / unreachable in research) → skipped |
Config: `OFFICIAL_SOURCES` in `server/src/catalog/official.ts` (sitemap or listing URL, include pattern, title source, allowed image hosts, image pick rule).

### Behaviour
1. **Crawl** (per brand, ≈ every 30 days, `catalog_meta` key `official_crawl:<brand>`): product list → each product page → title (listing text or first `<h1>`) + image → table `official_products` (migration 004). robots.txt honoured (token `GarageDo`, else `*`; 4xx robots = allowed, 5xx/unreachable = skip). One request at a time per host, ≥ 2 s apart, User-Agent `GarageDo/1.1 (https://github.com/wwwxadieu/garage-do)`, 10 s timeout, 5 MB page cap, no off-site redirects. HTTP 403/429/503 (and network errors) pause that host (Retry-After, else 15 min doubling up to 24 h) and abort that brand's crawl — the previous index is kept. Each host has its own queue: Wikimedia lookups and other brands are never blocked.
2. **Matching** (local, no network; at boot, after every refresh and after every crawl): a model gets an official image when a product title (brand prepended) passes the v1.3 matcher AND contains every model word AND starts with the model (`Winner X` ≠ "WINNER R", `Blade` ≠ "Air Blade 160/125", `Rebel 300` ≠ "Rebel 500"). Several matches → fewest extra words (edition words like "phiên bản tiêu chuẩn" and years ignored), then site order (`Wave Alpha` → "Wave Alpha 110").
3. **Priority**: official overrides an existing Wikimedia image (every model of a configured brand is re-matched after each crawl, so Wikimedia images get upgraded); the Wikimedia queue never overwrites an official image (`image_kind = 'official'` guard). If a later crawl no longer lists the product, the official image is kept.
4. **Hotlink check**: sample images from all three CDNs load directly without Referer (verified in a browser 2026-12-19). Note: Honda's 360° frames are large PNGs (≈ 2363×1575); Yamaha og:image ≈ 1024 px; Ducati resized to 640 px by its CDN.

### Web
- AddBikePage: for `imageKind = "official"` the caption shows a small **Chính hãng** badge and `Ảnh: <imageCredit>` linking to `imageSourceUrl`; Wikimedia captions unchanged.

## v1.5 — Compressed catalog images (added 2026-12-19)
Heavy originals (e.g. Honda 360° PNGs ≈ 2363×1575, several MB) are served as small WebP copies.

### GET /catalog/models/:id/image?w=320|640|960[&v=…]
- **Public** (no token — `<img>` cannot send one), rate-limited 600 requests / min / IP.
- `w` ∈ {320, 640, 960}, default 640; anything else → 400 `validation`. Unknown/malformed id, model without image, or a stored URL whose host is no longer allowed for its kind → 404 `not_found`. `v` is a cache-busting version; it only decides the Cache-Control header (see below).
- There is **no URL parameter**: the server uses the model's stored `imageUrl`, re-validates it (https; official → that brand's allowed hosts incl. its CDN params; Wikimedia → upload/thumb.wikimedia.org), downloads it through the polite client of its source (official per-host queue ≥ 2 s; Wikimedia 1 req/s chain; fails fast while that source is paused), max 15 MB, max 50 megapixels, then `sharp`: auto-rotate, fit inside `w` (never upscaled), WebP quality 72, metadata stripped.
- 200: `Content-Type: image/webp`, `ETag`, `Cache-Control: public, max-age=2592000, immutable` only when `v=` equals the version of the model's current image (otherwise `public, max-age=300`), `Cross-Origin-Resource-Policy: cross-origin`; `If-None-Match` → 304. At most 2 fetch+resize jobs run at once; with > 64 pending jobs → 503 `unavailable` (`Retry-After: 30`, `no-store`).
- 502 `image_unavailable` when the original cannot be fetched/decoded (remembered 10 min, `Retry-After: 600`, `Cache-Control: no-store`), or when a cold resize takes > 20 s (the job continues and is cached).
- Cache: table `image_cache` (migration 005) keyed by model+width, valid only while `source_url` = current `imageUrl`; LRU eviction by `last_used_at` above 300 MB total. Concurrent requests for the same key share one job; all widths share one original download. After a model gets an image (Wikimedia or official) the 320 + 640 variants are pre-made in the background, one model at a time.

### Fields
- Model gains `imageApiUrl` (String?) = `/catalog/models/<id>/image?v=<sha1(imageUrl)[0..10]>` (relative to the API base; append `&w=…`); `null` without image. The version changes whenever `imageUrl` changes, so the long browser cache is safe.
- Bike gains `modelImageApiUrl` (same, for the linked model).
- `imageUrl` / `modelImageUrl` stay the original external URL (fallback); `imageCredit` / `imageSourceUrl` still name the original source.

### Web
- Catalog list, AddBike hero and Garage cards load `imageApiUrl` with `srcset` 320w/640w/960w + `sizes`, `loading="lazy"`, `decoding="async"`, `width`/`height`, `referrerPolicy="no-referrer"`; on error they fall back to the original external URL, then to the line icon. Credit, "Chính hãng" badge and source link unchanged.

### Measured (sharp 0.35.6, libvips 8.18.8)
| Input 2363×1575 | Original | 320 w | 640 w | 960 w |
|---|---|---|---|---|
| Product-shot-like PNG (flat background, gradients, light noise) | 7,207,644 B | 8,364 B | 34,378 B | 94,064 B |
| Worst case: PNG full of per-pixel noise (test fixture) | 9,742,244 B | 5,768 B | 12,584 B | 21,368 B |

### Deploy
- `sharp` ^0.35.6 is a regular dependency (prebuilt `@img/sharp-linux-x64` + libvips for glibc, Node ≥ 20.9); `npm ci && npm run build` verified on linux x64 glibc / Node 22.

## v1.5.1 — Search-only pause (added 2026-12-19)
Server-only fix: `cirrussearch-too-busy-error` was pausing ALL Wikimedia lookups (stuck at "303 found, 1092 queued").
1. Search-backend API errors (`cirrussearch-*`, `search-*`) now pause **only search requests** (Commons file search, Wikipedia search) with their own backoff (Retry-After, else 1 → 2 → 4 … → 30 min, reset on a successful search). A search attempted while paused fails at once without a request, so the shared 1 req/s chain is never held up. Batch title lookups (`titles=…&prop=pageimages`, no search) keep running.
2. Search pressure: one request at a time (shared chain), ≥ 3 s between search requests, Commons `gsrlimit=3` (was 5), Wikipedia search `gsrlimit=3`.
3. Queue order: the batch title pass runs first for the whole queue (priority, then background); search-based work (priority first) runs only while search is not paused. A model hit by "search busy" is parked at the front of the search lane and retried when the pause ends; if search has been busy for > 1 h, that model's searches are deferred ~6 h. Neither is ever recorded as a miss (`image_checked_at` untouched).
4. Log `[images] progress: N found, N without image, N queued, N searchParked[, search paused N min]` every 5 min while the queue is active, plus once when it drains.

## v1.6 — Member sample photos ("Ảnh mẫu do thành viên đặt", added 2026-12-19)
Many catalog models have no image. Any logged-in member can set a sample photo for such a model; everyone then sees it. Server + web; no field renamed or removed.

### Fields
- Model (GET /catalog/models and the responses below): `imageKind` may now be `"user"`; new `imageUploadedByMe` (Boolean — true when the current member photo was set by the caller). For `imageKind = "user"`: `imageUrl` = `null` (there is no external original — load `imageApiUrl`), `imageApiUrl` = `/catalog/models/<id>/image?v=<version>` (the version changes on every upload), `imageCredit` = `"Ảnh thành viên · <displayName at upload time>"`, `imageSourceUrl` = `null`.
- Bike gains `modelImageKind` (`"official"|"wikimedia"|"user"|null`), `modelImageCredit` (String?), `modelImageUploadedByMe` (Boolean). For a member photo `modelImageUrl` = `null`; use `modelImageApiUrl`.
- GET /catalog/status gains `userImageCount`.

### POST /catalog/models/:id/image (auth, multipart/form-data, field `file`)
- One image ≤ 10 MB (413 `too_large` "Ảnh quá lớn (tối đa 10 MB)"). Accepted: JPEG, PNG, WebP, AVIF/HEIF that the server's libvips can decode. The prebuilt sharp has no HEVC decoder, so iPhone **HEIC** is refused with 400 "Máy chủ chưa đọc được ảnh HEIC…" (the web app re-encodes to JPEG in the browser first, so Safari users are not affected). Anything else (GIF, SVG, garbage) → 400 `validation`.
- Allowed only when the model has **no image** or its image is already a **member** image (any member may replace a member image). Official/Wikimedia image → 409 `conflict`. Unknown model → 404.
- Processing (sharp): auto-rotate by EXIF orientation, **all metadata stripped** (EXIF incl. GPS, XMP, IPTC, ICC → sRGB), fit inside 1600×1600 (never upscaled), WebP q80 → table `model_user_images` (migration 006: `model_id` PK, `user_id`, `bytes`, `width`, `height`, `size`, `created_at`). The model gets `image_kind = 'user'`, `image_credit`, `image_url` = internal marker `member:<model id>:<random token>`, `image_checked_at = now()`; old `image_cache` rows of that model are dropped; 320/640 variants are pre-made in the background.
- Rate limit: **20 member-photo uploads per hour per user**, shared with use-as-model-image (in-memory sliding window; 429 `rate_limited` + `Retry-After` seconds).
- 200 → the model DTO.

### DELETE /catalog/models/:id/image (auth)
- Only the uploader of the current member photo: someone else → 403 `forbidden` ("Chỉ người đặt ảnh mới gỡ được ảnh này"); model without member photo → 404.
- The model goes back to no image (`imageKind: null`), `image_checked_at = NULL` (due again) and is queued for the automatic lookup with priority. 200 → the model DTO.
- The same reset happens when a member's account row is deleted (DB trigger on `model_user_images`).

### POST /bikes/:id/photos/:photoId/use-as-model-image (auth)
- Bike must be the caller's (404); the bike must be linked to a catalog model (400 "Xe này chưa gắn với mẫu xe trong danh mục"); the photo must be the caller's and belong to **that bike**: kind `bike` (cover) of the bike, or `before`/`after` of one of its notes (part photos and receipts are never published) — else 404. Same rules as the upload (409 for official/Wikimedia, rate limit, processing/stripping from the stored photo bytes).
- 200 → `{ model: Model, bike: Bike }`.

### GET /catalog/models/:id/image?w=…
- Unchanged contract (v1.5). For `imageKind = "user"` it resizes from the stored bytes (no network), uses the same `image_cache` (`source_url` = the marker, so a new upload invalidates old copies), same Cache-Control/ETag rules.

### Automated sources never overwrite a member photo
- Wikimedia queue (found **and** "no image" results): `WHERE image_kind IS DISTINCT FROM 'official' AND image_kind IS DISTINCT FROM 'user'`.
- Official crawler matching: models with `image_kind = 'user'` are skipped and the UPDATE is guarded by `image_kind IS DISTINCT FROM 'user'`.

### Web
- Catalog list (Thêm xe): a model without image shows a dashed **"Ảnh mẫu"** tile (camera) in place of the thumbnail → file picker (`accept="image/*"`, gallery or camera on phones). AddBike hero without image: "Mẫu này chưa có ảnh" + **Thêm ảnh mẫu**, with a note that the photo is shown to all members and GPS info is removed. Upload shows a progress % / bar and a toast; the DTO returned by the server replaces the model in place, so the image appears immediately.
- Before upload the browser compresses the photo (≤ 1600 px JPEG q0.85, EXIF dropped by the canvas); if the browser cannot decode it, the original file is sent (≤ 10 MB).
- Member photos show `Ảnh thành viên · <Tên>` and, for my own, a **Gỡ ảnh** link (with confirmation).
- Garage: a card whose bike has no cover photo and whose model has no image shows **"Thêm ảnh mẫu"**; member model images show a small "Ảnh: <Tên>" label. The bike menu gains *Thêm ảnh mẫu*, *Dùng ảnh xe này làm ảnh mẫu* (bike has a cover photo, model has no image) and *Gỡ ảnh mẫu* (my member photo). Under the bike row, the selected bike shows a strip "<Model> chưa có ảnh mẫu" with **Dùng ảnh xe này làm ảnh mẫu** (or **Thêm ảnh mẫu** without cover), or "Ảnh mẫu của <Model>: Ảnh thành viên · Tên · Gỡ ảnh" for my own.
- The garage bike menu is now positioned against the viewport (`Menu fixed`), so it is no longer clipped by the horizontally scrolling bike row.

## v1.7 — "Hàng đang về", "Đã bán" & stock part name (added 2026-12-20)
Server + web; Android frozen. No field renamed or removed; old clients keep working (see *Compatibility*).

### Part status
`status` ∈ `planned` (Dự định) → `ordered` (Hàng đang về) → `bought` (Đã mua) → `installed` (Đã lắp) → `sold` (Đã bán). Unknown value → 400 "Trạng thái không hợp lệ".

### Part gains (migration 007)
- `expectedAt` String? `YYYY-MM-DD` — ngày dự kiến hàng về (meaningful for `ordered`). 400 "Ngày dự kiến về không hợp lệ".
- `soldPrice` Long? ≥ 0 (VND, whole line, not per unit) — giá bán lại (meaningful for `sold`). 400 "Giá bán lại không hợp lệ".
- `soldAt` String? `YYYY-MM-DD` — ngày bán. 400 "Ngày bán không hợp lệ".
- `stockName` String? ≤ 120 — tên đồ zin đã tháo (e.g. "Pô zin"). 400 "Tên đồ zin không hợp lệ". `null` = not named: clients show a suggestion derived from the part's name/category (web: `web/src/lib/parts.ts` `suggestStockName`, e.g. Pô Akrapovic → "Pô zin", category wheels → "Mâm zin", fallback "Đồ zin").
- All four: POST /notes/:id/parts and PATCH /parts/:id accept them (omitted = unchanged; `null` or `""` clears). They are **stored independently of `status`**, with one exception: a PATCH that sets `status` to anything but `ordered` without sending `expectedAt` clears `expectedAt` (so a chip tap doesn't leave a stale date that resurfaces later). `soldPrice`/`soldAt` are never cleared by a status change; the server only counts `soldPrice` while `status = sold`. The web editor sends `expectedAt` only for ordered and `soldPrice`/`soldAt` only for sold (null otherwise).
- POST /notes/:id/duplicate: all parts → planned; `expectedAt`, `soldPrice`, `soldAt`, `stockName` reset (like `stockPart`).

### Totals (Note, NoteSummary, /me/stats)
- `spent` (Đã chi) = Σ(price × quantity + laborCost) over **ordered | bought | installed | sold** — everything already paid for. `planned` stays "dự kiến" (`plannedTotal`). *(v1.0–v1.6: bought | installed.)*
- `total` unchanged (all parts); `plannedTotal + orderedTotal + boughtTotal + installedTotal + soldTotal = total`.
- NoteSummary + Note gain: `orderedCount`, `soldCount`, `recovered` (Thu lại = Σ soldPrice of parts with status sold; null price = 0), `netSpent` (Thực chi = spent − recovered).
- Note (detail) gains `orderedTotal`, `soldTotal` (purchase cost + labor of those parts).
- `installedCount`, `boughtCount`, `plannedCount`, `installedTotal`, `boughtTotal`, `plannedTotal` keep their meaning (that status only) — so "đang lắp" counts never include sold parts.
- GET /me/stats → `{ bikes, notes, spent, recovered, netSpent }` (same definitions, over all the user's parts).
- Example: planned 350k · ordered 3.2tr (incl. 200k công) · bought 1tr · installed 2tr · sold 8tr (bán lại 5tr) → total 14.55tr, spent 14.2tr, recovered 5tr, netSpent 9.2tr.

### Note status (auto)
Sold parts are no longer on the bike and are ignored: no parts → planning; all non-sold parts planned → planning; all non-sold parts installed, or every part sold → done; otherwise in_progress (ordered counts as progress).

### Legal
A sold part is no longer on the bike: `legal.highCount`, `legal.lowCount`, `legal.maxFine` (Note + NoteSummary) exclude parts with status sold. The part keeps its own `legalRisk`/`legalRuleKey` (so the hint comes back if it is set back to installed); the web hides its risk badge and leaves it out of the Pháp lý card.

### Quick-add
New status keywords (diacritics optional): `đang về`, `hàng đang về`, `đang ship`, `đang giao`, `chờ hàng`, `chờ ship`, `đã đặt`, `đã đặt hàng`, `đã order`, `đã chốt đơn`, `đặt rồi` → `ordered`; `đã bán`, `bán rồi`, `đã pass`, `đã thanh lý` → `sold`. When several appear, the furthest along wins (sold > installed > bought > ordered > planned). **Change:** `đã đặt` / `đã order` / `đặt rồi` used to give `bought`; they now give `ordered`. `đã mua`, `mua rồi`, `đã có` → bought, `đã lắp` → installed, `chưa mua` → planned are unchanged.

### Migration 007 (`server/migrations/007_part_status_v17.sql`)
Idempotent. Drops `parts_status_check` (the name Postgres gave the inline CHECK of migration 001) and any other CHECK on `parts` mentioning `status`, re-adds `parts_status_check` with the 5 values; `ADD COLUMN IF NOT EXISTS expected_at date, sold_price bigint, sold_at date, stock_name text` with `parts_sold_price_check (≥ 0)` and `parts_stock_name_check (≤ 120 chars)`. Existing rows are untouched (stock_name stays NULL → UI suggestion).

### Compatibility
- Old clients (Android v1.0) sending `planned|bought|installed` work unchanged; PATCH without the new fields leaves them as they are.
- Old clients may now *receive* `ordered`/`sold` in Part.status (only if the part was set so on the web or via the new quick-add keywords). Android parses `status` as a plain String; how it renders an unknown value is up to that client (not changed — Android is frozen). Its "đã chi" now also includes ordered/sold parts (server-side `spent`).

### Web
- PartEditor: 5-option status picker (flow row Dự định · Hàng đang về · Đã mua · Đã lắp, "Đã bán" below); Hàng đang về shows **Ngày dự kiến về** + "Còn N ngày" / "Đã quá ngày hẹn N ngày"; Đã bán shows **Giá bán lại** + **Ngày bán** (defaults to today). With a stock option chosen: **Tên đồ zin** input, prefilled with the suggestion (follows name/category until edited).
- Status chip tap cycles planned → ordered → bought → installed → planned; a sold chip opens the editor (selling needs price/date).
- Note detail: filter chips with counts (Tất cả · Hàng đang về · Đã lắp · Đã mua · Dự định · Đã bán; empty ones hidden), a summary line for the active filter ("2 món · giá mua … · thu lại …", "1 món trễ hẹn"); cost card shows đang về / đã bán and, when something was sold, **Đã chi · Thu lại · Thực chi**. Badges: "Dự kiến về dd/mm/yyyy", overdue → orange "Trễ N ngày · hẹn …" + orange chip outline; sold → "Bán lại 3tr · dd/mm/yyyy"; sold rows dimmed. `?loc=ordered|sold` opens a note pre-filtered.
- Notes list: chips Tất cả · Hàng đang về (N món) · Đã bán (N món) filter notes that contain such items; cards' progress text includes "N đang về · N đã bán"; progress bar adds a striped amber "đang về" segment and excludes sold parts.
- StockCard and CSV: "<tên đồ zin> · thay bằng <tên món mới>" (fixes the card showing the new part's name as the stock part). CSV gains columns Ngày dự kiến về, Giá bán lại, Ngày bán, Tình trạng đồ zin; sold parts have no legal risk in the CSV.
- Tests: `web/tests/parts.test.ts` (`npm test` in web/, Node ≥ 22.6 `--experimental-strip-types`).

## v1.8 — Bike status "Đang dùng / Hàng đang về / Đã bán" (added 2026-12-20)
Status of the **bike itself** (v1.7 part statuses unchanged). Server + web; Android frozen; additive only.

### Bike gains (migration 008)
- `status` ∈ `owned` (Đang dùng, default) | `incoming` (Hàng đang về — xe đã đặt/cọc, chưa về) | `sold` (Đã bán). Unknown → 400 "Trạng thái xe không hợp lệ".
- `expectedAt` String? `YYYY-MM-DD` — ngày xe về (incoming). 400 "Ngày xe về không hợp lệ".
- `soldPrice` Long? ≥ 0 — giá bán xe (VND). 400 "Giá bán xe không hợp lệ".
- `soldAt` String? `YYYY-MM-DD` — ngày bán. 400 "Ngày bán xe không hợp lệ".
- POST /bikes: all optional; omitted `status` → `owned` (old payloads unchanged). `expectedAt` is stored only when `status = incoming`.
- PATCH /bikes/:id: omitted = unchanged; `null`/`""` clears. Like v1.7 parts: a PATCH setting `status` to anything but `incoming` without `expectedAt` clears `expectedAt`; `soldPrice`/`soldAt` are never cleared by a status change (only counted while sold).
- GET /bikes order unchanged (newest first); the web sorts owned → incoming → sold.
- A sold bike keeps its notes, parts and photos; notes can still be read, edited and added. Its parts still count in `spent`/`recovered`/`netSpent` (spending history).

### GET /me/stats gains
`bikesOwned`, `bikesIncoming`, `bikesSold` (counts per status; `bikes` keeps its meaning = all bikes) and `bikeSoldRecovered` = Σ `soldPrice` of bikes with status sold (null = 0). It is **not** subtracted from `netSpent` (which stays parts-only).

### Migration 008 (`server/migrations/008_bike_status_v18.sql`)
Idempotent. `ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'owned', expected_at date, sold_price bigint, sold_at date`; existing rows → `owned`; constraints `bikes_status_check` (3 values) and `bikes_sold_price_check` (≥ 0).

### Compatibility
Old clients (Android v1.0) never send `status`: create → owned, patch leaves it. They receive the 4 extra Bike fields and the extra stats fields (ignored by a lenient JSON parser). They do not know a bike is sold/incoming; `bikes` in stats still counts every bike.

### Web
- Garage card: badge next to the style tag — "Hàng đang về · Về dd/mm" (or "Về hôm nay", orange "Trễ N ngày"), "Đã bán · Bán dd/mm · 38tr" with the card dimmed; no badge for Đang dùng. Sidebar shows the status in the meta line, sold dimmed.
- Bike menu "Trạng thái xe…" → sheet with 3-option segmented control, Ngày xe về / Giá bán + Ngày bán (defaults today). AddBike: "Tình trạng xe" Đang dùng · Xe đang về (+ ngày xe về).
- Order owned → incoming → sold; a segmented filter "Tất cả · Đang dùng · Đang về · Đã bán" with counts appears only when ≥ 1 bike is not owned. Stats tile "Xe" = owned + incoming.
- A sold bike's notes: hint "Xe đã bán — ghi chú cũ vẫn được giữ…" in the garage, tag "Xe đã bán" next to the bike name in note detail.
- Also in v1.8 (web only): catalog/model images use `object-fit: contain` (garage card 16:10, max 176 px; catalog thumbs; AddBike hero) so product shots are never cropped; note title shows as text + pencil ("Đổi tên ghi chú"), tap to rename inline (Enter/blur save immediately, Esc also saves (v1.8.1, user request), autosave kept); AddBike catalog filters are two dropdown buttons "Kiểu xe: … ▾" / "Hãng: … ▾" (bottom sheet on phones, popover ≥ 768 px, grid with counts + check, arrow-key navigation) plus removable active-filter chips and "Xoá lọc".
- Tests: `web/tests/bikes.test.ts`, `server/src/routes/bikes.v18.test.ts`.
