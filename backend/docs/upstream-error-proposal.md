# 提案：上游錯誤處理（UpstreamError → ApiError）

> 狀態：**待審**
> 範圍：`api_client.rs`、`comic.rs`、`error_handler.rs`，以及 `event.rs` 裡受影響的兩個 handler
> 依據：[`frontend/docs/api-errors.md`](../../frontend/docs/api-errors.md)（錯誤規格）、[`code-review.md`](code-review.md)（第 5、7、10 節）、2026-11-10 的 `backend/src`
> 驗證：第 3–7 節的程式已經套用到 `backend/src` 的副本上，`cargo build` 通過，只剩原本就有的警告。**沒有連上游實際跑過**，待確認的事項見第 10 節。

---

## 1. 要解決的問題

| 現況 | 結果 |
| --- | --- |
| `send()` 之後直接 `res.text()`，沒有檢查狀態碼 | 上游回 404 或 429 時，會被當成「JSON 解析失敗」，前端看不出是哪種錯誤 |
| `UpstreamError` 沒有 `Debug`、`Display`、`Error`，也沒有 `From<reqwest::Error>` | `?` 沒辦法轉換，目前編譯不過 |
| `api_client.rs` 還有 7 個 `anyhow!` | 跟回傳型別 `UpstreamError` 不相容 |
| handler 用 `Err(_e) => INTERNAL_ERROR "獲取錯誤"` | 所有上游錯誤都變成 500，規格裡的 502、503、504 都不會出現 |
| `From<UpstreamError>` 用了 `BAD_PARAMETER`、`DECODE_ERROR`、`STATUS_ERROR` | 這幾個代碼沒有登記在規格裡（規格第 4 節） |
| `Status(u16)` 直接轉成同樣的 HTTP 狀態碼 | 例如 API_KEY 失效時上游回 401，前端會顯示「請登入」 |
| `with_cause` 把 `ParseIntError` 的原文接進 `message` | 違反規格 1.5「不可外洩內部資訊」 |

## 2. 設計總覽

```
event（HTTP 層）     解析參數 → 呼叫 client → 用 ? 回傳；只認得 ApiError
   ▲  From<UpstreamError> for ApiError（error_handler.rs，集中對應到規格的錯誤碼）
api_client（上游層）  fetch() 統一檢查狀態碼；只回傳 UpstreamError
   ▲  #[from] serde_json::Error
comic.rs（轉換層）    Raw struct → ComicView；只會有 serde_json::Error
```

原則：
- 每一層只回傳自己的錯誤型別。
- 「上游的錯誤要對應到哪個 HTTP 狀態碼」只寫在 `From<UpstreamError> for ApiError` 一個地方。
- 例外：需要看情境的錯誤（例如 404 時要帶上 `id`），由 handler 自己用 `map_err` 處理。

---

## 3. `UpstreamError`

```rust
#[derive(Debug, thiserror::Error)]
pub enum UpstreamError {
    #[error("upstream not found")]
    NotFound, // 上游 404
    #[error("upstream rate limited (retry after {retry_after:?}s)")]
    RateLimited { retry_after: Option<u32> }, // 429
    #[error("upstream timeout")]
    Timeout, // reqwest 逾時
    #[error("no reachable server in cdn list")]
    NoServerAvailable, // CDN 清單全部連不上
    #[error("upstream returned status {0}")]
    Status(u16), // 其他非 2xx
    #[error("network error: {0}")]
    Network(#[source] reqwest::Error),
    #[error("decode error: {0}")]
    Decode(#[from] serde_json::Error), // JSON 結構對不上
}

// 同一個 reqwest::Error 要依 is_timeout() 分流，所以不能用 #[from]
impl From<reqwest::Error> for UpstreamError {
    fn from(e: reqwest::Error) -> Self {
        if e.is_timeout() { Self::Timeout } else { Self::Network(e) }
    }
}
```

