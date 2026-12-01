# 後端 Code Review

> 範圍：`backend/src` 全部檔案（2026-11-08 的版本）
> 目的：除了指出問題，也解釋**為什麼**，讓你下次寫 Rust 時能自己避開。
> 搭配閱讀：前端的錯誤規範 [`frontend/docs/api-errors.md`](../../frontend/docs/api-errors.md)

## 怎麼讀這份文件

| 標記 | 意思 |
| --- | --- |
| 🔴 必修 | 會造成安全問題、伺服器崩潰或錯誤結果，先處理 |
| 🟠 建議 | 能動，但效能差、難維護，或不符合前後端規範 |
| 🟢 風格 | Rust 慣例與可讀性，有空再改 |
| 💡 觀念 | 這個問題背後的 Rust 知識點 |

每一節的格式是：**現況 → 為什麼是問題 → 怎麼改**。程式碼範例是針對你的專案寫的，但不是「整段複製就能編譯」，請理解後再改。

---

## 0. 先講做得好的地方

不是客套，這些是新手常做錯、而你做對的事：

- **`ApiError` 實作了 `IntoResponse`**（`error_handler.rs`）。這是 axum 處理錯誤最正確的方式：handler 回傳 `Result<T, ApiError>`，錯誤自動變成 JSON。再加上 `From<anyhow::Error>`、`From<reqwest::Error>`，你已經把 `?` 運算子需要的基礎都鋪好了，只是還沒充分使用（見第 3 節）。
- **鎖的範圍控制得很好**（`event.rs:193-200`）。你把 `state.pages.lock()` 包在一個 `{ }` 區塊裡，取完資料就釋放，**沒有拿著鎖跨過 `.await`**。這點非常重要，第 8 節會解釋原因。
- **`fastest_server_tcp` 的寫法很漂亮**（`api_client.rs:162`）：用 `JoinSet` 同時測所有伺服器、先解析 DNS 再計時、每個連線都有 `timeout`。而且 `return` 時 `JoinSet` 被 drop，剩下的任務會自動取消，不會留下殭屍任務。
- **`let ... else`** 用得很自然，`reqwest::Client` 也有設 `timeout`。
- 快取存的是**相對路徑**，取出時才接上 CDN 網址，CDN 換了也不用清快取。這是正確的設計。

---

## 1. 優先處理清單

| # | 等級 | 位置 | 問題 |
| --- | --- | --- | --- |
| 1 | 🔴 | `.gitignore` | `.env`（含 `API_KEY`）沒有被忽略，第一次 commit 就會外洩 |
| 2 | 🔴 | `comic.rs` 全檔、`event.rs:178`、`api_client.rs:40` | 大量 `unwrap()`，上游資料一有變化伺服器就 panic |
| 3 | 🔴 | `event.rs:67` | `cargo clippy` 報錯：`page <= 0` 對 `u32` 恆為假 |
| 4 | 🔴 | `event.rs:219,223` | `Query<String>` 無法解析 query string，收藏 API 每次都回 400 純文字 |
| 5 | 🔴 | `api_client.rs` 全部請求 | 沒檢查上游 HTTP 狀態碼；不存在的漫畫會變成 500 而不是 404 |
| 6 | 🔴 | `api_client.rs:105` | `tag` 直接拼進網址，含空白、`&` 的標籤會壞掉 |
| 7 | 🟠 | `event.rs` 每個 handler | 每個請求都重建 client、重測 CDN，非常慢 |
| 8 | 🟠 | `event.rs` 多處 | `format!("...{}", e)` 把內部錯誤直接回給使用者 |
| 9 | 🟠 | `event.rs:168-217` | `get_page` 用遞迴取資料，有無限遞迴的風險；`page_count` 寫死 0 |
| 10 | 🟠 | `api_client.rs:121` | 標籤搜尋沒結果時回 500，規範要求 `200 {"items": []}` |
| 11 | 🟠 | `main.rs` | 沒有 fallback、CORS 來源寫死、`.env` 不存在就無法啟動 |
| 12 | 🟢 | 多處 | 命名、`String` vs `&str`、`as u32`、多餘的 `use std::format` 等 |

---

## 2. 🔴 `.env` 會被 commit

**現況**：`backend/.gitignore` 只有一行 `/target`。`git status` 顯示 `.env` 是 untracked，下一次 `git add .` 就會把 `API_KEY` 放進版本紀錄。

**為什麼是問題**：git 的歷史幾乎刪不掉。就算之後刪檔，舊 commit 裡仍然有金鑰；推上 GitHub 後，掃描機器人幾分鐘內就會抓到。

