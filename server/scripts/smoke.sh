#!/usr/bin/env bash
# End-to-end smoke test for the Garage Độ API.
# Usage: BASE=http://localhost:8080 ./scripts/smoke.sh      (needs curl + jq)
# Creates two throwaway users (random emails) and exercises the whole contract.
set -euo pipefail

BASE="${BASE:-http://localhost:8080}"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
PASS=0
FAIL=0

ok()   { PASS=$((PASS + 1)); echo "  ✓ $*"; }
bad()  { FAIL=$((FAIL + 1)); echo "  ✗ $*"; }
# expect <desc> <expected-status> <actual-status>
expect() { if [ "$2" = "$3" ]; then ok "$1 ($3)"; else bad "$1: expected $2, got $3 — $(cat "$TMP/body" 2>/dev/null | head -c 300)"; fi; }
# check <desc> <jq-filter-that-must-be-true> (on $TMP/body)
check() { if jq -e "$2" "$TMP/body" >/dev/null 2>&1; then ok "$1"; else bad "$1 — filter: $2 — body: $(head -c 400 "$TMP/body")"; fi; }

# req METHOD PATH [TOKEN] [JSON]  → prints status, body in $TMP/body
req() {
  local method="$1" path="$2" token="${3:-}" data="${4:-}"
  local args=(-s -o "$TMP/body" -w '%{http_code}' -X "$method" "$BASE$path")
  [ -n "$token" ] && args+=(-H "authorization: Bearer $token")
  [ -n "$data" ] && args+=(-H 'content-type: application/json' --data-binary "$data")
  curl "${args[@]}"
}
body() { jq -r "$1" "$TMP/body"; }

RND="$(date +%s)$RANDOM"
A_EMAIL="  Smoke.A.$RND@Example.com "
B_EMAIL="smoke.b.$RND@example.com"

echo "== health"
s=$(req GET /health); expect "GET /health" 200 "$s"; check "health ok" '.ok == true and .version == "1.0.0"'

echo "== auth"
s=$(req POST /auth/register "" "{\"email\":\"$A_EMAIL\",\"password\":\"matkhau123\",\"displayName\":\"Tèo Exciter\"}")
expect "register A" 201 "$s"; TA=$(body .token); check "email lowercased/trimmed" ".user.email == \"smoke.a.$RND@example.com\""
check "user shape" '.user | has("id") and has("email") and has("displayName") and has("createdAt")'
s=$(req POST /auth/register "" "{\"email\":\"smoke.a.$RND@example.com\",\"password\":\"matkhau123\",\"displayName\":\"x\"}")
expect "duplicate email → 409" 409 "$s"; check "conflict code" '.error.code == "conflict"'
s=$(req POST /auth/register "" '{"email":"bad","password":"123","displayName":""}')
expect "invalid register → 400" 400 "$s"; check "validation code" '.error.code == "validation" and (.error.message|length>0)'
s=$(req POST /auth/login "" "{\"email\":\"SMOKE.A.$RND@example.com\",\"password\":\"matkhau123\"}")
expect "login A (case-insensitive)" 200 "$s"; TA=$(body .token)
s=$(req POST /auth/login "" "{\"email\":\"smoke.a.$RND@example.com\",\"password\":\"wrongpass\"}")
expect "wrong password → 401" 401 "$s"; check "unauthorized code" '.error.code == "unauthorized"'
s=$(req POST /auth/register "" "{\"email\":\"$B_EMAIL\",\"password\":\"matkhau456\",\"displayName\":\"Bin R15\"}")
expect "register B" 201 "$s"; TB=$(body .token)

echo "== me"
s=$(req GET /me); expect "GET /me without token → 401" 401 "$s"
s=$(req GET /me "garbage.token.here"); expect "GET /me bad token → 401" 401 "$s"
s=$(req GET /me "$TA"); expect "GET /me" 200 "$s"; check "displayName" '.displayName == "Tèo Exciter"'
s=$(req PATCH /me "$TA" '{"displayName":"  Tèo Ex155  "}'); expect "PATCH /me" 200 "$s"; check "trimmed name" '.displayName == "Tèo Ex155"'