| 變體 | 跟現在相比 | 原因 |
| --- | --- | --- |
| `NotFound` | 不變 | |
| `RateLimited { retry_after }` | **改成帶欄位** | 規格要求回 503 時要有 `Retry-After`，上游有提供就照用 |
| `Timeout` | 不變 | |
| `NoServerAvailable` | **新增** | 取代 `get_cdn` 裡的兩個 `anyhow!`，之後對應到 `CDN_UNAVAILABLE` |
| `Status(u16)` | 不變 | 狀態碼只用來寫日誌，不會傳給前端 |
| `Network` | 加上 `#[source]` | 錯誤鏈才會保留 reqwest 的原始錯誤 |
| `Decode` | 加上 `#[from]` | `serde_json::from_str(..)?` 才能直接轉換 |

**沒有加的變體**
- `InvalidCdnType`：這種錯誤靠型別就能消除（第 4.3 節）。
- 在 `Status` 或 `Decode` 裡帶 URL：`fetch()` 本來就拿得到 URL，在那裡寫日誌就夠了。

---

## 4. `api_client.rs`

### 4.1 新增 `fetch()`：所有上游請求都經過這裡

```rust
use reqwest::{Client, StatusCode, header::{AUTHORIZATION, HeaderMap, HeaderValue, RETRY_AFTER}};

/// 發送 GET，檢查狀態碼，回傳 body
async fn fetch(&self, url: &str) -> Result<String, UpstreamError> {
    let res = self.client.get(url).send().await?;

    match res.status() {
        StatusCode::NOT_FOUND => return Err(UpstreamError::NotFound),
        StatusCode::TOO_MANY_REQUESTS => {
            let retry_after = res
                .headers()
                .get(RETRY_AFTER)
                .and_then(|v| v.to_str().ok())
                .and_then(|s| s.parse().ok());
            return Err(UpstreamError::RateLimited { retry_after });
        }
        s if !s.is_success() => {
            eprintln!("upstream {url} returned {s}");
            return Err(UpstreamError::Status(s.as_u16()));
        }
        _ => {}
    }

    Ok(res.text().await?)
}
```

`fetch()` 回傳 `String`，不直接回傳解析好的型別。這樣 Raw struct 可以繼續留在 `comic.rs` 裡，維持私有，api_client 不需要知道上游 JSON 的格式。

### 4.2 各方法

```rust
pub async fn get_cdn(&self) -> Result<(String, String), UpstreamError> {
    let body = self.fetch(&format!("{}/cdn", self.base_url)).await?;
    let list: CDNList = serde_json::from_str(&body)?; // 原本的 res.json() 解析失敗會被歸到 Network

    let image = Self::fastest_server_tcp(list.image_servers)
        .await
        .ok_or(UpstreamError::NoServerAvailable)?;
    let thumb = Self::fastest_server_tcp(list.thumb_servers)
        .await
        .ok_or(UpstreamError::NoServerAvailable)?;

    Ok((image, thumb))
}

pub async fn get_comics(&self, page: u32, per_page: u32, thumb_cdn: &str)
    -> Result<Vec<ComicView>, UpstreamError>
{
    let url = format!("{}/galleries?page={}&per_page={}", self.base_url, page, per_page);
    let body = self.fetch(&url).await?;
    Ok(ComicConverter::transform_comics(&body, thumb_cdn)?)
}

pub async fn get_comics_by_tag(&self, page: u32, per_page: u32, tag: u32, thumb_cdn: &str)
    -> Result<Vec<ComicView>, UpstreamError>
{
    let url = format!(
        "{}/galleries/tagged?tag_id={}&sort=popular&page={}&per_page={}",
        self.base_url, tag, page, per_page
    );
    let body = self.fetch(&url).await?;
    Ok(ComicConverter::transform_comics(&body, thumb_cdn)?) // 空清單不是錯誤（規格 1.4）
}

pub async fn get_comic_by_id(&self, gallery_id: u32, thumb_cdn: &str)
    -> Result<(ComicView, Vec<Page>), UpstreamError>
{
    let body = self.fetch(&format!("{}/galleries/{}", self.base_url, gallery_id)).await?;
    Ok(ComicConverter::transform_comic(&body, thumb_cdn)?)
}
```

### 4.3 刪除的東西