**怎麼改**：

```gitignore
/target
.env
```

另外建議新增一個 `.env.example`，只放欄位名稱，讓別人知道需要哪些設定：

```dotenv
RESOURCE_URL=
API_KEY=
PORT=8089
```

> 如果你已經 commit 過含金鑰的版本（目前看起來還沒有任何 commit），唯一安全的做法是**更換金鑰**。

---

## 3. 🔴 `unwrap()` 與 panic

### 3.1 現況

`comic.rs` 用 `serde_json::Value` 手動取欄位，每一步都 `unwrap()`：

```rust
// comic.rs:49-55
Ok(v["result"]
    .as_array()
    .unwrap()                                   // result 不是陣列 → panic
    .iter()
    .map(|raw| ComicView {
        id: raw["id"].as_u64().unwrap() as u32, // id 不是數字 → panic
        title: raw["english_title"].as_str().unwrap().to_string(), // 標題是 null → panic
```

其他地方：

- `event.rs:178`：CDN 測速失敗時 `.unwrap()`。
- `api_client.rs:40`：`API_KEY` 有不合法字元時 `.unwrap()`。
- `event.rs:147,194`：`lock().unwrap()`（這個可以接受，見 3.5）。

### 3.2 為什麼是問題

在 axum 裡，handler panic 時，那條連線會直接被中斷，**客戶端收不到任何回應**。前端只會看到 `NETWORK_ERROR`「連線失敗」，你在伺服器日誌也只會看到一行 panic 訊息。

而且上游資料**一定會**有意外：某部漫畫沒有英文標題（`null`）、某個欄位改名、上游回了一個 HTML 錯誤頁……任何一個意外都會讓請求崩潰。

> 💡 **觀念：`unwrap()` 是在說「我保證這裡不會失敗」。**
> 只有在你能證明它不會失敗時才用，例如剛檢查過 `is_some()`，或是程式啟動時的設定。
> 外部資料（網路、使用者輸入、檔案）**永遠不能保證**，要用 `?` 把錯誤往上傳。

### 3.3 最好的改法：讓 serde 幫你驗證

與其手動 `v["result"].as_array().unwrap()`，不如**定義上游資料的形狀**，讓 serde 一次反序列化。格式不對時 serde 會回傳 `Err`，而不是 panic：

```rust
// comic.rs —— 上游（來源 API）的資料格式，只宣告你用得到的欄位
use serde::Deserialize;

#[derive(Deserialize)]
struct RawList {
    result: Vec<RawSummary>,
}

#[derive(Deserialize)]
struct RawSummary {
    id: u32,                     // 超過 u32 範圍時 serde 會回錯誤，不會像 `as u32` 默默截斷
    english_title: Option<String>, // 可能是 null 的欄位就用 Option
    thumbnail: String,
    num_pages: u32,
}

impl RawSummary {
    fn into_view(self, cdn: &str) -> ComicView {
        let title = self.english_title.unwrap_or_default(); // 這裡用 unwrap_or_default 是安全的
        ComicView {
            id: self.id,
            cover: Page {
                src: format!("{cdn}/{}", self.thumbnail),
                alt: title.clone(),
            },
            title,
            page_count: self.num_pages,
            ..Default::default() // ComicView、Page 加上 #[derive(Default)] 後，其餘欄位用預設值
        }
    }
}
```

`api_client.rs` 就可以直接用 reqwest 的 `.json()`，不用先 `.text()` 再自己解析：

```rust
pub async fn get_comics(&self, page: u32, per_page: u32, cdn: &str) -> anyhow::Result<Vec<ComicView>> {
    let raw: RawList = self
        .client
        .get(format!("{}/galleries", self.base_url))
        .query(&[("page", page), ("per_page", per_page)])
        .send()
        .await?
        .error_for_status()? // 第 5 節會解釋
        .json()
        .await?;
    Ok(raw.result.into_iter().map(|r| r.into_view(cdn)).collect())
}
```

這樣做的好處：

1. 程式碼更短，`comic.rs` 裡的 `Value` 和所有 `unwrap()` 都消失了。
2. 欄位型別寫在 struct 上，一眼就能看出上游長什麼樣子，等於免費的文件。
3. 格式錯誤會變成 `reqwest::Error`，經過你的 `From<reqwest::Error>` 變成 502 `UPSTREAM_ERROR`，語意正確。

詳細頁的 `Tag` 也可以直接反序列化。上游欄位叫 `type`，但 `type` 是 Rust 關鍵字，可以用 `rename`：

