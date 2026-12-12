# 墨頁 Moye — 三頁漫畫前端

原生 HTML、CSS、ES Modules，無執行期 npm 依賴。`dist/` 可直接部署至靜態主機，沒有 SPA rewrite 需求。

## 啟動與檢查

```sh
npm run dev
# http://127.0.0.1:4173
npm run check
npm test
```

不需要 npm install；請透過 HTTP 開啟，勿直接雙擊 HTML。

## 頁面

| 頁面 | 網址 | 內容 |
| --- | --- | --- |
| 主頁 | `/` 或 `/index.html` | 響應式 grid，每張卡片只有封面及漫畫名稱，點擊進入資料頁；`?q=` 搜尋、`?tag=` 標籤、`?favorites=1` 收藏 |
| 漫畫資料 | `/comic.html?comic=:id` | 封面（點了開始／繼續閱讀）、作品名稱、`#id`（點了複製）、作者、簡介、章節、頁數、tags、收藏、開始／繼續閱讀 |
| 閱讀 | `/reader.html?comic=:id#page=1` | 漫畫圖片與單邊 dock，沒有頁首、標題、資料區或頁尾 |
| 登入／註冊 | `/login.html?next=:path`（`#register` 開啟註冊） | 帳號密碼登入或建立帳號，成功後回到 `next` 指定的頁面 |
| 伺服器日誌 | `/logs.html` | 即時日誌（SSE），等級篩選、搜尋、自動捲動、複製／下載；只能在伺服器那台電腦用 `127.0.0.1`／`localhost` 開啟 |

**全站需要登入。** 每一頁載入時先呼叫 `GET /api/me`；回 401 就導向 `login.html?next=<目前網址>`。之後任何請求回 401（例如 session 過期）也會導向登入頁，但登入表單的「帳號或密碼錯誤」（`INVALID_CREDENTIALS`）除外。`next` 只接受同網站、非登入頁的路徑。頁首顯示目前帳號與登出按鈕；閱讀頁沒有頁首，從「閱讀設定 → 帳號」登出。

**伺服器日誌頁不需要登入**（後端只檢查是不是本機連線）。用 `/api/logs/stream` 接收：每次（重新）連上都會重送快照，所以 `onopen` 時先清空；連線中斷時瀏覽器自己重連，被拒絕（`403`）時改打一次 `GET /api/logs` 讀錯誤代碼，顯示「只能在伺服器電腦上查看」。畫面最多 1000 筆；`id` 跳號時顯示「有 N 筆來不及顯示」。`message` 一律英文、不翻譯，只用 `textContent` 顯示。閱讀設定面板只在本機網址顯示「查看伺服器日誌」入口。

首頁 `?q=關鍵字` 顯示搜尋結果，`?tag=奇幻` 顯示標籤搜尋結果，`?favorites=1` 顯示收藏清單，都使用主頁 grid；同時出現時的優先順序是 `q` → `tag` → `favorites` → 全部。搜尋和標籤結果的標題列有排序選單（預設、最新、熱門、今日／本週／本月熱門），對應網址的 `sort`（`date`、`popular`、`popular-today`、`popular-week`、`popular-month`）；選「預設」時不帶 `sort`，換排序會回到第 1 頁，網址上不合法的 `sort` 當作預設。全部漫畫和收藏不支援排序。