echo "== catalog"
s=$(req GET /catalog/status "$TA"); expect "catalog status" 200 "$s"; check "status shape" '.brandCount >= 12 and .modelCount >= 80 and (.source|type=="string")'
s=$(req GET /catalog/brands "$TA"); expect "brands" 200 "$s"
check "brand order" '[.[0:6][].name] == ["Honda","Yamaha","Suzuki","Kawasaki","Piaggio","SYM"]'
HONDA=$(body '.[0].id'); YAMAHA=$(body '.[1].id')
s=$(req GET "/catalog/models?brandId=$YAMAHA&q=exciter" "$TA"); expect "models by brand+q" 200 "$s"
check "exciter found" 'length >= 2 and all(.[]; .brandName == "Yamaha") and (.[0] | has("type") and has("years") and has("cc"))'
EX155=$(jq -r '[.[] | select(.name == "Exciter 155 VVA")][0].id' "$TMP/body")
s=$(req GET "/catalog/models?q=winner%20x" "$TA"); check "q 'winner x'" 'length == 1 and .[0].name == "Winner X"'
s=$(req GET "/catalog/models?q=V%C3%8CSI%C3%94N" "$TA"); expect "diacritic-insensitive q (VÌSIÔN)" 200 "$s"; check "finds Vision" 'any(.[]; .name=="Vision")'
s=$(req GET "/catalog/models?q=%C4%91" "$TA"); expect "q=đ ok" 200 "$s"
s=$(req GET "/catalog/models?q=100%25" "$TA"); expect "q with % is escaped" 200 "$s"; check "no match" 'length == 0'
s=$(req GET "/catalog/models" "$TA"); check "max 100" 'length <= 100 and length > 0'

echo "== catalog styles & images (v1.1)"
s=$(req GET /catalog/styles "$TA"); expect "GET /catalog/styles" 200 "$s"
check "styles order + labels" '[.[].key][0:9] == ["sport","naked","scooter","underbone","adventure","touring","cruiser","classic","offroad"] and .[2].label=="Tay ga" and .[3].label=="Xe số / Côn tay" and all(.[]; (.count|type)=="number")'
check "seed counts" '([.[]|select(.key=="scooter")][0].count >= 20) and ([.[]|select(.key=="sport")][0].count >= 5)'
check "other omitted when 0 / present when >0" 'all(.[]; .key != "other" or .count > 0)'
s=$(req GET "/catalog/models?q=exciter" "$TA"); check "model v1.1 fields" '.[0] | has("style") and has("imageUrl") and has("imageCredit") and has("imageSourceUrl") and .style=="underbone"'
check "imageUrl null or wikimedia https" 'all(.[]; .imageUrl == null or (.imageUrl|startswith("https://upload.wikimedia.org/")))'
s=$(req GET "/catalog/models?style=sport" "$TA"); expect "models style=sport" 200 "$s"; check "only sport" 'length > 0 and all(.[]; .style=="sport") and any(.[]; .name=="CBR150R")'
CBR=$(jq -r '[.[] | select(.name=="CBR150R")][0].id' "$TMP/body")
s=$(req GET "/catalog/models?style=scooter&brandId=$HONDA" "$TA"); check "style+brand" 'length >= 8 and all(.[]; .style=="scooter" and .brandName=="Honda")'
s=$(req GET "/catalog/models?style=naked&q=mt" "$TA"); check "style+q" 'length >= 2 and all(.[]; .style=="naked")'
s=$(req GET "/catalog/models?style=rocket" "$TA"); expect "bad style → 400" 400 "$s"; check "vi message" '.error.code=="validation" and .error.message=="Kiểu xe không hợp lệ"'
s=$(req POST /catalog/refresh "$TA"); expect "refresh" 200 "$s"; check "refresh returns status" 'has("updatedAt") and has("source") and has("brandCount") and has("modelCount")'
s=$(req POST /catalog/refresh "$TA"); expect "refresh again (rate-limited, still 200 status)" 200 "$s"

