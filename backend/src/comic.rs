use serde::{Deserialize, Serialize};

#[derive(Clone, Serialize, Deserialize, Default)]
pub struct Page {
    pub src: String,
    pub alt: String,
}

#[derive(Serialize, Deserialize)]
struct Tag {
    id: u32,
    t_type: String,
    name: String,
    url: String,
    count: u32,
}

#[derive(Serialize, Deserialize, Default)]
pub struct ComicView {
    pub id: u32,
    pub title: String,
    chapter: String,
    chapter_title: String,
    author: String,
    description: String,
    tags: Vec<Tag>,
    pub cover: Page,
    // 不再回傳所有頁面；圖片由 /api/comics/{id}/pages/{page} 逐頁提供
    pub page_count: u32,
    pub language: String,
}

// ---- 上游 API 的原始格式：只列需要的欄位，其他欄位 serde 會自動忽略 ----

#[derive(Deserialize)]
struct RawList {
    result: Vec<RawSummary>,
}

#[derive(Deserialize)]
struct RawSummary {
    id: u32,
    english_title: String,
    thumbnail: String,
    num_pages: u32,
    tag_ids: Vec<u32>,
}

#[derive(Deserialize)]
struct RawComic {
    id: u32,
    title: RawTitle,
    cover: RawPath,
    num_pages: u32,
    tags: Vec<RawTag>,
    pages: Vec<RawPage>,
}

#[derive(Deserialize)]
struct RawTitle {
    english: String,
}

#[derive(Deserialize)]
struct RawPath {
    path: String,
}

#[derive(Deserialize, Clone)]
struct RawTag {
    id: u32,
    #[serde(rename = "type")] // type 是 Rust 關鍵字
    t_type: String,
    name: String,
    url: String,
    count: u32,
}

#[derive(Deserialize)]
struct RawPage {
    path: String,
    number: u32,
}

#[derive(Deserialize)]
struct RawSinglePage {
    path: String,
    alt: String,
}

impl From<RawTag> for Tag {
    fn from(t: RawTag) -> Self {
        Tag {
            id: t.id,
            t_type: t.t_type,
            name: t.name,
            url: t.url,
            count: t.count,
        }
    }
}

pub struct ComicConverter;

impl ComicConverter {
    pub fn transform_comics(payload: String) -> Result<Vec<ComicView>, serde_json::Error> {
        let raw: RawList = serde_json::from_str(&payload)?;

        Ok(raw
            .result
            .into_iter()
            .map(|r| ComicView {
                id: r.id,
                cover: Page {
                    src: r.thumbnail,
                    alt: r.english_title.clone(),
                },
                title: r.english_title,
                chapter: String::new(),
                chapter_title: String::new(),
                author: String::new(),
                description: String::new(),
                tags: Vec::new(),
                page_count: r.num_pages,
                language: ComicConverter::find_language(r.tag_ids),
            })
            .collect())
    }

    pub fn transform_comic(payload: String) -> Result<(ComicView, Vec<Page>), serde_json::Error> {
        let raw: RawComic = serde_json::from_str(&payload)?;

        let pages = raw
            .pages
            .into_iter()
            .map(|p| Page {
                src: p.path,
                alt: p.number.to_string(),
            })
            .collect();

        let view = ComicView {
            id: raw.id,
            title: raw.title.english,
            chapter: String::new(),
            chapter_title: String::new(),
            author: String::new(),
            description: String::new(),
            tags: raw.tags.clone().into_iter().map(Tag::from).collect(),
            cover: Page {
                src: raw.cover.path,
                alt: "Cover".to_string(),
            },
            page_count: raw.num_pages,
            language: ComicConverter::find_language(
                raw.tags.clone().iter().map(|t| t.id).collect(),
            ),
        };

        Ok((view, pages))
    }

    fn find_language(tag_ids: Vec<u32>) -> String {
        for id in tag_ids {
            match id {
                6346 => return "japanese".to_string(),
                12227 => return "english".to_string(),
                29963 => return "chinese".to_string(),
                145695 => return "ukrainian".to_string(),
                160067 => return "hebrew".to_string(),
                141693 => return "arabic".to_string(),
                _ => {}
            }
        }
        "unknown".to_string()
    }
}

impl Page {
    pub fn combine_cdn_url(&self, cdn: &str) -> Page {
        Page {
            src: format!("{}/{}", cdn, self.src),
            alt: self.alt.clone(),
        }
    }
}

impl ComicView {
    pub fn with_cdn(self, cdn: &str) -> Self {
        Self {
            cover: self.cover.combine_cdn_url(cdn),
            ..self
        }
    }
}