**搜尋：** 主頁和資料頁的頁首有搜尋框（原生 `GET` 表單，送到 `./?q=`，會清掉 `tag`、`favorites`、`page`、`per_page`，只保留目前的 `sort`），手機寬度下移到頁首第二行。關鍵字原文送給後端，由後端解析 `artist:name`、`"片語"`、`-word`、`pages:>10` 等語法。打字時會依游標所在的那一段跳出**語法提示**（`search-hints.js`，有測試）：數字提示 `pages:>20`、`pages:<20`、`favorites:>=20`；`>=100` 這類比較提示 `pages:`／`favorites:`；`7d`、`2w`、`1m` 提示 `uploaded:<7d`／`uploaded:>7d`；整個輸入框只有一個 id（純數字，可加 `#`）時，第一個提示是 `#123456`「開啟這部漫畫的資料頁」，選了直接前往 `comic.html?comic=123456`，不經過搜尋。一般文字依序提示符合的語言（英文名開頭至少 2 個字母，如 `eng` → `language:english`；或中文名開頭，如「中」→ `language:chinese`）、精確片語 `"aoi"`、`artist:aoi`；開頭的 `-` 會保留成否定。已經是 `key:` 的語法、還在打的雙引號片語、打到一半的比較符號不提示。↑↓ 選擇，Enter／Tab 或點一下套用（只取代那一段），Esc 關閉；沒選提示時按 Enter 照原文送出。時間單位、比較符號與語言名稱集中在 `search-hints.js` 的 `TIME_UNITS`、`COMPARATORS`、`LANGUAGE_NAMES`。閱讀頁 dock 的「回到封面與資料」返回第二頁，「回到主頁」返回第一頁。「查看標籤」使用對話框，平常閱讀畫面維持乾淨。

閱讀頁正文頁碼由 **1** 起算，封面是獨立資料頁，不再放在閱讀頁的第 0 頁。跳頁支援頁碼按鈕和數字輸入。第一／最後一頁會停用對應翻頁按鈕。閱讀位置完全由前端管理，只存在本機 `moye:progress:<id>`，不送往後端。圖片逐頁請求：進入閱讀頁只請求目前那一頁，顯示後預先載入下一頁。

## 共用功能

- 左右手切換；只有閱讀頁顯示 dock。
- 紫藤、海藍、青竹、玫瑰、琥珀五種主題色，均可搭配明亮／深色。
- 深色模式：閱讀設定可選「跟隨系統」（預設，依 `prefers-color-scheme` 即時切換）、明亮、深色；主頁與資料頁頁首有月亮／太陽按鈕可一鍵切換。
- 保護模式：模糊所有封面與漫畫圖片（CSS `filter: blur`，不改動圖片請求）。可在閱讀設定開關，主頁／資料頁頁首與閱讀頁 dock 的眼睛按鈕一鍵切換，閱讀頁快捷鍵 B；狀態存於 `moye:settings`。
- 每頁漫畫數：閱讀設定以滑桿調整，5–100 部、每格 5 部；按「儲存設定」後，若在主頁會回到第 1 頁重新載入。
- 閱讀設定面板的變更先暫存，按「儲存設定」才一次套用；取消或關閉則捨棄。頁首深色切換與 dock 換手按鈕仍即時生效。
- 主題、左右手、圖片顯示方式、每頁漫畫數、中文國旗與介面語言存於 `moye:settings`，三頁共用。
- 圖片一律完整顯示、不裁切，也不放大超過原始尺寸：閱讀頁可選完整單頁（受畫面高度限制）或以閱讀區寬度為上限；封面與縮圖以 `object-fit: scale-down` 置中。手機自動預留 dock 空間。
- 收藏由 API 成功後更新，收藏初始狀態未讀取成功前不允許修改。
- 閱讀頁鍵盤：方向鍵／Space 換頁、Home 回封面資料、End 末頁、G 跳頁、F 收藏、H 換手、B 保護模式、Esc 關閉對話框。
- **上一頁不整頁重載（bfcache）**：手機按上一頁時，瀏覽器直接解凍凍結的頁面（`pageshow` 的 `persisted` 為 true），清單瞬間返回、捲動位置也還在。解凍時 `app.js` 的 `restorePage()` 只更新可能變舊的東西：
  - 重讀 `moye:settings` 原地套用（主題、重點色、寬度、左右手、保護模式、中文國旗）；介面語言變了才整頁重載。
  - 重新問一次 `/api/me`：已登出會導去登入頁，換了帳號就重載，網路錯誤維持現有畫面。
  - 執行各頁用 `onRestore()` 登記的 hook：資料頁更新「開始／繼續閱讀」與「從頭開始」、重抓收藏狀態；閱讀頁重抓收藏狀態；收藏清單直接重載；全部／標籤清單只在每頁筆數改了、網址又沒有 `per_page` 覆寫時重載。
  - 離開頁面（`pagehide`）前先收起設定面板（丟掉未儲存的變更）、搜尋語法提示和 toast。
  - 不使用 `Cache-Control: no-store` 或 `unload`，那會讓頁面不能進 bfcache。
