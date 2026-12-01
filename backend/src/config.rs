use anyhow::Context;
use serde::{Deserialize, Serialize};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

const CONFIG_FILE: &str = "config.json";

/// config.json 的完整內容：API key 加上啟動設定，存成同一層的 JSON
#[derive(Serialize, Deserialize, Default)]
pub struct Config {
    #[serde(default)]
    pub api_key: String,
    #[serde(flatten)]
    pub settings: Settings,
}

/// 啟動設定；config.json 裡沒寫的欄位會用預設值
#[derive(Serialize, Deserialize, Clone)]
#[serde(default)]
pub struct Settings {
    /// 伺服器的連接埠；環境變數 PORT 優先
    pub port: u16,
    /// true：區網裝置也能連（0.0.0.0）；false：只有這台電腦能連（127.0.0.1）
    pub lan: bool,
    /// 登入後幾天內不用重新登入
    pub session_days: i64,
    /// 收藏清單裡的漫畫資料超過幾天就在背景重新抓
    pub favorite_snapshot_days: i64,
    /// 背景重新抓收藏時，最多同時發幾個請求
    pub favorite_refresh_concurrency: usize,
    /// 幾分鐘重新測一次最快的 CDN
    pub cdn_cache_minutes: u64,
    /// 記憶體裡最多快取幾本漫畫的頁面清單
    pub max_cached_comics: usize,
    /// 向漫畫來源發請求，幾秒沒回應算逾時
    pub upstream_timeout_secs: u64,
    /// 測 CDN 速度時，幾秒連不上就放棄那台
    pub cdn_connect_timeout_secs: u64,
    /// 叫前端稍後重試時，預設等幾秒
    pub default_retry_after_secs: u32,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            port: 8089,
            lan: true,
            session_days: 30,
            favorite_snapshot_days: 7,
            favorite_refresh_concurrency: 5,
            cdn_cache_minutes: 15,
            max_cached_comics: 100,
            upstream_timeout_secs: 10,
            cdn_connect_timeout_secs: 3,
            default_retry_after_secs: 30,
        }
    }
}

impl Settings {
    /// 這些值是 0 會讓伺服器卡住或每個請求都逾時，啟動時就擋下來
    fn check(&self) -> anyhow::Result<()> {
        let must_be_positive = [
            ("session_days", self.session_days > 0),
            ("favorite_snapshot_days", self.favorite_snapshot_days > 0),
            ("favorite_refresh_concurrency", self.favorite_refresh_concurrency > 0),
            ("cdn_cache_minutes", self.cdn_cache_minutes > 0),
            ("max_cached_comics", self.max_cached_comics > 0),
            ("upstream_timeout_secs", self.upstream_timeout_secs > 0),
            ("cdn_connect_timeout_secs", self.cdn_connect_timeout_secs > 0),
            ("default_retry_after_secs", self.default_retry_after_secs > 0),
        ];
        for (name, ok) in must_be_positive {
            anyhow::ensure!(ok, "config.json: {name} must be greater than 0");
        }
        Ok(())
    }
}

// 啟動時設定一次，之後各模組都從這裡讀；錯誤回應等地方拿不到 AppState，所以放全域
static SETTINGS: OnceLock<Settings> = OnceLock::new();

pub fn init_settings(settings: Settings) {
    let _ = SETTINGS.set(settings);
}

/// 還沒呼叫 init_settings 時（例如單元測試）回傳預設值
pub fn settings() -> &'static Settings {
    SETTINGS.get_or_init(Settings::default)
}

/// 資料夾：%APPDATA%\nhealth；開發或測試時可以用 NHEALTH_DATA_DIR 換到別的地方
pub fn data_dir() -> anyhow::Result<PathBuf> {
    let dir = match std::env::var_os("NHEALTH_DATA_DIR") {
        Some(dir) => PathBuf::from(dir),
        None => dirs::data_dir()
            .context("Cannot find the user's AppData folder")?
            .join("nhealth"),
    };
    std::fs::create_dir_all(&dir).with_context(|| format!("Cannot create folder {}", dir.display()))?;
    Ok(dir)
}

/// 沒有檔案就全部用預設值；檔案格式錯誤要報錯，不能直接蓋掉使用者改過的設定
pub fn load(dir: &Path) -> anyhow::Result<Config> {
    let path = dir.join(CONFIG_FILE);
    let text = match std::fs::read_to_string(&path) {
        Ok(text) => text,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(Config::default()),
        Err(e) => return Err(e).with_context(|| format!("Cannot read {}", path.display())),
    };
    let config: Config = serde_json::from_str(&text)
        .with_context(|| format!("{} is not valid; fix it or delete it", path.display()))?;
    config.settings.check()?;
    Ok(config)
}

pub fn save(dir: &Path, config: &Config) -> anyhow::Result<()> {
    let text = serde_json::to_string_pretty(config)?;
    std::fs::write(dir.join(CONFIG_FILE), text).context("Cannot save the config file")
}

/// 在主控台詢問 API key；只有坐在這台電腦前的人能輸入
pub fn ask_api_key() -> anyhow::Result<String> {
    loop {
        print!("Enter API key: ");
        io::stdout().flush()?;

        let mut line = String::new();
        if io::stdin().read_line(&mut line)? == 0 {
            anyhow::bail!("No API key was entered");
        }
        let key = line.trim();
        if !key.is_empty() {
            return Ok(key.to_string());
        }
    }
}
