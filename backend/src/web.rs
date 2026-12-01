use axum::http::{StatusCode, Uri, header};
use axum::response::{IntoResponse, Response};

// release 編譯時把 frontend/dist 整個放進 exe；debug 時直接讀硬碟上的檔案，改前端不用重新編譯
#[derive(rust_embed::Embed)]
#[folder = "../frontend/dist"]
struct Frontend;

/// 不是 /api 的請求都到這裡，依路徑回傳前端檔案
pub async fn static_file(uri: Uri) -> Response {
    let path = uri.path().trim_start_matches('/');
    let path = if path.is_empty() || path.ends_with('/') {
        format!("{path}index.html")
    } else {
        path.to_string()
    };

    let Some(file) = Frontend::get(&path) else {
        return (StatusCode::NOT_FOUND, "Not found").into_response();
    };
    let mut mime = file.metadata.mimetype().to_string();
    if mime.starts_with("text/") {
        mime.push_str("; charset=utf-8"); // 前端檔案都是 UTF-8，避免中文變亂碼
    }

    (
        [
            (header::CONTENT_TYPE, mime),
            (header::CACHE_CONTROL, "no-cache".to_string()),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff".to_string()),
        ],
        file.data,
    )
        .into_response()
}
