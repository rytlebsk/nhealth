[English](README.md) | 繁體中文 | [简体中文](README.zh-CN.md)

# nHealth 漫畫伺服器

架在自己家裡電腦上的漫畫閱讀伺服器。它幫你連到漫畫來源 API，讓家裡的手機、平板、電腦都能用同一個網頁介面看漫畫。

## 核心功能

狀態標示：✅ 已實作　⬜ 尚未實作

### 單手操作介面

| 狀態 | 功能 |
|---|---|
| ✅ | 閱讀頁只留下漫畫和一條操作列，按鈕全部集中在一側 |
| ✅ | 一鍵切換左右手 |
| ✅ | 鍵盤快捷鍵：方向鍵／Space 換頁、Home 回漫畫資料、End 最後一頁、G 頁面總覽、F 收藏、H 換手、B 保護模式 |
| ✅ | 深色模式、五種主題色、會模糊圖片的保護模式 |

### 本地快取與加速載入

| 狀態 | 功能 | 說明 |
|---|---|---|
| ✅ | 頁面清單快取 | 打開漫畫時，把每一頁的圖片網址記在記憶體裡（最多 `max_cached_comics` 本），翻頁時不用再問漫畫來源 |
| ✅ | 自動選最快的圖片伺服器 | 同時連線所有圖片伺服器，選最快回應的那台，每 `cdn_cache_minutes` 分鐘重測一次 |
| ✅ | 收藏清單快照 | 收藏的漫畫資料存在資料庫裡，打開收藏頁時直接回傳，過期的資料在背景更新 |
| ✅ | 預先載入下一頁 | 目前這頁顯示後，瀏覽器會先下載下一頁的圖片 |
| ⬜ | 圖片存到本機 | 由 nhealth 下載圖片並存到硬碟，家裡其他裝置再看同一本就不用重新下載。目前圖片是各裝置的瀏覽器直接從圖片伺服器下載 |
| ⬜ | 快取在重新啟動後保留 | 目前頁面清單快取只放在記憶體裡，關掉伺服器就會清空 |

## 其他特色

- **一個 exe 就能跑**：前端網頁、資料庫都包在裡面，不用安裝其他東西。
- **區網共用**：同一個 Wi-Fi 底下的裝置都能連。
- **各自的帳號**：每個人有自己的收藏，閱讀進度存在各自的瀏覽器裡。

## 使用方式

1. 雙擊 `nhealth.exe`。
2. 第一次啟動時，在視窗裡輸入漫畫來源的 API key (如尚未擁有key，請至nhentai官網申請"nhk...")。
3. 視窗會列出網址：

   ```
   nhealth is running
     Local: http://127.0.0.1:8089
     LAN:   http://192.168.0.83:8089 (乙太網路)
   Close this window to stop the server
   ```

   - 這台電腦用 `Local` 網址。
   - 手機或其他電腦用 `LAN`（區網）網址。有多張網卡時會全部列出，選和手機同一個網段的那個（通常是 `192.168.x.x`）。

4. 打開網頁後先註冊帳號，就可以開始看了。
5. 關閉視窗就會停止伺服器。

第一次啟動時，Windows 防火牆可能會詢問要不要允許連線。請勾選**私人網路**，區網裡的裝置才連得到。

## 設定