- 原生 dialog 焦點管理、鍵盤 focus、減少動態偏好、圖片載入重試、空清單與 API 錯誤畫面。

## 示範資料

提供六部虛構作品、六張原創向量封面，用來示範多作品清單與路由。六部作品目前共用八張示範漫畫分鏡，並非六部完整漫畫。各作品的收藏和進度獨立儲存。

`scripts/generate-art.mjs` 重建原始漫畫素材；`scripts/generate-covers.mjs` 重建新增五張封面。Google Fonts 提供字型，離線時回退本機字型。

## 接上後端

修改 `dist/config.js`：

```js
window.MOYE_CONFIG = {
  mock: false,
  apiBase: '/api',
  perPage: 25   // 選填：/api/comics 每頁筆數（1–100），預設 25
};
```

漫畫資料／閱讀頁從 URL 的 `comic` 參數決定要讀哪部漫畫，未提供時顯示「找不到這部漫畫」。首頁始終讀取漫畫清單。

| 方法 | 端點 | 回應／用途 |
| --- | --- | --- |
| GET | `/api/comics?page=:page&per_page=:n` | `{ "items": [comicSummary], "has_more"?: bool }`，首頁清單（分頁） |
| GET | `/api/comics?tag=:tagId&page=:page&per_page=:n[&sort=:sort]` | 同上，依標籤 id 篩選（分頁）；`sort` 選填 |
| GET | `/api/search?query=:text&page=:page[&sort=:sort]` | `{ "items": [comicSummary] }`，關鍵字搜尋；不送 `per_page`（每頁筆數由上游決定），`sort` 選填 |
| GET | `/api/me/favorites` | 同上，使用者收藏清單 |
| POST | `/api/auth/register` | body `{ "username", "password" }`，成功 201（無 body）；帳號重複 409 `USERNAME_TAKEN` |
| POST | `/api/auth/login` | 同上 body，成功 204 並設定 HttpOnly 的 `session` cookie；帳密錯誤 401 `INVALID_CREDENTIALS` |
| POST | `/api/auth/logout` | 204，清除 session |
| GET | `/api/me` | `{ "id": number, "username": string }`；未登入 401 `UNAUTHORIZED` |
| GET | `/api/comics/:id` | 漫畫資料（含 `cover`、`page_count`，不含頁面） |
| GET | `/api/comics/:id/pages/:page` | `{ "src", "alt" }`，閱讀頁單頁，頁碼由 1 起算 |
| GET | `/api/comics/:id/favorite` | `{ "favorite": true }` |
| PUT | `/api/comics/:id/favorite` | 收藏，JSON 或 204 |
| DELETE | `/api/comics/:id/favorite` | 取消收藏，JSON 或 204 |
| GET | `/api/logs` | `{ "items": [Log] }`，日誌快照；非本機連線 403 `FORBIDDEN` |
| GET | `/api/logs/stream` | SSE，每個事件的 `data` 是一筆 `Log` `{ id, time, level, message }` |

收藏相關 API 不帶使用者參數：後端依登入的 session cookie 決定是誰的收藏。示範模式下收藏依登入的帳號名稱分開存在本機。

錯誤回應格式、狀態碼與錯誤代碼見 [docs/api-errors.md](docs/api-errors.md)；後端任何失敗都必須照該規範回傳非 2xx 與 JSON 錯誤內容。

