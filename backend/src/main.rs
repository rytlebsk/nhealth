use crate::api_client::UpstreamError;
use crate::auth::Auth;
use crate::config::Config;
use crate::event::Event;
use crate::favorite::Favorite;
use crate::logger::Logger;
use crate::state::AppState;
use anyhow::Context;
use axum::{
    Router,
    routing::{get, post},
};
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePool};
use std::net::Ipv4Addr;
use std::net::SocketAddr;
use std::path::Path;

#[tokio::main]
async fn main() {
    // 雙擊執行時，出錯視窗會馬上關掉；先停下來讓使用者看得到錯誤
    if let Err(e) = run().await {
        eprintln!("\nFailed to start: {e:#}");
        eprintln!("Press Enter to close this window");
        let _ = std::io::stdin().read_line(&mut String::new());
        std::process::exit(1);
    }
}

async fn run() -> anyhow::Result<()> {
    let dir = config::data_dir()?;
    println!("Data folder: {}", dir.display());

    let mut config = config::load(&dir)?;
    // 把沒寫的欄位補上預設值寫回去，使用者打開 config.json 就看得到有哪些設定可以改
    config::save(&dir, &config)?;
    config::init_settings(config.settings.clone());

    let db = open_db(&dir).await?;
    let state = connect_upstream(&dir, &mut config, db).await?;

    let app = Router::new()
        .route("/api/comics", get(Event::get_comics))
        // axum 0.8 的路徑參數使用 {id}，舊的 :id 寫法會在啟動時 panic
        .route("/api/comics/{id}", get(Event::get_comic_by_id))
        .route("/api/comics/{id}/pages/{page}", get(Event::get_page))
        .route("/api/search", get(Event::search))
        .route("/api/auth/register", post(Auth::register))
        .route("/api/auth/login", post(Auth::login))
        .route("/api/auth/logout", post(Auth::logout))
        .route("/api/me", get(Auth::me))
        .route(
            "/api/comics/{id}/favorite",
            get(Favorite::get_favorite)
                .put(Favorite::set_favorite)
                .delete(Favorite::set_favorite),
        )
        .route("/api/me/favorites", get(Favorite::get_my_favorites))
        .route("/api/logs", get(Logger::get_logs))
        .route("/api/logs/stream", get(Logger::stream_logs))
        .fallback(web::static_file)
        .with_state(state);

    let settings = config::settings();
    let port = match std::env::var("PORT") {
        Ok(port) => port
            .parse::<u16>()
            .context("PORT must be a number from 0 to 65535")?,
        Err(_) => settings.port,
    };

    // 0.0.0.0：接受區網上其他裝置的連線；127.0.0.1：只有這台電腦能連
    let host = if settings.lan {
        Ipv4Addr::UNSPECIFIED
    } else {
        Ipv4Addr::LOCALHOST
    };
    let listener = tokio::net::TcpListener::bind((host, port))
        .await
        .with_context(|| {
            format!("Cannot use port {port}; another nhealth may already be running")
        })?;

    println!("\nnhealth is running");
    println!("  Local: http://127.0.0.1:{port}");
    if settings.lan {
        print_lan_urls(port);
    } else {
        println!("  LAN:   disabled (lan is false in config.json)");
    }
    println!("Close this window to stop the server\n");

    axum::serve(
        listener,
        app.into_make_service_with_connect_info::<SocketAddr>(),
    )
    .await?;
    Ok(())
}

/// 列出所有私人網段（192.168.x.x、10.x.x.x、172.16–31.x.x）的 IPv4。
/// 一台電腦可能同時有 Wi-Fi、有線、VPN 好幾張網卡，只挑一個容易挑錯，所以全部印出來
fn print_lan_urls(port: u16) {
    let Ok(interfaces) = local_ip_address::list_afinet_netifas() else {
        println!("  LAN:   no network adapter found on this computer");
        return;
    };

    let mut found = false;
    for (name, ip) in interfaces {
        let std::net::IpAddr::V4(ip) = ip else {
            continue;
        };
        if ip.is_private() {
            println!("  LAN:   http://{ip}:{port} ({name})");
            found = true;
        }
    }
    if !found {
        println!("  LAN:   no LAN address found; this computer may not be on your home network");
    }
}

async fn open_db(dir: &Path) -> anyhow::Result<SqlitePool> {
    let opts = SqliteConnectOptions::new()
        .filename(dir.join("nhealth.db"))
        .create_if_missing(true)
        .journal_mode(SqliteJournalMode::Wal);

    let db = SqlitePool::connect_with(opts)
        .await
        .context("Cannot open the database")?;
    sqlx::migrate!()
        .run(&db)
        .await
        .context("Database upgrade failed")?;
    Ok(db)
}

/// 讀取已存的 API key，沒有就詢問；key 被上游拒絕時重新詢問，確認可用才存檔
async fn connect_upstream(
    dir: &Path,
    config: &mut Config,
    db: SqlitePool,
) -> anyhow::Result<AppState> {
    loop {
        let from_file = !config.api_key.is_empty();
        let api_key = if from_file {
            config.api_key.clone()
        } else {
            config::ask_api_key()?
        };

        let result = async {
            let state = AppState::new(&api_key, db.clone()).await?;
            // 隨便拿一筆資料，確認連得上；上游若拒絕這個 key（401 / 403）就重新詢問
            state.client.get_comics(1, 1).await?;
            anyhow::Ok(state)
        }
        .await;

        match result {
            Ok(state) => {
                if !from_file {
                    config.api_key = api_key;
                    config::save(dir, config)?;
                    println!("API key saved");
                }
                return Ok(state);
            }
            Err(e) if is_rejected_key(&e) => {
                config.api_key.clear();
                println!("API key was rejected, please enter it again");
            }
            Err(e) => return Err(e).context("Cannot reach the comic source"),
        }
    }
}

/// 上游回 401 / 403 代表 key 不對；其他錯誤（斷網、逾時）不是 key 的問題
fn is_rejected_key(e: &anyhow::Error) -> bool {
    matches!(
        e.downcast_ref::<UpstreamError>(),
        Some(UpstreamError::Status(401 | 403))
    )
}

mod api_client;
mod auth;
mod comic;
mod config;
mod error_handler;
mod event;
mod favorite;
mod logger;
mod state;
mod web;
