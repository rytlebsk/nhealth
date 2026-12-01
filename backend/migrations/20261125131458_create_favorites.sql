-- Add migration script here
CREATE TABLE comics (
  comic_id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  cover_path TEXT NOT NULL,
  page_count INTEGER NOT NULL,
  language TEXT NOT NULL,
  fetched_at INTEGER NOT NULL DEFAULT (unixepoch())
 ) STRICT;

CREATE TABLE favorites (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  comic_id INTEGER NOT NULL REFERENCES comics(comic_id),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (user_id, comic_id)
 ) STRICT;