```rust
#[derive(Serialize, Deserialize)]
pub struct Tag {
    id: u32,
    #[serde(rename = "type")]
    t_type: String,
    name: String,
    url: String,
    count: u32,
}

#[derive(Deserialize)]
struct RawComic {
    id: u32,
    title: RawTitle,
    tags: Vec<Tag>,      // 直接用你的 Tag，不必一個一個欄位抄
    cover: RawPath,
    pages: Vec<RawPath>,
    num_pages: u32,
}

#[derive(Deserialize)]
struct RawTitle {
    english: Option<String>,
}

#[derive(Deserialize)]
struct RawPath {
    path: String,
}
```

### 3.4 `as u32` 的陷阱

```rust
id: raw["id"].as_u64().unwrap() as u32,
```

`as` 在數字轉型時**不會檢查範圍**。`5_000_000_000_u64 as u32` 會得到 `705_032_704`，不會報錯，只是默默變成另一個 id。需要轉型時用 `u32::try_from(x)?`；更好的做法是像上面那樣，直接讓 serde 解析成 `u32`。

### 3.5 `lock().unwrap()` 可以留著

`Mutex::lock()` 只有在「另一個執行緒拿著鎖時 panic 了」（稱為 *poisoning*）才會回傳 `Err`。這時資料可能已經不一致，繼續 panic 是合理的選擇，大多數專案都這樣寫。如果想寫得更明確，可以改用 `.expect("page cache lock poisoned")`。

---

## 4. 🔴 參數解析

### 4.1 `Query<String>` 不能用（收藏 API）

```rust
// event.rs:219
pub async fn get_favorite(Query(name): Query<String>) -> impl IntoResponse
```

query string 是 `key=value` 的集合，axum 會嘗試把它反序列化成你指定的型別。`String` 不是 key-value 結構，所以**一定失敗**：axum 會自動回一個純文字的 400，handler 根本沒被執行。

而且前端送的參數名稱是 `user`，不是 `name`。正確做法是用 struct：

```rust
#[derive(Deserialize)]
pub struct UserQuery {
    user: Option<String>, // 用 Option：沒帶參數時不會被 axum 擋掉，你可以回規範的 USER_REQUIRED
}

pub async fn is_favorite(
    Path(id): Path<String>,
    Query(q): Query<UserQuery>,
) -> Result<Json<Favorite>, ApiError> {
    let user = q
        .user
        .filter(|u| !u.trim().is_empty())
        .ok_or_else(|| ApiError::new(StatusCode::BAD_REQUEST, "USER_REQUIRED", "請先在閱讀設定填寫使用者名稱"))?;
    // ...
}
```

另外，`main.rs:23` 和 `main.rs:29` 兩個不同的路由都指向 `get_favorite`。`/api/me/favorites` 應該回傳**清單** `{ "items": [...] }`，`/api/comics/{id}/favorite` 回傳 `{ "favorite": bool }`，需要兩個 handler。

### 4.2 `get_comics` 的參數驗證

```rust
// event.rs:61-73
match (
    parms.get("page").and_then(|p| p.parse::<u32>().ok()),
    parms.get("per_page").and_then(|p| p.parse::<u32>().ok()),
) {
    (Some(page), Some(per_page)) => {
        if page <= 0 || (per_page <= 0 || per_page > 100) {
```

三個問題：

1. **`page <= 0` 對 `u32` 沒有意義。** `u32` 是無號整數，最小就是 0，所以 `<= 0` 等於 `== 0`。clippy 把這個列為**錯誤**（`absurd_extreme_comparisons`），目前 `cargo clippy` 無法通過。
2. **「缺少」和「格式錯誤」被混在一起。** `page=-1`、`page=abc` 解析失敗後變成 `None`，最後回的是 `MISSING_PARAMETER`，但參數其實有帶，只是不合法。規範裡兩者是不同的錯誤代碼。
3. **`details` 應該是物件。** `json!("缺少 page 或 per_page")` 產生的是字串，前端只讀物件型別的 `details`，所以會忽略它。規範的格式是 `{"field": "page"}`。

改法：寫一個小函式，把「解析 + 驗證 + 錯誤」包在一起：

```rust
use std::ops::RangeInclusive;

fn parse_param(raw: Option<&str>, field: &'static str, range: RangeInclusive<u32>) -> Result<u32, ApiError> {
    let raw = raw.ok_or_else(|| {
        ApiError::new(StatusCode::BAD_REQUEST, "MISSING_PARAMETER", format!("缺少參數 {field}"))
            .with_details(json!({ "field": field }))
    })?;
    raw.parse::<u32>()
        .ok()
        .filter(|n| range.contains(n))
        .ok_or_else(|| {
            ApiError::new(StatusCode::BAD_REQUEST, "INVALID_PARAMETER", "頁數或每頁數量不合法")
                .with_details(json!({ "field": field }))
        })
}
```