| 刪除 | 原因 |
| --- | --- |
| `enum CDNType`，以及 4 個 `"Invalid CDN type"` | 每個方法只會用到一種 CDN，參數直接收 `&str`，傳錯種類的情況就不會發生（code-review 10.2） |
| `get_comics_by_tag` 的 `Err(anyhow!("Comic not found"))` | 規格 1.4：空結果不是錯誤，要回 `200 { "items": [] }` |
| `NClient::get_page` | 沒有地方呼叫它，而且它用 `HEAD` 再讀 body，`HEAD` 回應本來就沒有 body（code-review 10.4）。單頁資料來自 `get_comic_by_id` 的快取 |

`tag` 已經改成 `u32`，所以 code-review 第 6 節提到的網址注入問題已經不存在，這次不需要改用 `.query()`。

---

## 5. `comic.rs`

```rust
pub fn transform_comics(payload: &str, cdn: &str) -> Result<Vec<ComicView>, serde_json::Error>
pub fn transform_comic(payload: &str, cdn: &str) -> Result<(ComicView, Vec<Page>), serde_json::Error>
```

- 回傳型別改成 `serde_json::Error`。函式裡唯一可能失敗的就是 `serde_json::from_str`，所以函式內容只需要把 `&payload` 改成 `payload`。
- 參數改成 `&str`（code-review 10.3），呼叫的地方不用再 `clone()`。
- 刪除 `transform_page` 和 `RawSinglePage`，因為唯一使用它們的 `NClient::get_page` 已經刪掉了。

---

## 6. `error_handler.rs`

### 6.1 `ErrorCode`（你已經寫好的部分）要修兩處

| 位置 | 現在 | 規格 |
| --- | --- | --- |
| `UserRequired`、`InvalidUser` 的 `status()` | `401` | 規格 4.3 是 **`400`** |
| `MethodNotAllowed` 的 `message()` | `"\t不支援這個操作"` | 開頭多了一個 tab |

### 6.2 `ApiError` 改成由 `ErrorCode` 決定 status 和預設訊息

```rust
/// 規格要求 429、503 一定要帶 Retry-After；上游沒給時用這個
const DEFAULT_RETRY_AFTER: u32 = 30;

#[derive(Debug)]
pub struct ApiError {
    code: ErrorCode,
    message: Cow<'static, str>, // 預設訊息不用配置記憶體
    details: Option<Value>,
    retry_after: Option<u32>,
}

#[derive(Serialize)]
struct ErrorInfo<'a> {
    code: ErrorCode, // serde 會輸出成 "COMIC_NOT_FOUND"
    message: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    details: Option<&'a Value>,
}

impl ApiError {
    pub fn new(code: ErrorCode) -> Self {
        let retry_after = matches!(
            code.status(),
            StatusCode::TOO_MANY_REQUESTS | StatusCode::SERVICE_UNAVAILABLE
        )
        .then_some(DEFAULT_RETRY_AFTER);
        Self { code, message: Cow::Borrowed(code.message()), details: None, retry_after }
    }

    pub fn with_details(mut self, details: Value) -> Self { .. }
    pub fn with_retry_after(mut self, seconds: u32) -> Self { .. }

    pub fn invalid_parameter(field: &str, reason: &str) -> Self   // details: { field, reason }
    pub fn missing_parameter(field: &str) -> Self                 // details: { field }
    pub fn comic_not_found(id: u32) -> Self                       // details: { id }
    pub fn page_out_of_range(page: u32, page_count: u32) -> Self  // details: { page, page_count }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let body = ErrorBody { error: ErrorInfo { code: self.code, message: &self.message, details: self.details.as_ref() } };
        let mut res = (self.code.status(), Json(body)).into_response();
        if let Some(seconds) = self.retry_after {
            res.headers_mut().insert(header::RETRY_AFTER, HeaderValue::from(seconds));
        }
        res
    }
}
```

**刪除的東西**
- `bad_parm`：改用 `invalid_parameter` 或 `missing_parameter`。
- `with_cause`：錯誤原因改放在 `details.reason`。
- `From<reqwest::Error> for ApiError`：reqwest 的錯誤只會在 api_client 裡變成 `UpstreamError`，不會直接傳到 handler，所以這個轉換用不到了。