`comicSummary` 至少包含 `id`、`title`、`cover.src`。

`tags` 可以是字串，或後端的 Tag 物件 `{ "id", "t_type", "name", "url", "count" }`；前端統一成 `{ id, type, name, label }`，點標籤時以 **id** 查詢：主頁網址 `?tag=<id>&tag_name=<label>`（`tag_name` 只用於標題）。`t_type` 不是 `tag` 的標籤顯示成 `type:name`（例如 `artist:aoi`），`type:` 前綴依類型上色並加粗，邊框為同色淡色，並排在一般標籤前面，順序為 artist → group → parody → character → language → category → 其他新類型 → 一般標籤（同類保留後端順序）。顏色（明亮／深色）：artist `#be185d`／`#f9a8d4`、group `#6d28d9`／`#c4b5fd`、parody `#0369a1`／`#7dd3fc`、character `#047857`／`#6ee7b7`、language `#b45309`／`#fcd34d`、category `#475569`／`#cbd5e1`、其他新類型用文字色，定義在 `pages.css`，請求 `/api/comics?tag=<id>&page=…&per_page=…`。字串標籤（示範資料）以名稱兼作 id。`id` 可為字串或非負整數（前端轉成字串），`chapter_title` 會當作 `chapterTitle`。

`language`（漫畫清單與漫畫資料皆可附）會在主頁卡片標題旁顯示國旗，資料頁顯示國旗與語言名稱。支援 `japanese` 🇯🇵、`english` 🇬🇧、`chinese` 🇨🇳（閱讀設定「中文國旗」可自由選擇：中華人民共和國 🇨🇳、中華民國 🇹🇼、大清黃龍旗、北洋五色旗；後兩者沒有 emoji：黃龍旗使用 `dist/assets/dragon_flag.png`，五色旗以內嵌 SVG 繪製；保護模式不會模糊國旗。存於 `moye:settings.chineseFlag`，值為 `cn`／`tw`／`qing`／`beiyang`）、`ukrainian` 🇺🇦、`hebrew` 🇮🇱、`arabic` 🇸🇦（不分大小寫），其他值不顯示。對照表在 `dist/language.js`；國旗字型使用 Google Fonts 的 Noto Color Emoji（Windows 內建字型不畫國旗，離線時會退回兩個字母）。

`/api/comics`（含 `tag` 篩選）一律附上 `page`、`per_page`，後端據此決定向來源取得哪一頁、每頁幾筆：

- `page`：由 1 起算的整數，來自主頁網址 `?page=`，不合法時用 1。
- `per_page`：1–100 的整數。優先順序：網址 `?per_page=` → 閱讀設定的「每頁漫畫數」→ `config.js` 的 `perPage` → 25。設定只存 5 的倍數；API 本身仍接受 1–100 的任意整數。
- 前端送出前會檢查兩者，不合法時直接以 `INVALID_PARAMETER` 拒絕，不發出請求。
- 回應可附 `has_more`（boolean）表示還有下一頁；沒有時前端以「這頁筆數等於 `per_page`」推斷。主頁底部顯示上一頁／下一頁，翻頁時保留 `tag`、`per_page`。
- 收藏清單 `/api/me/favorites` 不分頁。
- `/api/search` 只送 `page`，不送 `per_page`。送出前會檢查：`query` 去掉前後空白後不能是空的、`page` 合法、`sort`（有帶時）必須是上面五個值之一，否則以 `INVALID_PARAMETER` 拒絕、不發請求。回應沒有 `has_more` 時，以「這頁有結果」推斷可能還有下一頁，下一頁是空的就顯示「這一頁沒有漫畫」。

漫畫資料範例（`GET /api/comics/:id`）：

