use std::net::SocketAddr;

use crate::config;
use crate::error_handler::{ApiError, ErrorCode};
use crate::state::AppState;
use argon2::password_hash::{PasswordVerifier, phc::PasswordHash};
use argon2::{Argon2, PasswordHasher};
use axum::Json;
use axum::extract::State;
use axum::extract::{ConnectInfo, FromRequestParts};
use axum::http::request::Parts;
use axum::response::IntoResponse;
use axum_extra::extract::cookie::{Cookie, CookieJar, SameSite};
use serde::{Deserialize, Serialize};

pub struct Auth {}

#[derive(Deserialize)]
pub struct Credentials {
    username: String,
    password: String,
}

#[derive(Serialize)]
pub struct CurrentUser {
    pub id: i64,
    pub username: String,
}

#[derive(Deserialize)]
pub struct LocalOnly {}

impl Auth {
    pub async fn register(
        State(state): State<AppState>,
        Json(body): Json<Credentials>,
    ) -> Result<impl IntoResponse, ApiError> {
        if !(1..=32).contains(&body.username.chars().count()) || body.password.len() < 8 {
            return Err(ApiError::new(ErrorCode::InvalidParameter));
        }

        let hash = Self::compute_hash(body.password).await?;

        match sqlx::query("INSERT INTO users (username, password_hash) VALUES (?, ?)")
            .bind(&body.username)
            .bind(&hash)
            .execute(&state.db)
            .await
        {
            Ok(_) => Ok(axum::response::IntoResponse::into_response(
                axum::http::StatusCode::CREATED,
            )),
            Err(sqlx::Error::Database(e)) if e.is_unique_violation() => {
                Err(ApiError::new(ErrorCode::UsernameTaken))
            }
            Err(_) => Err(ApiError::new(ErrorCode::InternalError)),
        }
    }

    pub async fn login(
        State(state): State<AppState>,
        jar: CookieJar,
        Json(body): Json<Credentials>,
    ) -> Result<impl IntoResponse, ApiError> {
        let found = match sqlx::query_as::<_, (i64, String)>(
            "SELECT id, password_hash FROM users WHERE username = ?",
        )
        .bind(&body.username)
        .fetch_optional(&state.db)
        .await
        {
            Ok(Some(row)) => row,
            Ok(None) => return Err(ApiError::new(ErrorCode::InvalidCredentials)),
            Err(_) => return Err(ApiError::new(ErrorCode::InternalError)),
        };

        let parsed = match PasswordHash::new(found.1.as_str()) {
            Ok(hash) => hash,
            Err(_) => return Err(ApiError::new(ErrorCode::InternalError)),
        };

        match tokio::task::spawn_blocking(move || {
            Argon2::default()
                .verify_password(body.password.as_bytes(), &parsed)
                .is_ok()
        })
        .await
        {
            Ok(true) => (),
            Ok(false) => return Err(ApiError::new(ErrorCode::InvalidCredentials)),
            Err(_) => return Err(ApiError::new(ErrorCode::InternalError)),
        };

        let mut buf = [0u8; 32];
        if let Err(_) = getrandom::fill(&mut buf) {
            return Err(ApiError::new(ErrorCode::InternalError));
        };
        let token = buf.iter().map(|b| format!("{b:02x}")).collect::<String>();

        match sqlx::query(
            "INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, unixepoch() + ?)",
        )
        .bind(token.clone())
        .bind(found.0)
        .bind(config::settings().session_days * 24 * 60 * 60)
        .execute(&state.db)
        .await
        {
            Ok(_) => (),
            Err(_) => return Err(ApiError::new(ErrorCode::InternalError)),
        };

        match sqlx::query("DELETE FROM sessions WHERE expires_at <= unixepoch()")
            .execute(&state.db)
            .await
        {
            Ok(_) => (),
            Err(_) => return Err(ApiError::new(ErrorCode::InternalError)),
        }

        let cookie = Cookie::build(("session", token))
            .http_only(true)
            .same_site(SameSite::Lax)
            .path("/")
            .max_age(time::Duration::days(config::settings().session_days));

        Ok((jar.add(cookie), axum::http::StatusCode::NO_CONTENT))
    }

    pub async fn logout(
        State(state): State<AppState>,
        jar: CookieJar,
    ) -> Result<impl IntoResponse, ApiError> {
        if let Some(cookie) = jar.get("session") {
            match sqlx::query("DELETE FROM sessions WHERE id = ?")
                .bind(cookie.value())
                .execute(&state.db)
                .await
            {
                Ok(_) => (),
                Err(_) => return Err(ApiError::new(ErrorCode::InternalError)),
            }
        }

        Ok((
            jar.remove(Cookie::build("session").path("/")),
            axum::http::StatusCode::NO_CONTENT,
        ))
    }

    pub async fn me(user: CurrentUser) -> Json<CurrentUser> {
        Json(user)
    }

    async fn compute_hash(password: String) -> Result<String, ApiError> {
        match tokio::task::spawn_blocking(move || {
            Argon2::default().hash_password(password.as_bytes())
        })
        .await
        {
            Ok(Ok(hash)) => Ok(hash.to_string()),
            Ok(Err(_)) | Err(_) => return Err(ApiError::new(ErrorCode::InternalError)),
        }
    }
}

impl FromRequestParts<AppState> for CurrentUser {
    type Rejection = ApiError;
    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let jar = CookieJar::from_headers(&parts.headers);

        let cookie = match jar.get("session") {
            Some(cookie) => cookie,
            None => return Err(ApiError::new(ErrorCode::Unauthorized)),
        };

        match sqlx::query_as::<_, (i64, String)>(
            "SELECT users.id, users.username FROM sessions JOIN users ON users.id = sessions.user_id WHERE sessions.id = ? AND sessions.expires_at > unixepoch()",
        )
        .bind(cookie.value())
        .fetch_optional(&state.db)
        .await
        {
            Ok(Some((id, username))) => Ok(CurrentUser { id, username }),
            Ok(None) => Err(ApiError::new(ErrorCode::Unauthorized)),
            Err(_) => Err(ApiError::new(ErrorCode::InternalError)),
        }
    }
}

impl FromRequestParts<AppState> for LocalOnly {
    type Rejection = ApiError;
    async fn from_request_parts(
        parts: &mut Parts,
        _state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let src = parts.extensions.get::<ConnectInfo<SocketAddr>>();

        match src {
            Some(ConnectInfo(addr)) => {
                if addr.ip().is_loopback() {
                    Ok(LocalOnly {})
                } else {
                    Err(ApiError::new(ErrorCode::Forbidden))
                }
            }
            _ => Err(ApiError::new(ErrorCode::InternalError)),
        }
    }
}