echo "== bikes"
s=$(req POST /bikes "$TA" "{\"brandName\":\"Yamaha\",\"modelName\":\"Exciter 155 VVA\",\"modelId\":\"$EX155\",\"year\":2023,\"color\":\"Xanh GP\",\"nickname\":\"Ex xanh\"}")
expect "create bike" 201 "$s"; BIKE=$(body .id)
check "bike shape" '.brandName=="Yamaha" and .year==2023 and .noteCount==0 and .coverPhotoId==null and has("createdAt") and has("updatedAt")'
s=$(req POST /bikes "$TA" '{"brandName":"Honda","modelName":"Xe tự ráp"}'); expect "manual bike (no modelId)" 201 "$s"; BIKE2=$(body .id)
s=$(req POST /bikes "$TA" '{"brandName":"Honda","modelName":"X","modelId":"00000000-0000-0000-0000-000000000000"}'); expect "unknown modelId → 400" 400 "$s"
s=$(req GET /bikes "$TA"); check "bike copies model style" "[.[] | select(.id==\"$BIKE\")][0] | .style==\"underbone\" and has(\"modelImageUrl\")"
check "manual bike style other, no image" "[.[] | select(.id==\"$BIKE2\")][0] | .style==\"other\" and .modelImageUrl==null"
s=$(req POST /bikes "$TA" "{\"brandName\":\"Yamaha\",\"modelName\":\"Exciter 155 VVA\",\"modelId\":\"$EX155\",\"style\":\"sport\"}")
expect "create bike with explicit style" 201 "$s"; BIKE3=$(body .id); check "explicit style wins" '.style=="sport"'
s=$(req POST /bikes "$TA" '{"brandName":"Honda","modelName":"X","style":"rocket"}'); expect "bad bike style → 400" 400 "$s"; check "vi message" '.error.message=="Kiểu xe không hợp lệ"'
s=$(req PATCH "/bikes/$BIKE3" "$TA" '{"style":"classic"}'); expect "patch style" 200 "$s"; check "patched style" '.style=="classic"'
s=$(req GET "/bikes?style=classic" "$TA"); expect "GET /bikes?style=classic" 200 "$s"; check "filtered" "length==1 and .[0].id==\"$BIKE3\""
s=$(req GET "/bikes?style=underbone" "$TA"); check "filter underbone" "length==1 and .[0].id==\"$BIKE\""
s=$(req GET "/bikes?style=nope" "$TA"); expect "bad filter → 400" 400 "$s"
s=$(req DELETE "/bikes/$BIKE3" "$TA"); expect "delete style bike" 204 "$s"
s=$(req PATCH "/bikes/$BIKE2" "$TA" "{\"modelId\":\"$CBR\"}"); expect "patch modelId" 200 "$s"; check "new model style copied" '.style=="sport"'
s=$(req PATCH "/bikes/$BIKE2" "$TA" '{"modelId":null,"style":"other"}'); check "back to manual/other" '.style=="other" and .modelId==null and .modelImageUrl==null'
s=$(req PATCH "/bikes/$BIKE2" "$TA" '{"nickname":"Con cũ","year":2015}'); expect "patch bike" 200 "$s"; check "patched" '.nickname=="Con cũ" and .year==2015'
s=$(req PATCH "/bikes/$BIKE2" "$TA" '{"nickname":null}'); check "clear nickname" '.nickname==null and .year==2015'
s=$(req GET /bikes "$TA"); expect "list bikes" 200 "$s"; check "newest first" "length==2 and .[0].id==\"$BIKE2\""

echo "== notes"
s=$(req POST "/bikes/$BIKE/notes" "$TA" '{"title":"Gói độ Tết 2027","body":"Lên pô, phuộc, đèn cho chuyến đi Đà Lạt."}')
expect "create note" 201 "$s"; NOTE=$(body .id)
check "note shape" '.status=="planning" and .partCount==0 and .total==0 and .bikeName=="Yamaha Exciter 155 VVA" and (.parts|length)==0 and (.photos|length)==0 and .snippet != null'
s=$(req PATCH "/notes/$NOTE" "$TA" '{"body":"Autosave nội dung mới"}'); expect "patch note" 200 "$s"; check "body saved" '.body=="Autosave nội dung mới"'

