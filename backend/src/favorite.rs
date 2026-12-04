use crate::comic::{ComicView, Page};
use crate::config;
use crate::error_handler::{ApiError, ErrorCode};
use crate::{auth::CurrentUser, state::AppState};
use axum::Json;
use axum::extract::{Path, State};
use axum::response::IntoResponse;
use serde::{Deserialize, Serialize};
use std::sync::Arc;
use tokio::sync::Semaphore;
use tokio::task::JoinSet;

#[derive(Serialize)]
struct FavoriteResponse {
    favorite: bool,
}

#[derive(Serialize, Deserialize)]
struct ComicList {
    items: Vec<ComicView>,
}

#[derive(sqlx::FromRow)]
struct ComicRow {
    comic_id: i64,
    title: String,
    cover_path: String,
    page_count: i64,
    language: String,
    stale: bool,
}

impl ComicRow {
    fn to_view(&self) -> ComicView {
        let mut comic_view = ComicView::default();
        comic_view.id = self.comic_id as u32;
        comic_view.title = self.title.clone();
        comic_view.cover = Page {
            src: self.cover_path.clone(),
            alt: String::from("Cover"),
        };
        comic_view.page_count = self.page_count as u32;
        comic_view.language = self.language.clone();
        comic_view
    }
}

pub struct Favorite {}

impl Favorite {
    pub async fn get_favorite(
        user: CurrentUser,
        State(state): State<AppState>,
        Path(comic_id): Path<String>,
    ) -> Result<impl IntoResponse, ApiError> {
        let id = Self::parse_u32(Some(comic_id.clone()), "Invalid ID")?;

        match sqlx::query("SELECT * FROM favorites WHERE user_id = ? AND comic_id = ?")
            .bind(user.id)
            .bind(id)
            .fetch_optional(&state.db)
            .await
        {
            Ok(r) => Ok(Json(FavoriteResponse {
                favorite: r.is_some(),
            })),
            Err(_) => Err(ApiError::new(ErrorCode::InternalError)),
        }
    }

    pub async fn set_favorite(
        user: CurrentUser,
        method: axum::http::Method,
        State(state): State<AppState>,
        Path(comic_id): Path<String>,
    ) -> Result<impl IntoResponse, ApiError> {
        let id = Self::parse_u32(Some(comic_id), "Invalid ID")?;

        if method == axum::http::Method::DELETE {
            match sqlx::query("DELETE FROM favorites WHERE user_id = ? AND comic_id = ?")
                .bind(user.id)
                .bind(id)
                .execute(&state.db)
                .await
            {
                Ok(_) => Ok(Json(FavoriteResponse { favorite: false })),
                Err(_) => Err(ApiError::new(ErrorCode::InternalError)),
            }
        } else {
            let comic = state.client.get_comic_by_id(id).await?;

            Self::upsert_comic(&state.db, &comic.0).await?;

            match sqlx::query(
                "INSERT INTO favorites (user_id, comic_id) VALUES (?, ?) ON CONFLICT DO NOTHING",
            )
            .bind(user.id)
            .bind(comic.0.id)
            .execute(&state.db)
            .await
            {
                Ok(_) => Ok(Json(FavoriteResponse { favorite: true })),
                Err(_) => Err(ApiError::new(ErrorCode::InternalError)),
            }
        }
    }

    pub async fn get_my_favorites(
        user: CurrentUser,
        State(state): State<AppState>,
    ) -> Result<impl IntoResponse, ApiError> {
        let cdn = &state.cdn().thumb;

        match sqlx::query_as::<_, ComicRow>(
            "SELECT comics.comic_id, comics.title, comics.cover_path, comics.page_count, comics.language, comics.fetched_at <= unixepoch() - ? AS stale
                FROM favorites JOIN comics ON comics.comic_id = favorites.comic_id
                WHERE favorites.user_id = ? ORDER BY favorites.created_at DESC")
        .bind(config::settings().favorite_snapshot_days * 24 * 60 * 60)
        .bind(user.id)
        .fetch_all(&state.db)
        .await {
            Ok(comics) => Ok({
                let stales = comics.iter().filter(|c| c.stale).map(|c| c.comic_id as u32).collect::<Vec<u32>>();
                if !stales.is_empty() {
                    tokio::spawn(Self::background_favorite_fetch(state, stales));
                }
                Json(ComicList{items: comics.into_iter().map(|c| c.to_view().with_cdn(cdn)).collect()})
            }),
            Err(_) => Err(ApiError::new(ErrorCode::InternalError)),
        }
    }

    async fn background_favorite_fetch(state: AppState, comic_id_list: Vec<u32>) {
        let sem = Arc::new(Semaphore::new(config::settings().favorite_refresh_concurrency));
        let mut set = JoinSet::new();
        for id in comic_id_list {
            let (state, sem) = (state.clone(), sem.clone());
            set.spawn(async move {
                let Ok(_permit) = sem.acquire_owned().await else {
                    return Err(id);
                };
                let (comic, _) = state.client.get_comic_by_id(id).await.map_err(|_| id)?;
                Self::upsert_comic(&state.db, &comic)
                    .await
                    .map_err(|_| id)?;
                Ok(())
            });
        }
        let mut failed = Vec::new();
        while let Some(res) = set.join_next().await {
            match res {
                Ok(Err(id)) => failed.push(id),
                Err(e) => crate::error!("Favorite refresh task panicked: {e}"),
                Ok(Ok(())) => {}
            }
        }
        if !failed.is_empty() {
            crate::warn!("Favorite refresh failed for comics: {failed:?}");
        }
    }

    async fn upsert_comic(
        db: &sqlx::Pool<sqlx::Sqlite>,
        comic: &ComicView,
    ) -> Result<(), ApiError> {
        match sqlx::query(
            "INSERT INTO comics (comic_id, title, cover_path, page_count, language) VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(comic_id) DO UPDATE 
                SET 
                title = excluded.title, 
                cover_path = excluded.cover_path, 
                page_count = excluded.page_count,
                language = excluded.language,
                fetched_at = unixepoch()")
        .bind(comic.id)
        .bind(&comic.title)
        .bind(&comic.cover.src)
        .bind(comic.page_count)
        .bind(&comic.language)
        .execute(db)
        .await
        {
            Ok(_) => Ok(()),
            Err(_) => Err(ApiError::new(ErrorCode::InternalError)),
        }
    }

    fn parse_u32(v: Option<String>, msg: &str) -> Result<u32, ApiError> {
        match v {
            Some(v) => v
                .parse::<u32>()
                .map_err(|_e| ApiError::new(ErrorCode::InvalidParameter).with_details(msg)),
            None => Err(ApiError::new(ErrorCode::MissingParameter)),
        }
    }
}