```json
{
  "id": "before-the-rain-stops",
  "title": "雨停之前",
  "chapter": "第 01 話",
  "chapterTitle": "那班沒有終點的電車",
  "author": "青井工作室",
  "description": "故事簡介……",
  "tags": [{ "id": 1, "t_type": "tag", "name": "奇幻", "url": "/tag/fantasy/", "count": 120 }],
  "language": "chinese",
  "cover": { "src": "https://cdn.example.com/cover.webp", "alt": "封面描述" },
  "page_count": 24
}
```

單頁回應範例（`/pages/1`）：

```json
{ "src": "https://cdn.example.com/001.webp", "alt": "第一頁描述" }
```

API 呼叫集中於 `dist/api.js`。ID 與 tags 皆 URL encode；使用 cookie（`credentials: include`），10 秒逾時。跨網域後端須配置 CORS、SameSite cookie 與來源／CSRF 驗證；前端未提供登入系統，401 會提示登入；所有失敗統一轉成 `ApiError`（見 [docs/api-errors.md](docs/api-errors.md)）。前端設定不可包含私密金鑰。圖片 URL 可用相對網站路徑或絕對 HTTP(S)，建議 CDN 使用 HTTPS。

## 多語系（i18n）

介面支援繁體中文、简体中文、English。

- **語言怎麼決定**：閱讀設定「介面語言」→ 瀏覽器語言（`navigator.languages`）→ 都不符合時用英文。`zh-CN`、`zh-SG`、`zh-Hans` 判為簡體，其他中文（含只寫 `zh`）判為繁體。登入頁右上角也能切換。換語言後頁面會重新載入。
- **字典**：`dist/locales/zh-Hant.js`、`zh-Hans.js`、`en.js`，以 `t('分類.鍵', { 參數 })` 取用，例如 `t('reader.pageMissing', { page: 9, last: 5 })`。英文需要單複數時，字典的值可以寫成函式。缺字時退回繁中，再缺就顯示 key 本身。測試會檢查三份字典的 key 完全一致。
- **HTML 靜態文字**：用 `data-i18n="key"`（文字）與 `data-i18n-label="key"`（`aria-label`），由 `translateDom()` 填入。
- **後端錯誤**：前端依 `error.code` 查字典 `errors.*` 顯示目前語言的訊息；字典沒有的新代碼才顯示後端的 `message`。新增後端錯誤代碼時，記得三份字典的 `errors` 都要補上。
- **字型與閃爍**：`boot.js` 在第一次繪製前就設好 `<html lang>`，簡體使用 Noto Sans／Serif SC，繁體使用 TC。

## 原始碼

- `index.html`、`comic.html`、`reader.html`：三個獨立頁面。
- `app.js`：共用初始化、登入檢查與按頁載入模組。
- `login.html`、`login.js`、`auth.js`：登入／註冊頁，以及帳號驗證規則與 `next` 導向檢查（與後端 `auth.rs` 一致：帳號 1–32 字、註冊密碼至少 8 位元組）。
- `catalog.js`、`detail.js`、`reader.js`：各頁功能。
- `search-hints.js`：頁首搜尋框的語法提示，不碰 DOM 的純邏輯（有測試）；彈窗 UI 在 `ui.js`。
- `logs.html`、`logs.js`、`logs-model.js`：伺服器日誌頁；`logs-model.js` 是不碰 DOM 的篩選、格式化與跳號判斷（有測試）。
- `ui.js`：導覽、設定、對話框、主題、URL 工具。
- `favorite.js`：資料頁與閱讀頁共用收藏邏輯。
- `api.js`、`model.js`：資料存取、驗證、儲存與頁數邊界。
- `language.js`：語言與國旗對照。
- `errors.js`：`ApiError` 與錯誤回應解析，規則見 `docs/api-errors.md`。
- `i18n.js`、`locales/`：多語系的 `t()`、語言判斷與三種語言的字典。
- `style.css`、`themes.css`、`pages.css`：共用樣式、主題配色、三頁排版。

設計延續紙白背景、墨色文字與可切換重點色。首頁突出封面；資料頁採封面與文字雙欄；閱讀頁僅留下漫畫和單側操作 dock。
