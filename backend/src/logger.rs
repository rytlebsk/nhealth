use crate::auth::LocalOnly;
use axum::Json;
use axum::response::sse::{Event, KeepAlive, Sse};
use std::collections::VecDeque;
use std::fmt::Display;
use std::sync::{LazyLock, Mutex};
use time::OffsetDateTime;
use tokio::sync::broadcast;
use tokio_stream::{Stream, StreamExt, wrappers::BroadcastStream};
const MAX_LOGS: usize = 1000;

#[derive(serde::Serialize)]
pub struct LogList {
    pub items: Vec<Log>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum LogLevel {
    Error,
    Warn,
    Info,
    Debug,
}

#[derive(Clone, serde::Serialize)]
pub struct Log {
    pub id: u64,
    #[serde(with = "time::serde::timestamp::milliseconds")]
    pub time: OffsetDateTime,
    pub level: LogLevel,
    pub message: String,
}

pub struct Logger {
    inner: Mutex<Inner>,
    tx: tokio::sync::broadcast::Sender<Log>,
}
struct Inner {
    next_id: u64,
    logs: VecDeque<Log>,
}

impl Log {
    pub fn new(id: u64, level: LogLevel, message: String) -> Self {
        Self {
            id,
            time: OffsetDateTime::now_local().unwrap_or_else(|_| OffsetDateTime::now_utc()),
            level,
            message,
        }
    }
}

impl Logger {
    pub fn new() -> Self {
        let (tx, _) = broadcast::channel(100);
        Self {
            inner: Mutex::new(Inner {
                next_id: 0,
                logs: VecDeque::with_capacity(MAX_LOGS),
            }),
            tx,
        }
    }

    pub fn log(&self, level: LogLevel, message: String) {
        let mut inner = self.inner.lock().unwrap();
        let id = inner.next_id;
        inner.next_id += 1;
        let log = Log::new(id, level, message);
        println!("{log}");
        if inner.logs.len() >= MAX_LOGS {
            inner.logs.pop_front();
        }
        let _ = self.tx.send(log.clone());
        inner.logs.push_back(log);
    }

    pub fn snapshot(&self) -> Vec<Log> {
        let inner = self.inner.lock().unwrap();
        inner.logs.iter().cloned().collect()
    }

    pub fn snapshot_and_subscribe(&self) -> (Vec<Log>, broadcast::Receiver<Log>) {
        let inner = self.inner.lock().unwrap();
        let logs = inner.logs.iter().cloned().collect();
        let rx = self.tx.subscribe();
        (logs, rx)
    }

    //handlers

    pub async fn get_logs(_: LocalOnly) -> Json<LogList> {
        Json(LogList {
            items: LOGGER.snapshot(),
        })
    }

    pub async fn stream_logs(_: LocalOnly) -> Sse<impl Stream<Item = Result<Event, axum::Error>>> {
        let (logs, rx) = LOGGER.snapshot_and_subscribe();
        let stream = tokio_stream::iter(logs)
            .chain(BroadcastStream::new(rx).filter_map(|r| r.ok()))
            .map(|log| Event::default().json_data(log));
        Sse::new(stream).keep_alive(KeepAlive::default())
    }
}

impl Default for Logger {
    fn default() -> Self {
        Self::new()
    }
}

impl Display for Log {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(
            f,
            "{:02}:{:02}:{:02} {} {}",
            self.time.hour(),
            self.time.minute(),
            self.time.second(),
            self.level,
            self.message
        )
    }
}

impl Display for LogLevel {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            LogLevel::Error => write!(f, "[Error]"),
            LogLevel::Warn => write!(f, "[Warn]"),
            LogLevel::Info => write!(f, "[Info]"),
            LogLevel::Debug => write!(f, "[Debug]"),
        }
    }
}

pub static LOGGER: LazyLock<Logger> = LazyLock::new(Logger::new);

#[macro_export]
macro_rules! info { ($($arg:tt)*) => { $crate::logger::LOGGER.log($crate::logger::LogLevel::Info, format!($($arg)*)) } }
#[macro_export]
macro_rules! warn { ($($arg:tt)*) => { $crate::logger::LOGGER.log($crate::logger::LogLevel::Warn, format!($($arg)*)) } }
#[macro_export]
macro_rules! error { ($($arg:tt)*) => { $crate::logger::LOGGER.log($crate::logger::LogLevel::Error, format!($($arg)*)) } }
#[macro_export]
macro_rules! debug { ($($arg:tt)*) => { $crate::logger::LOGGER.log($crate::logger::LogLevel::Debug, format!($($arg)*)) } }