echo "== parts"
s=$(req POST "/notes/$NOTE/parts" "$TA" '{"name":"Pô SC Project","category":"exhaust","price":4500000,"shop":"Hùng Motor","link":"https://example.com/po","status":"installed"}')
expect "create part" 201 "$s"; P1=$(body .id); check "part shape" '.price==4500000 and .quantity==1 and .position==0 and .status=="installed"'
s=$(req POST "/notes/$NOTE/parts" "$TA" '{"name":"Phuộc YSS","price":3000000,"quantity":2,"status":"bought"}')
expect "create part 2" 201 "$s"; P2=$(body .id); check "default category" '.category=="other" and .position==1'
s=$(req POST "/notes/$NOTE/parts" "$TA" '{"name":"x","price":-1}'); expect "negative price → 400" 400 "$s"
s=$(req POST "/notes/$NOTE/parts" "$TA" '{"name":"x","category":"rocket"}'); expect "bad category → 400" 400 "$s"
s=$(req POST "/notes/$NOTE/quick-add" "$TA" '{"text":"Gương gù 350k shop ABC"}')
expect "quick-add" 201 "$s"; P3=$(body .id)
check "quick-add parsed" '.name=="Gương gù" and .price==350000 and .shop=="ABC" and .category=="controls" and .status=="planned"'
s=$(req POST "/notes/$NOTE/quick-add" "$TA" '{"text":"Đèn bi cầu 1tr2 @Đèn Xe SG đã mua"}')
expect "quick-add 2" 201 "$s"; check "quick-add 2 parsed" '.price==1200000 and .shop=="Đèn Xe SG" and .status=="bought" and .category=="electrical"'
s=$(req POST "/notes/$NOTE/quick-add" "$TA" '{"text":"350k"}'); expect "quick-add without name → 400" 400 "$s"
s=$(req PATCH "/parts/$P2" "$TA" '{"status":"installed","shop":"Shop2Banh"}'); expect "patch part" 200 "$s"; check "patched part" '.status=="installed" and .shop=="Shop2Banh"'
s=$(req GET "/notes/$NOTE" "$TA"); expect "get note" 200 "$s"
# parts: 4.5M installed, 3M*2 installed, 350k planned, 1.2M bought
check "totals" '.partCount==4 and .installedCount==2 and .boughtCount==1 and .plannedCount==1 and .total==12050000 and .spent==11700000 and .installedTotal==10500000 and .boughtTotal==1200000 and .plannedTotal==350000'
check "status in_progress" '.status=="in_progress"'
check "parts ordered" '[.parts[].position] == [0,1,2,3]'
s=$(req GET "/bikes/$BIKE/notes" "$TA"); expect "list notes" 200 "$s"; check "summary has no body/parts" 'length==1 and (.[0]|has("parts")|not) and .[0].snippet=="Autosave nội dung mới"'
s=$(req GET /me/shops "$TA"); expect "shops" 200 "$s"; check "shops list (most recent first)" '.[0]=="Shop2Banh" and length==4 and (index("ABC") != null) and (index("Hùng Motor") != null)'
s=$(req PATCH "/notes/$NOTE" "$TA" '{"status":"done"}'); check "manual status override" '.status=="done"'
s=$(req PATCH "/notes/$NOTE" "$TA" '{"statusAuto":true}'); check "back to auto" '.status=="in_progress"'

echo "== photos"
printf '\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x02\x00\x00\x00\x03\x08\x02\x00\x00\x00\x00\x00\x00\x00' > "$TMP/img.png"
printf 'GIF89a\x01\x00\x01\x00' > "$TMP/fake.png"
{ printf '\xff\xd8\xff'; head -c $((5 * 1024 * 1024 + 10)) /dev/zero; } > "$TMP/big.jpg"
up() { curl -s -o "$TMP/body" -w '%{http_code}' -X POST "$BASE/photos" -H "authorization: Bearer $1" "${@:2}"; }
s=$(up "$TA" -F "file=@$TMP/img.png;type=image/png" -F kind=before -F "noteId=$NOTE"); expect "upload before" 201 "$s"
PH1=$(body .id); check "photo shape" ".url==\"/photos/$PH1\" and .kind==\"before\" and .noteId==\"$NOTE\" and .width==2 and .height==3"
s=$(up "$TA" -F "file=@$TMP/img.png;type=image/png" -F kind=before -F "noteId=$NOTE"); expect "re-upload before (replaces)" 201 "$s"; PH2=$(body .id)
s=$(req GET "/photos/$PH1" "$TA"); expect "old before photo replaced → 404" 404 "$s"
s=$(up "$TA" -F "file=@$TMP/img.png" -F kind=part -F "partId=$P1"); expect "upload part photo" 201 "$s"; check "part photo linked" ".partId==\"$P1\" and .noteId==\"$NOTE\""
s=$(up "$TA" -F "file=@$TMP/img.png" -F kind=bike -F "bikeId=$BIKE"); expect "upload bike cover" 201 "$s"; COVER=$(body .id)
s=$(req GET /bikes "$TA"); check "coverPhotoId set" "[.[] | select(.id==\"$BIKE\")][0].coverPhotoId == \"$COVER\""
s=$(up "$TA" -F "file=@$TMP/fake.png;type=image/png" -F kind=before -F "noteId=$NOTE"); expect "fake image (magic bytes) → 400" 400 "$s"
s=$(up "$TA" -F "file=@$TMP/big.jpg;type=image/jpeg" -F kind=after -F "noteId=$NOTE"); expect ">5MB → 413" 413 "$s"; check "too_large code" '.error.code=="too_large"'
s=$(up "$TA" -F "file=@$TMP/img.png" -F kind=before); expect "before without noteId → 400" 400 "$s"
code=$(curl -s -D "$TMP/headers" -o "$TMP/dl.bin" -w '%{http_code}' "$BASE/photos/$PH2" -H "authorization: Bearer $TA")
expect "download photo" 200 "$code"
if grep -qi '^content-type: image/png' "$TMP/headers"; then ok "content-type image/png"; else bad "content-type: $(grep -i content-type "$TMP/headers")"; fi
if grep -qi '^cache-control: private' "$TMP/headers"; then ok "cache-control private"; else bad "cache-control missing"; fi
if cmp -s "$TMP/dl.bin" "$TMP/img.png"; then ok "bytes round-trip"; else bad "bytes differ"; fi
s=$(req GET "/photos/$PH2"); expect "download without auth → 401" 401 "$s"
s=$(req GET "/notes/$NOTE" "$TA"); check "note lists 2 photos" '(.photos|length)==2'