`with_message` 這次沒有加，因為目前所有錯誤都使用規格裡的預設訊息。之後真的需要自訂訊息時再加。

### 6.3 `From<UpstreamError> for ApiError`

```rust
impl From<UpstreamError> for ApiError {
    fn from(err: UpstreamError) -> Self {
        eprintln!("upstream error: {err:?}");
        match err {
            UpstreamError::NotFound => Self::new(ErrorCode::ComicNotFound),
            UpstreamError::RateLimited { retry_after } => Self::new(ErrorCode::ServiceUnavailable)
                .with_retry_after(retry_after.unwrap_or(DEFAULT_RETRY_AFTER)),
            UpstreamError::Timeout => Self::new(ErrorCode::UpstreamTimeout),
            UpstreamError::NoServerAvailable => Self::new(ErrorCode::CdnUnavailable),
            UpstreamError::Status(_) => Self::new(ErrorCode::UpstreamError),
            UpstreamError::Network(_) => Self::new(ErrorCode::UpstreamError),
            UpstreamError::Decode(_) => Self::new(ErrorCode::UpstreamError),
        }
    }
}
```

| UpstreamError | code | HTTP | 依據 |
| --- | --- | --- | --- |
| `NotFound` | `COMIC_NOT_FOUND` | 404 | 這是不帶 `details` 的備用對應；有 `id` 的情況見第 7 節 |
| `RateLimited` | `SERVICE_UNAVAILABLE` | 503 | 規格的 `RATE_LIMITED`（429）是給「前端請求太頻繁」用的。被上游限流不是前端的錯，所以回 503 |
| `Timeout` | `UPSTREAM_TIMEOUT` | 504 | 規格 3：「上游逾時」 |
| `NoServerAvailable` | `CDN_UNAVAILABLE` | 503 | 規格 4.2 |
| `Status`、`Network`、`Decode` | `UPSTREAM_ERROR` | 502 | 規格 3：「上游漫畫來源回傳錯誤或無法解析」 |

每個變體都明確列出，不使用 `_`。之後新增變體時，編譯器會要求你決定它要對應到哪個錯誤碼。

---

## 7. `event.rs`（只改受影響的部分）

```rust
pub async fn get_comics(State(state): State<AppState>, Query(parms): Query<ComicsQuery>)
    -> Result<impl IntoResponse, ApiError>
{
    let page = Self::parse_u32(parms.page, "page", 1, u32::MAX)?;
    let per_page = Self::parse_u32(parms.per_page, "per_page", 1, 100)?;
    let tag = match parms.tag {
        Some(t) => Some(Self::parse_u32(Some(t), "tag", 1, u32::MAX)?),
        None => None,
    };

    let thumb = state.cdn().thumb;
    let items = match tag {
        Some(tag) => state.client.get_comics_by_tag(page, per_page, tag, &thumb).await?,
        None => state.client.get_comics(page, per_page, &thumb).await?,
    };

    Ok(Json(ComicList { items }))
}

pub async fn get_comic_by_id(State(state): State<AppState>, Path(id): Path<String>)
    -> Result<impl IntoResponse, ApiError>
{
    let id = Self::parse_u32(Some(id), "id", 1, u32::MAX)?;

    let (comic, pages) = state
        .client
        .get_comic_by_id(id, &state.cdn().thumb)
        .await
        .map_err(|e| match e {
            // 只有這裡知道 id，所以在這裡補上 details
            UpstreamError::NotFound => ApiError::comic_not_found(id),
            other => other.into(),
        })?;

    state.pages.lock().unwrap().insert(comic.id, pages);
    Ok(Json(comic))
}

fn parse_u32(v: Option<String>, field: &str, min: u32, max: u32) -> Result<u32, ApiError> {
    let v = v.ok_or_else(|| ApiError::missing_parameter(field))?;
    match v.parse::<u32>() {
        Ok(n) if (min..=max).contains(&n) => Ok(n),
        _ => Err(ApiError::invalid_parameter(field, &format!("必須是 {min}–{max} 的整數"))),
    }
}
```