> 💡 **觀念：`Option` / `Result` 的組合子。**
> `ok_or_else` 把 `Option` 變成 `Result`；`.ok()` 把 `Result` 變成 `Option`；`.filter()` 加條件。
> 熟悉這幾個之後，大部分的 `match` 都能寫成一條鏈，而且不需要 `unwrap()`。

query 改用 struct 接收。全部欄位都是 `Option<String>`，axum 永遠不會擋，錯誤由你自己用規範格式回傳：

```rust
#[derive(Deserialize)]
pub struct ListQuery {
    page: Option<String>,
    per_page: Option<String>,
    tag: Option<String>,
}
```

### 4.3 `Path<(String, u32)>` 也一樣

`/api/comics/123/pages/abc` 會被 axum 擋掉，回純文字 400。目前前端不會送出這種請求，所以優先度低。之後可以改成 `Path<(String, String)>` 再自己解析，或參考 axum 文件的 *customize extractor rejection*。

---

## 5. 🔴 上游 HTTP 狀態沒有檢查

```rust
// api_client.rs:130-132
let res = self.client.get(&url).send().await?;
let payload = res.text().await?;
```

`send()` 只要收到**任何**回應就算成功，包括 404 和 500。所以：

- 使用者打開一個不存在的漫畫 → 上游回 404 和一段錯誤 JSON → 你拿去解析 → `unwrap()` panic，或回 500。
- 前端規範中，這種情況應該回 **404 `COMIC_NOT_FOUND`**，前端會顯示「找不到這部漫畫」，而且不顯示「重新載入」按鈕（因為重試也沒用）。

改法：

```rust
pub async fn get_comic_by_id(&self, id: u32, cdn: &str) -> anyhow::Result<Option<(ComicView, Vec<Page>)>> {
    let res = self.client.get(format!("{}/galleries/{id}", self.base_url)).send().await?;
    if res.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(None); // 「找不到」不是錯誤，是一種正常結果
    }
    let raw: RawComic = res.error_for_status()?.json().await?; // 其他 4xx/5xx 才是錯誤
    Ok(Some(raw.into_view(cdn)))
}
```

handler 再把 `None` 轉成 `ApiError::comic_not_found(&id)`。

> 💡 **觀念：用型別表達「找不到」。**
> `Result<Option<T>>` 分出三種情況：成功找到 `Ok(Some)`、確定不存在 `Ok(None)`、出錯了 `Err`。
> 這比「找不到就回 `Err(anyhow!("Comic not found"))`」好，因為呼叫端可以分辨「不存在」和「壞掉」，回給前端不同的狀態碼。

同樣的道理，`get_comics_by_tag`（`api_client.rs:118-122`）在結果為空時回 `Err`，前端會看到 500。**沒有結果是正常情況**，應該回 `Ok(vec![])`，handler 會回 `200 {"items": []}`。

---

## 6. 🔴 網址拼接要編碼

```rust
// api_client.rs:105-108
let url = format!(
    "{}/galleries/tagged?tag_id={}&sort={}&page={}&per_page={}",
    self.base_url, tag, sort, page, per_page
);
```

`tag` 是使用者輸入（前端點標籤送來的 `name`）。如果標籤是 `full color`，網址會出現空白；如果是 `a&page=999`，甚至能**改寫你送給上游的參數**。

改用 reqwest 的 `.query()`，它會自動做 URL 編碼：

```rust
self.client
    .get(format!("{}/galleries/tagged", self.base_url))
    .query(&[("tag_id", tag), ("sort", "popular")])
    .query(&[("page", page), ("per_page", per_page)]) // 可以呼叫多次，型別不同就分開寫
```

⚠️ reqwest 0.13 把 `.query()` 放到 feature 後面，`Cargo.toml` 要加上：

```toml
reqwest = { version = "0.13.5", features = ["json", "query"] }
```

另外，程式註解也提到上游要的是 `tag_id`，但你傳的是名稱。這是功能問題，之後串資料庫時可以順便建「名稱 → id」的對照表。

---

## 7. 🟠 錯誤處理：善用 `?`，不要 `format!` 錯誤

### 7.1 現況

`event.rs` 的 handler 大多長這樣：