echo "== stats"
s=$(req GET /me/stats "$TA"); expect "stats" 200 "$s"; check "stats values" '.bikes==2 and .notes==1 and .spent==11700000'

echo "== duplicate"
s=$(req POST "/notes/$NOTE/duplicate" "$TA"); expect "duplicate" 201 "$s"; NOTE2=$(body .id)
check "copy reset" '.title=="Gói độ Tết 2027 (bản sao)" and .partCount==4 and .plannedCount==4 and .spent==0 and .status=="planning" and (.photos|length)==0'

echo "== cross-user isolation (B must see nothing of A → 404)"
s=$(req GET /bikes "$TB"); check "B has no bikes" 'length==0'
s=$(req GET "/bikes/$BIKE/notes" "$TB"); expect "B list A's notes" 404 "$s"
s=$(req POST "/bikes/$BIKE/notes" "$TB" '{"title":"hack"}'); expect "B create note on A's bike" 404 "$s"
s=$(req PATCH "/bikes/$BIKE" "$TB" '{"nickname":"pwn"}'); expect "B patch A's bike" 404 "$s"
s=$(req DELETE "/bikes/$BIKE" "$TB"); expect "B delete A's bike" 404 "$s"
s=$(req GET "/notes/$NOTE" "$TB"); expect "B get A's note" 404 "$s"; check "not_found code" '.error.code=="not_found"'
s=$(req PATCH "/notes/$NOTE" "$TB" '{"title":"pwn"}'); expect "B patch A's note" 404 "$s"
s=$(req POST "/notes/$NOTE/duplicate" "$TB"); expect "B duplicate A's note" 404 "$s"
s=$(req POST "/notes/$NOTE/parts" "$TB" '{"name":"x"}'); expect "B add part to A's note" 404 "$s"
s=$(req POST "/notes/$NOTE/quick-add" "$TB" '{"text":"Gương 100k"}'); expect "B quick-add on A's note" 404 "$s"
s=$(req PATCH "/parts/$P1" "$TB" '{"price":1}'); expect "B patch A's part" 404 "$s"
s=$(req DELETE "/parts/$P1" "$TB"); expect "B delete A's part" 404 "$s"
s=$(req GET "/photos/$PH2" "$TB"); expect "B download A's photo" 404 "$s"
s=$(req DELETE "/photos/$PH2" "$TB"); expect "B delete A's photo" 404 "$s"
s=$(up "$TB" -F "file=@$TMP/img.png" -F kind=before -F "noteId=$NOTE"); expect "B upload to A's note" 404 "$s"
s=$(req GET /me/stats "$TB"); check "B stats zero" '.bikes==0 and .notes==0 and .spent==0'
s=$(req GET /me/shops "$TB"); check "B shops empty" 'length==0'
s=$(req GET "/notes/not-a-uuid" "$TA"); expect "malformed id → 404" 404 "$s"
s=$(req DELETE "/notes/$NOTE" "$TB"); expect "B delete A's note" 404 "$s"
s=$(req GET "/notes/$NOTE" "$TA"); expect "A's note still there" 200 "$s"; check "A's data untouched" '.title=="Gói độ Tết 2027" and .partCount==4'

