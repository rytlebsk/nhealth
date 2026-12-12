use axum::{
    Json,
    extract::{Path, Query, State},
    response::IntoResponse,
};
use serde::{Deserialize, Serialize};

use crate::comic::ComicView;
use crate::error_handler::{ApiError, ErrorCode};
use crate::state::AppState;

// query parameters
#[derive(Serialize, Deserialize)]
pub struct ComicsQuery {
    page: Option<String>,
    per_page: Option<String>,
    tag: Option<String>,
    sort: Option<String>,
    query: Option<String>,
}

// return types

#[derive(Serialize, Deserialize)]
struct ComicList {
    items: Vec<ComicView>,
}

pub struct Event {}

impl Event {
    pub async fn get_comics(
        State(state): State<AppState>,
        Query(params): Query<ComicsQuery>,
    ) -> Result<impl IntoResponse, ApiError> {
        let page = Self::parse_u32(params.page, "Invalid page")?;
        let per_page = Self::parse_u32(params.per_page, "Invalid per_page")?;
        if page == 0 || per_page == 0 || per_page > 100 {
            return Err(ApiError::new(ErrorCode::InvalidParameter));
        }

        let tag_and_sort = match (params.tag, params.sort) {
            (Some(s_tag), Some(s_sort)) => {
                let tag = Self::parse_u32(Some(s_tag), "Invalid tag")?;
                Some((tag, s_sort))
            }
            (Some(s_tag), None) => {
                let tag = Self::parse_u32(Some(s_tag), "Invalid tag")?;
                Some((tag, "date".to_string()))
            }
            _ => None,
        };

        let client = &state.client;

        let result = match tag_and_sort {
            Some((tag, sort)) => client.get_comics_by_tag(page, per_page, tag, &sort).await?,
            None => client.get_comics(page, per_page).await?,
        };

        let cdn = &state.cdn().thumb;

        Ok(Json(ComicList {
            items: result.into_iter().map(|c| c.with_cdn(cdn)).collect(),
        })
        .into_response())
    }

    pub async fn get_comic_by_id(
        State(state): State<AppState>,
        Path(id): Path<String>,
    ) -> Result<impl IntoResponse, ApiError> {
        let id = Self::parse_u32(Some(id), "Invalid ID")?;

        let client = &state.client;

        let (comic, pages) = client.get_comic_by_id(id).await?;
        state.pages.lock().unwrap().insert(comic.id, pages); // cache the pages to state

        Ok(Json(comic.with_cdn(&state.cdn().thumb)).into_response())
    }

    pub async fn get_page(
        State(state): State<AppState>,
        Path((comic_id, page)): Path<(String, u32)>,
    ) -> Result<impl IntoResponse, ApiError> {
        let id = Self::parse_u32(Some(comic_id.clone()), "Invalid ID")?;

        let cdn = &state.cdn().image;

        let cached = {
            let cache = state.pages.lock().unwrap();
            if cache.contains(id) {
                Some(cache.get_page(id, page))
            } else {
                None
            }
        };

        match cached {
            // comic 在快取裡：有這頁就回傳，沒有就是超出範圍，不再遞迴
            Some(Some(p)) => Ok(Json(p.combine_cdn_url(cdn)).into_response()),
            Some(None) => Err(ApiError::new(ErrorCode::PageOutOfRange)),
            None => {
                let res = Self::get_comic_by_id(State(state.clone()), Path(comic_id.clone()))
                    .await
                    .into_response();
                if !res.status().is_success() {
                    return Ok(res);
                }
                Box::pin(Self::get_page(State(state), Path((comic_id.clone(), page)))).await
            }
        }
    }

    pub async fn search(
        State(state): State<AppState>,
        Query(params): Query<ComicsQuery>,
    ) -> Result<impl IntoResponse, ApiError> {
        let page = Self::parse_u32(params.page, "Invalid page")?;
        if page == 0 {
            return Err(ApiError::new(ErrorCode::InvalidParameter));
        }

        let query = match params.query {
            Some(s_query) => {
                let q = s_query.trim().to_string();
                if q.is_empty() {
                    return Err(ApiError::new(ErrorCode::InvalidParameter));
                } else {
                    q
                }
            }
            None => return Err(ApiError::new(ErrorCode::MissingParameter)),
        };

        let sort = match params.sort {
            Some(s_sort) => Some(s_sort),
            None => None,
        };

        let client = &state.client;

        let cdn = &state.cdn().thumb;

        let comics = client.search(page, &query, sort).await?;

        Ok(Json(ComicList {
            items: comics.into_iter().map(|c| c.with_cdn(cdn)).collect(),
        })
        .into_response())
    }

    // other transform or parse methods

    fn parse_u32(v: Option<String>, msg: &str) -> Result<u32, ApiError> {
        match v {
            Some(v) => v
                .parse::<u32>()
                .map_err(|_e| ApiError::new(ErrorCode::InvalidParameter).with_details(msg)),
            None => Err(ApiError::new(ErrorCode::MissingParameter)),
        }
    }
}