所有資料都放在 `%APPDATA%\nhealth\`：

| 檔案                                    | 內容                 |
| --------------------------------------- | -------------------- |
| `config.json`                           | API key 和啟動設定   |
| `nhealth.db`（另外還有 `-wal`、`-shm`） | 帳號、登入狀態、收藏 |

要備份的話，先關掉伺服器，再把整個資料夾複製起來。

### config.json

每次啟動時，沒寫到的欄位會用預設值補上並寫回檔案，所以打開檔案就看得到所有能改的設定。改完要**重新啟動**才會生效。

```json
{
  "api_key": "…",
  "port": 8089,
  "lan": true,
  "session_days": 30,
  "favorite_snapshot_days": 7,
  "favorite_refresh_concurrency": 5,
  "cdn_cache_minutes": 15,
  "max_cached_comics": 100,
  "upstream_timeout_secs": 10,
  "cdn_connect_timeout_secs": 3,
  "default_retry_after_secs": 30
}
```

| 欄位                           | 預設   | 說明                                                         |
| ------------------------------ | ------ | ------------------------------------------------------------ |
| `api_key`                      | —      | 漫畫來源的 API key。改成 `""` 或刪掉這行，下次啟動會重新詢問 |
| `port`                         | 8089   | 連接埠。環境變數 `PORT` 優先                                 |
| `lan`                          | `true` | `true`：區網裝置也能連。`false`：只有這台電腦能連            |
| `session_days`                 | 30     | 登入後幾天內不用重新登入                                     |
| `favorite_snapshot_days`       | 7      | 收藏清單裡的漫畫資料超過幾天，就在背景重新抓                 |
| `favorite_refresh_concurrency` | 5      | 背景重新抓收藏時，最多同時發幾個請求                         |
| `cdn_cache_minutes`            | 15     | 幾分鐘重新測一次最快的圖片伺服器                             |
| `max_cached_comics`            | 100    | 記憶體裡最多快取幾本漫畫的頁面清單                           |
| `upstream_timeout_secs`        | 10     | 向漫畫來源發請求，幾秒沒回應就算逾時                         |
| `cdn_connect_timeout_secs`     | 3      | 測圖片伺服器速度時，幾秒連不上就放棄那一台                   |
| `default_retry_after_secs`     | 30     | 叫前端稍後重試時，預設等幾秒                                 |

- `config.json` 格式錯誤，或必須大於 0 的欄位填了 0 時，伺服器會顯示錯誤然後停下來。它不會用預設值蓋掉你的檔案。
- 用 `PORT` 環境變數暫時換連接埠的例子：
  ```powershell
  $env:PORT=8090; .\nhealth.exe
  ```

## 安全性

這個伺服器是為了家用區網設計的，有兩點取捨要先知道：

- **開放註冊**：任何連得到伺服器的人（包含來家裡的客人）都能自己建帳號。所有帳號權限相同，沒有管理員。
- **使用 HTTP**：密碼在區網裡是用明文傳送的。

所以**不要把連接埠開到網際網路上**。只想自己在這台電腦上用的話，把 `lan` 設成 `false`。

其他保護措施：

- 密碼用 argon2 雜湊後才儲存。
- 登入狀態放在 `HttpOnly`、`SameSite=Lax` 的 cookie 裡。登出後伺服器端的 session 立刻失效。
- API key 只存在這台電腦的 `config.json`，不會傳給前端。

## 從原始碼編譯

需要 [Rust](https://rustup.rs/)（stable）。Windows 上要用 MSVC 工具鏈。

1. 在 `backend/.env` 填入漫畫來源的網址。它們會在編譯時寫進 exe：
   ```
   RESOURCE_URL=https://…/
   POSTFIX=api/…/
   ```
   這個檔案不會被推上 git。也可以改用同名的環境變數。
2. 編譯：
   ```powershell
   cd backend
   cargo build --release
   ```
3. 產出的檔案在 `backend/target/release/nhealth.exe`。前端和資料庫 migration 都已經包在裡面，C runtime 也是靜態連結，所以只要複製這一個檔案給別人就能用。

## 開發

```powershell
cd backend
cargo run
```

- `cargo run` 的資料放在 `backend/dev-data/`，和正式使用的 `%APPDATA%\nhealth\` 分開。設定在 `backend/.cargo/config.toml` 的 `[env]`。
- debug 編譯時，前端檔案直接從 `frontend/dist` 讀取。改前端只要重新整理瀏覽器；改後端才需要重新 `cargo run`。
- 前端測試：
  ```powershell
  cd frontend
  npm test
  ```
  不需要 `npm install`，用的是 Node 內建的 test runner。
- 資料庫結構要變更時，在 `backend/migrations/` **新增** migration 檔。不要修改已經發佈過的檔案，否則現有使用者啟動時會出現 `Database upgrade failed`（資料庫升級失敗）。

## 專案結構

```
backend/                 Rust（axum + sqlx + SQLite）
  src/main.rs            啟動流程、路由、綁定連接埠
  src/config.rs          資料夾位置、config.json、詢問 API key
  src/web.rs             把 frontend/dist 嵌進 exe 並提供靜態檔案
  src/api_client.rs      呼叫漫畫來源 API、挑最快的圖片伺服器
  src/event.rs           漫畫清單、漫畫資料、單頁圖片 API
  src/auth.rs            註冊、登入、登出、session
  src/favorite.rs        收藏與收藏清單快照
  src/state.rs           共用狀態、頁面快取、CDN 快取
  src/error_handler.rs   統一的 JSON 錯誤回應
  migrations/            資料庫結構
  build.rs               編譯時讀取 .env 的上游網址
frontend/                原生 HTML / CSS / ES Modules，沒有建置步驟
  dist/                  網頁本體（會被嵌進 exe）
  tests/                 node --test 測試
  docs/api-errors.md     錯誤回應格式規範
```

## 尚未實作

- 圖片存到本機、快取在重新啟動後保留（見[本地快取與加速載入](#本地快取與加速載入)）
- 只允許本機存取的伺服器日誌頁
- 啟動時自動開啟瀏覽器
- 連接埠被占用時自動換一個（目前會顯示錯誤然後停下來）

## 貢獻

**本專案目前尚處於開發早期版本，直至正式版前不接受外部 pull request。**
