use crate::comic::{ComicConverter, ComicView, Page};
use crate::config;
use reqwest::{
    Client, StatusCode, Url,
    header::{AUTHORIZATION, HeaderMap, HeaderValue, RETRY_AFTER},
};
use std::{
    format,
    time::{Duration, Instant},
};
use tokio::{net::TcpStream, task::JoinSet, time::timeout};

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

impl From<reqwest::Error> for UpstreamError {
    fn from(e: reqwest::Error) -> Self {
        if e.is_timeout() {
            Self::Timeout
        } else {
            Self::Network(e)
        }
    }
}

#[derive(serde::Deserialize)]
struct CdnList {
    image_servers: Vec<String>,
    thumb_servers: Vec<String>,
}

#[derive(Clone)]
pub struct CdnContainer {
    pub image: String,
    pub thumb: String,
}

// 上游網址在編譯時由 build.rs 從 .env 讀進來
const RESOURCE_URL: &str = env!("RESOURCE_URL");
const POSTFIX: &str = env!("POSTFIX");

#[derive(Clone)]
pub struct NClient {
    base_url: Url,
    client: reqwest::Client,
}

impl NClient {
    pub fn new(api_key: &str) -> anyhow::Result<Self> {
        let mut header_map = HeaderMap::new();
        header_map.insert(
            AUTHORIZATION,
            HeaderValue::from_str(format!("Key {}", api_key).as_str())?,
        );
        header_map.insert(
            "User-Agent",
            HeaderValue::from_static(concat!("nhealth/", env!("CARGO_PKG_VERSION"))),
        );

        let client = Client::builder()
            .default_headers(header_map)
            .timeout(Duration::from_secs(
                config::settings().upstream_timeout_secs,
            ))
            .build()?;

        Ok(NClient {
            base_url: Url::parse(&format!("{}{}", RESOURCE_URL, POSTFIX))?,
            client,
        })
    }

    pub async fn get_cdn(&self) -> Result<(String, String), UpstreamError> {
        let url = self.base_url.join("cdn").unwrap();

        let res = self.fetch(url).await?;

        let CdnList {
            image_servers,
            thumb_servers,
        } = serde_json::from_str(&res)?;

        let (Some(fastest_iserver), Some(fastest_tserver)) = tokio::join!(
            Self::fastest_server_tcp(image_servers),
            Self::fastest_server_tcp(thumb_servers),
        ) else {
            return Err(UpstreamError::NoServerAvailable);
        };

        Ok((fastest_iserver, fastest_tserver))
    }

    pub async fn get_comics(
        &self,
        page: u32,
        per_page: u32,
    ) -> Result<Vec<ComicView>, UpstreamError> {
        let mut url = self.base_url.join("galleries").unwrap();
        url.query_pairs_mut()
            .append_pair("page", &page.to_string())
            .append_pair("per_page", &per_page.to_string());

        let payload = self.fetch(url).await?;

        let comics = ComicConverter::transform_comics(payload)?;

        Ok(comics)
    }

    pub async fn get_comics_by_tag(
        &self,
        page: u32,
        per_page: u32,
        tag: u32,
        sort: &str,
    ) -> Result<Vec<ComicView>, UpstreamError> {
        let mut url = self.base_url.join("galleries/tagged").unwrap();
        url.query_pairs_mut()
            .append_pair("tag_id", &tag.to_string())
            .append_pair("page", &page.to_string())
            .append_pair("per_page", &per_page.to_string())
            .append_pair("sort", sort);

        let payload = self.fetch(url).await?;

        let comics = ComicConverter::transform_comics(payload)?;

        Ok(comics)
    }

    pub async fn get_comic_by_id(
        &self,
        gallery_id: u32,
    ) -> Result<(ComicView, Vec<Page>), UpstreamError> {
        let url = self
            .base_url
            .join(&format!("galleries/{}", gallery_id))
            .unwrap();

        let payload = self.fetch(url).await?;

        let (comic, pages) = ComicConverter::transform_comic(payload)?;

        Ok((comic, pages))
    }

    pub async fn search(
        &self,
        page: u32,
        query: &str,
        sort: Option<String>,
    ) -> Result<Vec<ComicView>, UpstreamError> {
        let mut url = self.base_url.join("search").unwrap();
        url.query_pairs_mut()
            .append_pair("query", query)
            .append_pair("page", &page.to_string());

        if let Some(sort) = sort {
            url.query_pairs_mut().append_pair("sort", &sort);
        }

        let payload = self.fetch(url).await?;

        let comics = ComicConverter::transform_comics(payload)?;

        Ok(comics)
    }

    /// 發送 GET，檢查狀態碼，回傳 body
    async fn fetch(&self, url: Url) -> Result<String, UpstreamError> {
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
                //eprintln!("upstream {res.url()} returned {s}");
                return Err(UpstreamError::Status(s.as_u16()));
            }
            _ => {}
        }

        Ok(res.text().await?)
    }

    /// 同時對所有伺服器發 HEAD 請求，回傳最先回應的那一個
    async fn fastest_server_tcp(servers: Vec<String>) -> Option<String> {
        let mut set = JoinSet::new();
        for server in servers {
            set.spawn(async move {
                let url = Url::parse(&server).ok()?;
                let host = url.host_str()?.to_string();
                let port = url.port_or_known_default()?; // https → 443
                // 先解析 DNS，避免 DNS 時間混進測量結果
                let addr = tokio::net::lookup_host((host.as_str(), port))
                    .await
                    .ok()?
                    .next()?;

                let start = Instant::now();
                let limit = Duration::from_secs(config::settings().cdn_connect_timeout_secs);
                let stream = timeout(limit, TcpStream::connect(addr)).await.ok()?.ok()?;

                let rtt = start.elapsed();
                drop(stream); // 連上就關掉

                Some((server, rtt))
            });
        }

        while let Some(result) = set.join_next().await {
            if let Ok(Some((server, rtt))) = result {
                crate::info!("Fastest CDN: {server} ({rtt:?})");
                return Some(server);
            }
        }
        None
    }
}
