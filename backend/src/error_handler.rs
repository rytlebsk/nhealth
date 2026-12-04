use crate::api_client::UpstreamError;
use crate::config;
use axum::{
    Json,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use reqwest::{header, header::HeaderValue};
use serde::Serialize;

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ErrorCode {
    InvalidParameter,
    MissingParameter,
    Unauthorized,
    Forbidden,
    RouteNotFound,
    MethodNotAllowed,
    RateLimited,
    InternalError,
    UpstreamError,
    ServiceUnavailable,
    UpstreamTimeout,
    ComicNotFound,
    PageOutOfRange,
    CdnUnavailable,
    UserRequired,
    InvalidUser,
    UsernameTaken,
    InvalidCredentials,
}

impl ErrorCode {
    pub fn status(self) -> StatusCode {
        match self {
            Self::InvalidParameter => StatusCode::BAD_REQUEST,
            Self::MissingParameter => StatusCode::BAD_REQUEST,
            Self::Unauthorized => StatusCode::UNAUTHORIZED,
            Self::Forbidden => StatusCode::FORBIDDEN,
            Self::RouteNotFound => StatusCode::NOT_FOUND,
            Self::MethodNotAllowed => StatusCode::METHOD_NOT_ALLOWED,
            Self::RateLimited => StatusCode::TOO_MANY_REQUESTS,
            Self::InternalError => StatusCode::INTERNAL_SERVER_ERROR,
            Self::UpstreamError => StatusCode::BAD_GATEWAY,
            Self::ServiceUnavailable => StatusCode::SERVICE_UNAVAILABLE,
            Self::UpstreamTimeout => StatusCode::GATEWAY_TIMEOUT,
            Self::ComicNotFound => StatusCode::NOT_FOUND,
            Self::PageOutOfRange => StatusCode::NOT_FOUND,
            Self::CdnUnavailable => StatusCode::SERVICE_UNAVAILABLE,
            Self::UserRequired => StatusCode::BAD_REQUEST,
            Self::InvalidUser => StatusCode::BAD_REQUEST,
            Self::UsernameTaken => StatusCode::CONFLICT,
            Self::InvalidCredentials => StatusCode::UNAUTHORIZED,
        }
    }

    pub fn message(self) -> &'static str {
        match self {
            Self::InvalidParameter => "Invalid parameter format",
            Self::MissingParameter => "A required parameter is missing",
            Self::Unauthorized => "Please log in and try again",
            Self::Forbidden => "You don't have permission to do this",
            Self::RouteNotFound => "This API does not exist",
            Self::MethodNotAllowed => "This operation is not supported",
            Self::RateLimited => "Too many requests, please try again later",
            Self::InternalError => "Server error, please try again later",
            Self::UpstreamError => "The comic source is temporarily unavailable, please try again later",
            Self::ServiceUnavailable => "The service is temporarily unavailable, please try again later",
            Self::UpstreamTimeout => "The comic source timed out, please try again later",
            Self::ComicNotFound => "Comic not found, please go back to the home page and pick another one",
            Self::PageOutOfRange => "This page does not exist",
            Self::CdnUnavailable => "The image server is temporarily unavailable, please try again later",
            Self::UserRequired => "Please set a user name in the reader settings first",
            Self::InvalidUser => "Invalid user name format",
            Self::UsernameTaken => "This username is already taken",
            Self::InvalidCredentials => "Incorrect username or password",
        }
    }
}

#[derive(Debug)]
pub struct ApiError {
    code: ErrorCode,
    message: String,
    details: Option<String>,
    retry_after: Option<u32>,
}

#[derive(Serialize)]
struct ErrorBody {
    error: ErrorInfo,
}

#[derive(Serialize)]
struct ErrorInfo {
    code: ErrorCode,
    message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    details: Option<String>,
}

impl ApiError {
    pub fn new(code: ErrorCode) -> Self {
        let retry_after = matches!(
            code.status(),
            StatusCode::TOO_MANY_REQUESTS | StatusCode::SERVICE_UNAVAILABLE
        )
        .then_some(config::settings().default_retry_after_secs);
        Self {
            code,
            message: code.message().to_string(),
            details: None,
            retry_after,
        }
    }

    pub fn with_retry_after(mut self, retry_after: u32) -> Self {
        self.retry_after = retry_after.into();
        self
    }

    pub fn with_details(mut self, details: &str) -> Self {
        self.details = details.to_string().into();
        self
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let body = ErrorBody {
            error: ErrorInfo {
                code: self.code,
                message: self.message,
                details: self.details,
            },
        };
        let mut res = (self.code.status(), Json(body)).into_response();
        if let Some(seconds) = self.retry_after {
            res.headers_mut()
                .insert(header::RETRY_AFTER, HeaderValue::from(seconds));
        }
        res
    }
}

impl From<UpstreamError> for ApiError {
    fn from(err: UpstreamError) -> Self {
        crate::warn!("Upstream error: {err:?}");
        match err {
            UpstreamError::NotFound => Self::new(ErrorCode::ComicNotFound),
            UpstreamError::RateLimited { retry_after } => Self::new(ErrorCode::ServiceUnavailable)
                .with_retry_after(retry_after.unwrap_or(config::settings().default_retry_after_secs)),
            UpstreamError::NoServerAvailable => Self::new(ErrorCode::CdnUnavailable),
            UpstreamError::Timeout => Self::new(ErrorCode::UpstreamTimeout),
            UpstreamError::Status(_) => Self::new(ErrorCode::UpstreamError),
            UpstreamError::Network(_) => Self::new(ErrorCode::UpstreamError),
            UpstreamError::Decode(_) => Self::new(ErrorCode::UpstreamError),
        }
    }
}