```rust
match NClient::new() {
    Ok(client) => {
        match client.get_cdn().await.ok() { ... }
        match client.get_comics(...).await {
            Ok(comics) => Ok(Json(...)),
            Err(e) => Err(ApiError::new(
                StatusCode::INTERNAL_SERVER_ERROR,
                "INTERNAL_ERROR",
                format!("Failed to fetch comics: {}", e), // ← 問題在這
            )),
        }
    }
    Err(e) => Err(ApiError::new(..., format!("Failed to initialize client: {}", e))),
}
```

### 7.2 為什麼是問題

1. **資訊外洩**：`e` 可能包含上游網址、環境變數名稱（`RESOURCE_URL environment variable not set`）、內部錯誤細節。前端會把 `message` **原樣顯示給使用者**。
2. **使用者看不懂**：英文的技術訊息對讀者沒有幫助。
3. **縮排地獄**：每多一個可能失敗的步驟，就多一層 `match`。`get_comics` 縮了 8 層。

### 7.3 改法

你在 `error_handler.rs` 已經寫好了 `From<anyhow::Error>`：它會把細節印到日誌，只回給前端「伺服器發生錯誤，請稍後再試」。所以只要用 `?`：

```rust
pub async fn get_comics(
    State(state): State<AppState>,
    Query(q): Query<ListQuery>,
) -> Result<Json<ComicList>, ApiError> {
    let page = parse_param(q.page.as_deref(), "page", 1..=u32::MAX)?;
    let per_page = parse_param(q.per_page.as_deref(), "per_page", 1..=100)?;
    let cdn = state.cdn().await?; // 第 8 節
    let items = match q.tag.as_deref() {
        Some(tag) => state.client.get_comics_by_tag(page, per_page, tag, &cdn.thumb).await?,
        None => state.client.get_comics(page, per_page, &cdn.thumb).await?,
    };
    Ok(Json(ComicList { items }))
}
```

從 75 行變成 12 行，沒有巢狀，每個錯誤都會照規範回傳。

> 💡 **觀念：`?` 會自動呼叫 `From`。**
> `expr?` 在遇到 `Err(e)` 時，等於 `return Err(From::from(e))`。
> 函式回傳 `Result<_, ApiError>`，而 `e` 是 `anyhow::Error`，Rust 就會去找 `impl From<anyhow::Error> for ApiError`，也就是你寫好的那個。

### 7.4 讓 502／504 真的發生

目前 `NClient` 的方法都回傳 `anyhow::Result`，reqwest 的錯誤被包進 `anyhow::Error`。經過 `?` 時走的是 `From<anyhow::Error>`，所以**永遠是 500**，你寫的 `From<reqwest::Error>`（502／504）其實用不到。

可以在 `From<anyhow::Error>` 裡試著把它「拆回」reqwest 錯誤：

```rust
impl From<anyhow::Error> for ApiError {
    fn from(err: anyhow::Error) -> Self {
        // anyhow 裡面如果其實是 reqwest 錯誤，就交給 From<reqwest::Error> 處理
        match err.downcast::<reqwest::Error>() {
            Ok(reqwest_err) => reqwest_err.into(),
            Err(err) => {
                eprintln!("internal error: {err:?}");
                Self::new(StatusCode::INTERNAL_SERVER_ERROR, "INTERNAL_ERROR", "伺服器發生錯誤，請稍後再試")
            }
        }
    }
}
```

這樣上游逾時會回 504、上游掛掉回 502。前端會顯示對應訊息，並因為狀態碼是 5xx 而提供「重新載入」。

---

## 8. 🟠 共享狀態：client、CDN、快取

### 8.1 現況：每個請求都從頭來一次

每個 handler 都會：

1. `NClient::new()`：讀環境變數、建立新的 `reqwest::Client`（連線池也是新的，無法重用 TCP／TLS 連線）。
2. `client.get_cdn()`：對上游打一次 `/cdn`，**再對所有 CDN 伺服器各開一條 TCP 連線測速**。

前端進入閱讀頁時，會依序打 `/comics/:id`、`/pages/1`，並預抓 `/pages/2`，三個請求就會重複做三次測速。這是目前延遲最大的來源。

### 8.2 改法：放進 `AppState`