- `get_page` 只需要把 `parse_u32` 的呼叫改成新的參數，其他邏輯不動。
- `use crate::api_client::{CDNType, NClient}` 改成 `{NClient, UpstreamError}`。`for_test` 還在用 `NClient`，所以要保留。
- 規格 4.2 的 `per_page` 錯誤說明是「必須是 1–100 的整數」，`page` 是「必須是 1 以上的整數」。`parse_u32` 產生的 `page` 錯誤說明會是「1–4294967295」。如果要完全照規格的文字，可以把 `reason` 改成由呼叫的地方傳進來。

---

## 8. 跟 `code-review.md` 不同的地方

| code-review | 這份提案 | 原因 |
| --- | --- | --- |
| 第 5 節：找不到時用 `Result<Option<T>>`，回 `Ok(None)` | 用 `UpstreamError::NotFound` 變體，由 handler `map_err` 補上 id | 你已經把 `NotFound` 設計進 `UpstreamError` 了。所有上游錯誤都走同一個通道，`fetch()` 也比較單純。代價是：handler 如果忘了 `map_err`，`?` 仍然會回 404 `COMIC_NOT_FOUND`，只是少了 `details.id`（規格允許省略 details）。`Option` 的寫法會強迫呼叫端處理，比較嚴格，兩種都可以，這點請你決定 |
| 第 7.4 節：在 `From<anyhow::Error>` 裡 `downcast` 回 reqwest 錯誤 | 不需要了 | api_client 不再回傳 `anyhow`，上游錯誤一定是 `UpstreamError` |
| 第 10.2 節：拿掉 `CDNType` | 一致 | |

## 9. 不在這次範圍內

這些跟錯誤處理有關，但不屬於「上游錯誤」，建議分開處理：

- `get_page` 的 `page_out_of_range(page, 0)`：前端靠 `page_count` 決定要不要跳到最後一頁，所以要傳實際的頁數。`PageCache` 需要新增一個查詢頁數的方法。
- 規格 6.2：Query 或 Path 解析失敗、找不到路由、方法不允許、handler panic，都要回 JSON。
- 規格 2：`request_id` 和 `X-Request-Id` 標頭。
- 收藏 API（`get_favorite`、`set_favorite`）的 `USER_REQUIRED` 和 `INVALID_USER`。
- `NClient::new()` 裡 `HeaderValue::from_str(..).unwrap()`：API_KEY 含有不合法字元時會 panic。只會在啟動時發生，優先度低。

## 10. 待確認（需要實際打上游）

| 問題 | 影響 |
| --- | --- |
| 漫畫不存在時，上游 `/galleries/{id}` 是否回 404？ | 如果是回 200 加上錯誤 JSON，會變成 `Decode`，也就是 502，而不是 404 |
| 上游限流時，是否會帶 `Retry-After`？ | 沒帶的話就用預設的 30 秒，功能上沒問題 |
| `page` 超過最後一頁時，上游回空的 `result` 還是 404？ | 如果是 404，`get_comics` 和 `get_comics_by_tag` 要把 `NotFound` 轉成空清單，否則會變成 404 `COMIC_NOT_FOUND`，違反規格 4.2 |

## 11. 實作順序

目前的程式本來就編譯不過，而第 3–6 節彼此依賴，**改完 1–4 步才能編譯**：

1. `api_client.rs`：`UpstreamError` 加上 derive 和 `From<reqwest::Error>`，新增 `fetch()`，刪除 `CDNType` 和 `get_page`，改寫各方法（第 3、4 節）。
2. `comic.rs`：修改兩個 `transform_*` 的簽名，刪除 `transform_page` 和 `RawSinglePage`（第 5 節）。
3. `error_handler.rs`：修 `ErrorCode` 的兩處，改寫 `ApiError`，修改 `From<UpstreamError>`，刪除 `From<reqwest::Error>`（第 6 節）。
4. `event.rs`：改寫 `get_comics`、`get_comic_by_id` 和 `parse_u32`，修改 import（第 7 節）。
5. `cargo build`，然後用 `/api/comics/0`、`/api/comics?page=abc&per_page=10`、不存在的 id 測試錯誤格式。
6. 處理第 10 節的待確認事項。