echo "== deletes"
s=$(req DELETE "/photos/$PH2" "$TA"); expect "delete photo" 204 "$s"
s=$(req DELETE "/parts/$P3" "$TA"); expect "delete part" 204 "$s"
s=$(req DELETE "/notes/$NOTE2" "$TA"); expect "delete note" 204 "$s"
s=$(req DELETE "/bikes/$BIKE" "$TA"); expect "delete bike (cascade)" 204 "$s"
s=$(req GET "/notes/$NOTE" "$TA"); expect "cascaded note gone" 404 "$s"
s=$(req GET "/photos/$COVER" "$TA"); expect "cascaded cover photo gone" 404 "$s"
s=$(req GET /me/stats "$TA"); check "stats after delete" '.bikes==1 and .notes==0 and .spent==0'
s=$(req GET /nope "$TA"); expect "unknown route → 404" 404 "$s"

echo "== v1.2 legal rules"
s=$(req GET /legal/rules); expect "GET /legal/rules without token → 401" 401 "$s"
s=$(req GET /legal/rules "$TA"); expect "GET /legal/rules" 200 "$s"
check "rules meta" '.updatedAt=="2026-12-19" and .source=="Nghị định 168/2024/NĐ-CP (sửa đổi bởi NĐ 238/2026/NĐ-CP)" and .disclaimer=="Thông tin tham khảo, không phải tư vấn pháp lý."'
check "rules keys in order" '[.rules[].key] == ["structure_change","exhaust","horn","lights","light_sound_device","paint_color","plate"]'
check "rule shape" 'all(.rules[]; has("title") and (.risk=="high" or .risk=="low") and has("article") and has("who") and (.fineMin|type)=="number" and (.fineMax|type)=="number" and has("extra") and (.sourceUrl|startswith("https://thuvienphapluat.vn/")) and (.keywords|type)=="array" and (.categories|type)=="array")'
check "exhaust + plate values" '(.rules[1] | .fineMin==2000000 and .fineMax==3000000 and .who=="Người điều khiển" and .article=="Đ14 k2 điểm d") and .rules[6].extra=="Trừ 6 điểm GPLX"'

echo "== v1.2 part fields"
s=$(req POST "/bikes/$BIKE2/notes" "$TA" '{"title":"Gói v1.2"}'); expect "create v1.2 note" 201 "$s"; N3=$(body .id)
check "empty note v1.2 aggregates" '.laborTotal==0 and .legal=={"highCount":0,"lowCount":0,"maxFine":0} and .stockSummary=={"kept":0,"sold":0,"discarded":0}'
s=$(req POST "/notes/$N3/parts" "$TA" '{"name":"Pô độ inox","category":"exhaust","price":4000000,"laborCost":200000,"installNote":"Vừa Exciter 155, chế pát","warrantyUntil":"2027-06-30","stockPart":"kept","stockNote":"Pô zin để ở nhà","status":"installed"}')
expect "create part with v1.2 fields" 201 "$s"; Q1=$(body .id)
check "v1.2 fields echoed" '.laborCost==200000 and .installNote=="Vừa Exciter 155, chế pát" and .warrantyUntil=="2027-06-30" and .stockPart=="kept" and .stockNote=="Pô zin để ở nhà" and .photos==[]'
check "legal auto-suggested (pô → exhaust/high)" '.legalRisk=="high" and .legalRuleKey=="exhaust" and .legalAuto==true'
s=$(req POST "/notes/$N3/parts" "$TA" '{"name":"Bao tay","category":"controls","price":300000}'); expect "create bao tay" 201 "$s"; Q2=$(body .id)
check "bao tay → none, defaults" '.legalRisk=="none" and .legalRuleKey==null and .legalAuto==true and .laborCost==0 and .installNote==null and .warrantyUntil==null and .stockPart==null and .stockNote==null'
s=$(req POST "/notes/$N3/parts" "$TA" '{"name":"Tem dán","category":"body","price":100000,"status":"bought","legalRisk":"low"}')
expect "create part with manual risk" 201 "$s"; Q3=$(body .id); check "manual risk → legalAuto false" '.legalRisk=="low" and .legalRuleKey==null and .legalAuto==false'
s=$(req POST "/notes/$N3/parts" "$TA" '{"name":"x","laborCost":-1}'); expect "negative laborCost → 400" 400 "$s"; check "vi message labor" '.error.message=="Tiền công không hợp lệ"'
s=$(req POST "/notes/$N3/parts" "$TA" '{"name":"x","warrantyUntil":"2027-02-30"}'); expect "bad date → 400" 400 "$s"; check "vi message date" '.error.message=="Ngày hết bảo hành không hợp lệ"'
s=$(req POST "/notes/$N3/parts" "$TA" '{"name":"x","stockPart":"lost"}'); expect "bad stockPart → 400" 400 "$s"
s=$(req POST "/notes/$N3/parts" "$TA" '{"name":"x","legalRuleKey":"nope"}'); expect "bad legalRuleKey → 400" 400 "$s"; check "vi message rule" '.error.message=="Quy định không hợp lệ"'
s=$(req POST "/notes/$N3/parts" "$TA" '{"name":"x","legalRisk":"medium"}'); expect "bad legalRisk → 400" 400 "$s"
s=$(req POST "/notes/$N3/parts" "$TA" '{"name":"x","stockNote":"'"$(printf 'a%.0s' $(seq 1 501))"'"}'); expect "stockNote > 500 → 400" 400 "$s"