```rust
// page_cache.rs（或新檔 state.rs）
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

#[derive(Clone)]
pub struct Cdn {
    pub image: String,
    pub thumb: String,
}

#[derive(Clone)]
pub struct AppState {
    pub client: NClient, // NClient 加上 #[derive(Clone)]；reqwest::Client 內部是 Arc，clone 很便宜
    pub pages: Arc<Mutex<PageCache>>,
    cdn: Arc<tokio::sync::Mutex<Option<(Cdn, Instant)>>>,
}

const CDN_TTL: Duration = Duration::from_secs(10 * 60);

impl AppState {
    pub fn new() -> anyhow::Result<Self> {
        Ok(Self {
            client: NClient::new()?, // 只在啟動時建立一次；設定錯誤就讓伺服器啟動失敗
            pages: Default::default(),
            cdn: Default::default(),
        })
    }

    /// 回傳快取的 CDN；超過 10 分鐘才重新測速
    pub async fn cdn(&self) -> anyhow::Result<Cdn> {
        let mut slot = self.cdn.lock().await;
        if let Some((cdn, at)) = slot.as_ref()
            && at.elapsed() < CDN_TTL
        {
            return Ok(cdn.clone());
        }
        let cdn = self.client.get_cdn().await?;
        *slot = Some((cdn.clone(), Instant::now()));
        Ok(cdn)
    }
}
```

`main.rs` 改成 `let state = AppState::new()?;`。好處是 `RESOURCE_URL` 或 `API_KEY` 沒設定時，**伺服器啟動就失敗**，而不是每個請求都回 500。

> 💡 **觀念：`std::sync::Mutex` vs `tokio::sync::Mutex`**
>
> | | `std::sync::Mutex` | `tokio::sync::Mutex` |
> | --- | --- | --- |
> | 取得鎖 | `.lock()`（同步） | `.lock().await`（非同步） |
> | 能不能拿著鎖跨過 `.await` | ❌ 不行 | ✅ 可以 |
> | 速度 | 快 | 較慢 |
>
> `pages` 快取只做「查一下、塞一下」，不需要跨 `.await`，用 `std` 版就好（你目前的寫法是對的）。
> `cdn` 需要「拿著鎖 → 等上游測速 → 寫回」，中間有 `.await`，所以要用 tokio 版。這樣同時進來的請求會排隊等第一個測完，而不是同時去測十次。
>
> 為什麼 `std` 的鎖不能跨 `.await`？因為 `.await` 時這個任務會讓出執行緒，tokio 可能在**同一個執行緒**上跑另一個也想拿這把鎖的任務，結果就是死鎖。所以編譯器會拒絕讓 `std::sync::MutexGuard` 跨 `.await` 的 future 被 `tokio::spawn`（錯誤訊息是 future is not `Send`）。

### 8.3 `get_page` 的遞迴

```rust
// event.rs:207-215
None => {
    let res = Self::get_comic_by_id(State(state.clone()), Path(comic_id.clone())).await.into_response();
    if !res.status().is_success() { return res; }
    Box::pin(Self::get_page(State(state), Path((comic_id.clone(), page)))).await
}
```

能動，而且你知道 async 遞迴要 `Box::pin`（因為 future 的大小必須在編譯期確定，遞迴的話大小會無限大，所以要放到 heap 上）。但有幾個問題：

1. **可能無限遞迴**：快取是用上游回傳的 `comic.id` 存的，查詢卻是用網址的 `id`。只要兩者不一致（例如上游會把舊 id 轉到新 id），就會一直抓、一直找不到、一直遞迴。
2. **重複解析 JSON**：handler 呼叫另一個 handler，要先把結果序列化成 HTTP 回應，再檢查狀態碼，繞了一大圈。
3. **`page_out_of_range(page, 0)`**（`event.rs:205`）：`page_count` 寫死 0。前端只有在 `page_count >= 1` 時才會自動跳到最後一頁，傳 0 就只會顯示錯誤。

改法：把「確保快取裡有這部漫畫」抽成一個普通的 async 函式，handler 只負責組合：

```rust
/// 從快取取頁面清單；沒有就向上游抓一次並放進快取
/// （PageCache 改存 Arc<Vec<Page>>，並提供 get(id) -> Option<Arc<Vec<Page>>>）
async fn load_pages(state: &AppState, id: u32, cdn: &Cdn) -> Result<Arc<Vec<Page>>, ApiError> {
    if let Some(pages) = state.pages.lock().unwrap().get(id) {
        return Ok(pages); // 鎖在這一行結束就釋放
    }
    let (_comic, pages) = state
        .client
        .get_comic_by_id(id, &cdn.thumb)
        .await?
        .ok_or_else(|| ApiError::comic_not_found(&id.to_string()))?;
    let pages = Arc::new(pages);
    state.pages.lock().unwrap().insert(id, pages.clone());
    Ok(pages)
}

pub async fn get_page(
    State(state): State<AppState>,
    Path((comic_id, page)): Path<(String, u32)>,
) -> Result<Json<Page>, ApiError> {
    let id: u32 = comic_id.parse().map_err(|_| ApiError::comic_not_found(&comic_id))?;
    let cdn = state.cdn().await?;
    let pages = load_pages(&state, id, &cdn).await?;
    let p = page
        .checked_sub(1)
        .and_then(|i| pages.get(i as usize))
        .ok_or_else(|| ApiError::page_out_of_range(page, pages.len() as u32))?;
    Ok(Json(Page { src: format!("{}/{}", cdn.image, p.src), alt: String::new() }))
}
```

