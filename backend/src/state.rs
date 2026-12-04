use crate::api_client::{CdnContainer, NClient};
use crate::comic::Page;
use crate::config;
use sqlx::sqlite::SqlitePool;
use std::collections::{HashMap, VecDeque};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, RwLock};
use std::time::{Duration, Instant};

#[derive(Default)]
pub struct PageCache {
    map: HashMap<u32, Vec<Page>>,
    order: VecDeque<u32>,
}

#[derive(Clone)]
pub struct CdnCache {
    cdn_container: CdnContainer,
    fetched_at: Instant,
}

impl PageCache {
    pub fn insert(&mut self, id: u32, pages: Vec<Page>) {
        if self.map.insert(id, pages).is_none() {
            self.order.push_back(id);
            if self.order.len() > config::settings().max_cached_comics {
                if let Some(old) = self.order.pop_front() {
                    self.map.remove(&old);
                }
            }
        }
    }

    pub fn get_page(&self, id: u32, page: u32) -> Option<Page> {
        self.map
            .get(&id)?
            .get(page.checked_sub(1)? as usize)
            .cloned()
    }

    pub fn contains(&self, id: u32) -> bool {
        self.map.contains_key(&id)
    }
}

#[derive(Clone)]
pub struct AppState {
    pub pages: Arc<Mutex<PageCache>>,
    pub client: Arc<NClient>,
    pub cdn: Arc<RwLock<CdnCache>>,
    pub db: SqlitePool,
    refreshing: Arc<AtomicBool>,
}

impl AppState {
    /// 資料庫由 main 先開好傳進來；API key 打錯時 main 只要重建 client，不用重開資料庫
    pub async fn new(api_key: &str, pool: SqlitePool) -> anyhow::Result<Self> {
        let client = NClient::new(api_key)?;

        Ok(Self {
            pages: Arc::new(Mutex::new(PageCache::default())),
            client: Arc::new(client.clone()),
            cdn: Arc::new(RwLock::new({
                let (image, thumb) = client.get_cdn().await?;
                CdnCache {
                    cdn_container: CdnContainer { image, thumb },
                    fetched_at: Instant::now(),
                }
            })),
            db: pool,
            refreshing: Arc::new(AtomicBool::new(false)),
        })
    }

    pub fn cdn(&self) -> CdnContainer {
        let cdn_ttl = Duration::from_secs(config::settings().cdn_cache_minutes * 60);
        let (cdn, expired) = {
            let c = self.cdn.read().unwrap();
            (c.cdn_container.clone(), c.fetched_at.elapsed() >= cdn_ttl)
        };

        // 只有把 false 改成 true 成功的那個請求才負責重測
        if expired
            && self
                .refreshing
                .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
                .is_ok()
        {
            let state = self.clone();
            tokio::spawn(async move {
                match state.client.get_cdn().await {
                    Ok((image, thumb)) => {
                        *state.cdn.write().unwrap() = CdnCache {
                            cdn_container: CdnContainer { image, thumb },
                            fetched_at: Instant::now(),
                        };
                    }
                    Err(e) => {
                        state.cdn.write().unwrap().fetched_at += Duration::from_secs(60); // 60 sec after will retry fetch
                        crate::warn!("CDN refresh failed, keeping the old one: {e:?}");
                    }
                }
                state.refreshing.store(false, Ordering::Release);
            });
        }

        cdn
    }
}