echo "== v1.2 quick-add"
s=$(req POST "/notes/$N3/quick-add" "$TA" '{"text":"Đèn bi cầu 1tr2 công 150k đã lắp"}'); expect "quick-add with labor" 201 "$s"; Q4=$(body .id)
check "labor parsed + legal lights" '.name=="Đèn bi cầu" and .price==1200000 and .laborCost==150000 and .status=="installed" and .legalRisk=="low" and .legalRuleKey=="lights" and .legalAuto==true'
s=$(req POST "/notes/$N3/quick-add" "$TA" '{"text":"Sơn dàn áo đen 2tr tiền công 500k đã mua"}'); expect "quick-add paint" 201 "$s"
check "paint_color (đen ≠ đèn)" '.name=="Sơn dàn áo đen" and .price==2000000 and .laborCost==500000 and .legalRuleKey=="paint_color" and .legalRisk=="low"'
s=$(req POST "/notes/$N3/quick-add" "$TA" '{"text":"Phuộc YSS 3tr"}'); expect "quick-add unknown" 201 "$s"
check "category-only → unknown" '.legalRisk=="unknown" and .legalRuleKey=="structure_change" and .legalAuto==true and .laborCost==0'
s=$(req POST "/notes/$N3/quick-add" "$TA" '{"text":"Lon pô Akrapovic 1tr"}'); expect "quick-add 2nd exhaust" 201 "$s"; check "exhaust high" '.legalRuleKey=="exhaust" and .legalRisk=="high"'

echo "== v1.2 patch legal"
s=$(req PATCH "/parts/$Q2" "$TA" '{"name":"Còi Denso","category":"electrical","stockPart":"kept"}'); expect "rename auto part" 200 "$s"
check "re-suggested horn" '.legalRuleKey=="horn" and .legalRisk=="high" and .legalAuto==true and .stockPart=="kept" and .photos==[]'
s=$(req PATCH "/parts/$Q1" "$TA" '{"legalRuleKey":null,"legalRisk":"none"}'); expect "manual override" 200 "$s"; check "override sticks" '.legalRisk=="none" and .legalRuleKey==null and .legalAuto==false'
s=$(req PATCH "/parts/$Q1" "$TA" '{"name":"Pô SC Project"}'); check "rename keeps manual choice" '.name=="Pô SC Project" and .legalRisk=="none" and .legalAuto==false'
s=$(req PATCH "/parts/$Q1" "$TA" '{"legalAuto":true}'); check "legalAuto:true re-suggests" '.legalRisk=="high" and .legalRuleKey=="exhaust" and .legalAuto==true'
s=$(req PATCH "/parts/$Q1" "$TA" '{"warrantyUntil":null,"stockPart":"sold","laborCost":200000}'); expect "patch v1.2 fields" 200 "$s"
check "warranty cleared, stock sold, other fields kept" '.warrantyUntil==null and .stockPart=="sold" and .installNote=="Vừa Exciter 155, chế pát" and .laborCost==200000'
s=$(req PATCH "/parts/$Q1" "$TA" '{"warrantyUntil":"2028-01-15"}'); check "warranty set" '.warrantyUntil=="2028-01-15"'
s=$(req PATCH "/parts/$Q1" "$TA" '{"laborCost":1.5}'); expect "non-integer labor → 400" 400 "$s"