`get_comic_by_id` handler 也可以共用這個函式的概念，抓到資料後順便放進快取。

### 8.4 快取本身（`page_cache.rs`）

- **目前是 FIFO，不是 LRU。** `order` 只在第一次插入時記錄，之後被讀取也不會移到後面。所以一部大家都在看的熱門漫畫，只要第 100 次插入發生，照樣會被踢掉。你說快取演算法是之後的重點，這會是第一個要改的地方：LRU 是「最久沒被**用到**的先踢」。可以先研究 `lru` crate 怎麼做，再決定要不要自己寫。
- **`get_page` 每次都 `clone()` 一個 `Page`**（兩個 `String`）。把值存成 `Arc<Vec<Page>>`，取出時只複製指標，像上面的 `load_pages` 那樣。
- **同時進來的請求會重複抓上游。** 前端讀到第 N 頁時，會預抓第 N+1 頁。如果這部漫畫不在快取裡，兩個請求會**同時**發現快取沒有，然後各自向上游抓一次。這叫 *cache stampede*（快取踩踏）。設計快取演算法時可以一併考慮，常見解法是「同一個 key 只允許一個請求去抓，其他人等結果」。

---

## 9. 🟠 `main.rs`

### 9.1 `.env` 不存在就無法啟動

```rust
dotenv::dotenv()?;
```

部署時通常直接設定環境變數，不會有 `.env` 檔，這行會讓伺服器啟動失敗。改成「有就讀、沒有就算了」：

```rust
dotenvy::dotenv().ok();
```

另外，`dotenv` 這個 crate 已經停止維護，社群改用 API 相同的 `dotenvy`。

### 9.2 沒有 fallback

打一個不存在的路徑（例如 `/api/nope`），axum 預設回 **404 和空的 body**。前端規範要求所有錯誤都是 JSON：

```rust
let app = Router::new()
    // ...routes...
    .fallback(|| async {
        ApiError::new(StatusCode::NOT_FOUND, "NOT_FOUND", "找不到這個 API")
    })
```

`frontend/docs/api-errors.md` 第 6 節有完整範例，包含 405 與 panic 的處理（`CatchPanicLayer`）。

### 9.3 CORS 來源寫死

```rust
.allow_origin(HeaderValue::from_static("http://127.0.0.1:4173"))
```

用 `localhost:4173` 開，或前端換 port，請求就會被瀏覽器擋下（這次開發中已經遇到過）。可以從環境變數讀：

```rust
let origin = std::env::var("FRONTEND_ORIGIN").unwrap_or_else(|_| "http://127.0.0.1:4173".into());
let cors = CorsLayer::new()
    .allow_origin(origin.parse::<HeaderValue>()?)
    // ...
```

### 9.4 `/test` 路由

`for_test` 失敗時回的是 **200 加錯誤字串**，而且會公開 CDN 位址。開發用沒問題，正式上線前記得拿掉，或用 `#[cfg(debug_assertions)]` 包起來，只在 debug 編譯時加入。

---

## 10. 🟢 Rust 慣例與風格

### 10.1 命名

| 現在 | Rust 慣例 | 原因 |
| --- | --- | --- |
| `CDNList`、`CDNType` | `CdnList`、`CdnType` | 縮寫在型別名稱中也只大寫首字母（clippy: `upper_case_acronyms`） |
| `CDNType::IMAGE` | `CdnType::Image` | enum 變體用 `CamelCase`，全大寫是常數的寫法 |
| `parms` | `params` | 拼字 |

### 10.2 `CDNType` 這個 enum 其實不需要

```rust
pub async fn get_comics(&self, ..., cdn: CDNType) -> ... {
    let cdn_url = match cdn {
        CDNType::THUMB(v) => v,
        _ => return Err(anyhow!("Invalid CDN type")),
    };
```

這等於在**執行時**檢查「呼叫的人有沒有傳對種類」。但每個函式只接受一種，直接收 `&str` 就好，或用第 8 節的 `Cdn { image, thumb }`，呼叫時寫 `&cdn.thumb`。傳錯的機會小很多，也少了一個永遠不該發生的錯誤分支。