echo "== v1.2 receipt photos"
s=$(up "$TA" -F "file=@$TMP/img.png" -F kind=receipt); expect "receipt without partId → 400" 400 "$s"
s=$(up "$TA" -F "file=@$TMP/img.png" -F kind=receipt -F "noteId=$N3"); expect "receipt with only noteId → 400" 400 "$s"
s=$(up "$TA" -F "file=@$TMP/img.png" -F kind=receipt -F "partId=$Q1"); expect "receipt 1" 201 "$s"; R1=$(body .id)
check "receipt linked" ".kind==\"receipt\" and .partId==\"$Q1\" and .noteId==\"$N3\""
s=$(up "$TA" -F "file=@$TMP/img.png" -F kind=receipt -F "partId=$Q1"); expect "receipt 2 (many allowed)" 201 "$s"
s=$(up "$TA" -F "file=@$TMP/img.png" -F kind=part -F "partId=$Q1"); expect "part photo" 201 "$s"
s=$(req GET "/photos/$R1" "$TA"); expect "receipt 1 still there" 200 "$s"
s=$(up "$TB" -F "file=@$TMP/img.png" -F kind=receipt -F "partId=$Q1"); expect "B receipt on A's part → 404" 404 "$s"
s=$(req PATCH "/parts/$Q1" "$TA" '{}'); check "PATCH returns part photos" '(.photos|length)==3 and ([.photos[].kind]|sort)==["part","receipt","receipt"]'

echo "== v1.2 note aggregates"
s=$(req GET "/notes/$N3" "$TA"); expect "get v1.2 note" 200 "$s"
# Q1 4.0M+200k installed | Q2 300k planned | Q3 100k bought | Q4 1.2M+150k installed | Q5 2.0M+500k bought | Q6 3M planned | Q7 1M planned
check "totals include labor" '.partCount==7 and .total==12450000 and .spent==8150000 and .installedTotal==5550000 and .boughtTotal==2600000 and .plannedTotal==4300000 and .laborTotal==850000'
check "legal summary" '.legal.highCount==3 and .legal.lowCount==3 and .legal.maxFine==6000000'
check "stock summary" '.stockSummary=={"kept":1,"sold":1,"discarded":0}'
check "part photos in detail" "(.parts[] | select(.id==\"$Q1\") | (.photos|length)==3) and all(.parts[]; (.photos|type)==\"array\")"
check "Note.photos excludes receipts" '(.photos|length)==1 and .photos[0].kind=="part"'
s=$(req GET "/bikes/$BIKE2/notes" "$TA"); check "summary has v1.2 aggregates" "(.[] | select(.id==\"$N3\") | .laborTotal==850000 and .legal.maxFine==6000000 and .stockSummary.sold==1)"
s=$(req GET /me/stats "$TA"); check "stats spent includes labor" '.spent==8150000'
s=$(req POST "/notes/$N3/duplicate" "$TA"); expect "duplicate v1.2 note" 201 "$s"; N4=$(body .id)
check "copy keeps labor/legal, resets stock" '.total==12450000 and .spent==0 and .laborTotal==850000 and .legal.highCount==3 and .stockSummary=={"kept":0,"sold":0,"discarded":0} and all(.parts[]; .warrantyUntil==null and .stockPart==null and (.photos|length)==0)'
s=$(req DELETE "/notes/$N4" "$TA"); expect "delete copy" 204 "$s"
s=$(req DELETE "/photos/$R1" "$TA"); expect "delete receipt" 204 "$s"
s=$(req DELETE "/notes/$N3" "$TA"); expect "delete v1.2 note (cascade)" 204 "$s"
s=$(req GET /me/stats "$TA"); check "stats back to zero" '.spent==0'

echo
echo "PASS=$PASS FAIL=$FAIL"
[ "$FAIL" -eq 0 ]