> 💡 **觀念：讓錯誤的狀態無法被表達（make invalid states unrepresentable）。**
> 如果某種錯誤可以靠型別在**編譯期**擋下，就不要留到執行期才檢查。

### 10.3 `String` vs `&str`

```rust
pub fn transform_comics(payload: String, cdn: String) -> ...
pub fn combine_cdn_url(&self, cdn: String) -> Page
```

函式只是「讀」字串，不需要擁有它，參數應該寫 `&str`。呼叫端不必為了傳參數而 `clone()`，`String` 也能自動借用成 `&str`。

> 💡 **觀念：參數型別的選擇。**
> - 只讀 → `&str`（借用）
> - 要存起來或回傳出去 → `String`（擁有）
> - 不確定時先寫 `&str`，編譯器說不夠時再改

### 10.4 小東西

- `use std::format;`、`use std::println;`：`format!`、`println!` 在 prelude 裡，不需要 import。
- `tags: tags,` → `tags,`（欄位名稱和變數同名時可省略）。
- `format!("{}", p["path"].as_str().unwrap())` → `.to_string()`（clippy: `useless_format`）。
- handler 最後的 `return x;` → `x`（Rust 的區塊最後一個運算式就是回傳值）。
- `pub struct Event {}` 加關聯函式：Rust 不需要用 struct 當命名空間，直接寫成 `mod handlers` 裡的普通函式即可，路由寫 `get(handlers::get_comics)`。
- `src/logger.rs` 是空檔，也沒有 `mod logger;`。之後要做日誌，建議直接用 `tracing` + `tracing-subscriber`，也能搭配 tower-http 的 `TraceLayer` 記錄每個請求。
- `api_client.rs:143` 的 `get_page` 和 `comic.rs:115` 的 `transform_page` 沒被用到。而且 `get_page` 用 `HEAD` 請求再讀 body，`HEAD` 回應本來就沒有 body。可以刪掉。
- `chapter_title` 欄位：前端已經相容，但也可以加 `#[serde(rename = "chapterTitle")]`，讓輸出直接符合 README 的範例。

---

## 11. 建議的修正順序

一次改太多容易改壞。建議每一步都確認能編譯、能用，再做下一步：

1. **`.gitignore` 加 `.env`**（1 分鐘，最重要）。
2. **讓 `cargo clippy` 通過**：修 `page <= 0`，順手清掉其他警告。
3. **`AppState` 持有 `NClient` 與 CDN 快取**（第 8.2 節）。改完後重新測一次閱讀頁，應該會明顯變快。
4. **handler 改用 `?`**（第 7 節），同時用 `parse_param` 處理參數（第 4.2 節）。
5. **上游改用 typed struct + `error_for_status`**（第 3.3、5 節），`comic.rs` 的 `unwrap()` 會全部消失。
6. **改寫 `get_page`**（第 8.3 節）。
7. **`main.rs`**：fallback、CORS、dotenvy（第 9 節）。
8. 再開始串資料庫和收藏 API（第 4.1 節的格式）。

## 12. 推薦的工具與習慣

- **`cargo fmt`**：自動排版，存檔前跑一下，或在編輯器設定存檔時自動執行。
- **`cargo clippy`**：Rust 的 linter，會教你很多慣用寫法。每個警告都附有說明連結，值得點進去讀。
- **寫測試**：`comic.rs` 的轉換邏輯很適合單元測試。存一份上游的真實回應當範例，測試解析結果：

  ```rust
  #[cfg(test)]
  mod tests {
      use super::*;

      #[test]
      fn parses_gallery_list() {
          let json = include_str!("../tests/fixtures/galleries.json");
          let raw: RawList = serde_json::from_str(json).unwrap(); // 測試裡用 unwrap 沒問題
          assert!(!raw.result.is_empty());
      }
  }
  ```

  上游格式哪天變了，跑 `cargo test` 就會立刻知道，不用等使用者回報。

## 13. 延伸閱讀

- *The Rust Programming Language*
  - 第 9 章〈Error Handling〉：`Result`、`?`、何時該 panic
  - 第 16 章〈Fearless Concurrency〉：`Arc`、`Mutex`
- [axum 文件](https://docs.rs/axum)：`extract` 模組（`Query`、`Path`、`State`）與 *Error handling* 章節
- [serde 文件](https://serde.rs)：*Field attributes*（`rename`、`default`、`skip_serializing_if`）
- [Tokio 教學](https://tokio.rs/tokio/tutorial)：*Shared state* 一節，詳細解釋 `std` 和 tokio 的 Mutex 差別
- [Clippy lints 列表](https://rust-lang.github.io/rust-clippy/master/)：看到不懂的警告時查這裡
