English | [繁體中文](README.zh-TW.md) | [简体中文](README.zh-CN.md)

# nHealth Comic Server

A comic reading server you run on your own home computer. It talks to a comic source API so every phone, tablet and computer in your home can read comics through the same web interface.

## Core features

Status: ✅ implemented　⬜ not yet implemented

### One-hand interface

| Status | Feature |
|---|---|
| ✅ | The reader shows only the comic and one control bar, with every button on one side |
| ✅ | Switch between left and right hand with one tap |
| ✅ | Keyboard shortcuts: arrow keys / Space to turn pages, Home for comic details, End for the last page, G for page overview, F to favorite, H to switch hands, B for safe mode |
| ✅ | Dark mode, five accent colors, and a safe mode that blurs images |

### Local caching and faster loading

| Status | Feature | Details |
|---|---|---|
| ✅ | Page list cache | When a comic is opened, the image URL of every page is kept in memory (up to `max_cached_comics` comics), so turning pages does not ask the comic source again |
| ✅ | Fastest image server | Connects to every image server at once, uses whichever answers first, and re-measures every `cdn_cache_minutes` minutes |
| ✅ | Favorites snapshot | Comic info for favorites is stored in the database, so the favorites page returns at once; stale entries are refreshed in the background |
| ✅ | Next-page preloading | Once the current page is shown, the browser downloads the next page's image ahead of time |
| ⬜ | Images saved locally | nhealth downloads images and stores them on disk, so other devices at home don't download the same comic again. Today each device's browser downloads images straight from the image server |
| ⬜ | Cache survives restarts | Today the page list cache lives only in memory and is cleared when the server stops |

## Also

- **One exe**: the web frontend and the database are built in. Nothing else to install.
- **Shared over your LAN**: any device on the same Wi-Fi can connect.
- **Separate accounts**: everyone has their own favorites. Reading progress stays in each person's browser.

## Usage

1. Double-click `nhealth.exe`.
2. On first launch, type the comic source's API key into the window. (If you don't have a key yet, request one ("nhk...") on the official nhentai website.)
3. The window prints the addresses:

   ```
   nhealth is running
     Local: http://127.0.0.1:8089
     LAN:   http://192.168.0.83:8089 (Ethernet)
   Close this window to stop the server
   ```

   - `Local` is for this computer.
   - `LAN` is for phones and other computers. If the computer has several network adapters, every one is listed. Pick the one on the same network as your phone, usually `192.168.x.x`.

4. Open the page, register an account, and start reading.
5. Close the window to stop the server.

The web interface is currently in Traditional Chinese.

On first launch, Windows Firewall may ask whether to allow the connection. Tick **Private networks** so devices on your LAN can reach it.

## Configuration

Everything is stored in `%APPDATA%\nhealth\`:

| File | Contents |
|---|---|
| `config.json` | API key and startup settings |
| `nhealth.db` (plus `-wal` and `-shm`) | Accounts, login sessions, favorites |

To back up, stop the server and copy the whole folder.

### config.json

On every launch, missing fields are filled in with defaults and written back. Open the file to see every setting you can change. Changes take effect after a **restart**.

```json
{
  "api_key": "…",
  "port": 8089,
  "lan": true,
  "session_days": 30,
  "favorite_snapshot_days": 7,
  "favorite_refresh_concurrency": 5,
  "cdn_cache_minutes": 15,
  "max_cached_comics": 100,
  "upstream_timeout_secs": 10,
  "cdn_connect_timeout_secs": 3,
  "default_retry_after_secs": 30
}
```

| Field | Default | Meaning |
|---|---|---|
| `api_key` | — | API key for the comic source. Set it to `""` or delete the line to be asked again on the next launch |
| `port` | 8089 | Port to listen on. The `PORT` environment variable takes priority |
| `lan` | `true` | `true`: devices on the LAN can connect. `false`: only this computer can |
| `session_days` | 30 | Days a login stays valid |
| `favorite_snapshot_days` | 7 | Comic info in the favorites list is refreshed in the background once it is older than this many days |
| `favorite_refresh_concurrency` | 5 | Maximum parallel requests when refreshing favorites |
| `cdn_cache_minutes` | 15 | Minutes between re-measuring the fastest image server |
| `max_cached_comics` | 100 | Maximum number of comics whose page lists are cached in memory |
| `upstream_timeout_secs` | 10 | Seconds before a request to the comic source times out |
| `cdn_connect_timeout_secs` | 3 | Seconds before giving up on an image server while measuring speed |
| `default_retry_after_secs` | 30 | Default seconds the frontend is told to wait before retrying |

- If `config.json` is malformed, or a field that must be positive is 0, the server shows an error and stops. It never overwrites your file with defaults.
- To change the port for one run with the `PORT` environment variable:
  ```powershell
  $env:PORT=8090; .\nhealth.exe
  ```

## Security

The server is designed for a home LAN and makes two trade-offs you should know about:

- **Open registration**: anyone who can reach the server, guests included, can create an account. All accounts are equal; there is no admin.
- **Plain HTTP**: passwords travel across the LAN unencrypted.

So **do not expose the port to the internet**. If only you use it on this computer, set `lan` to `false`.

Other protections:

- Passwords are stored as argon2 hashes.
- Login state lives in an `HttpOnly`, `SameSite=Lax` cookie. Logging out invalidates the session on the server immediately.
- The API key stays in this computer's `config.json` and is never sent to the frontend.

## Building from source

You need [Rust](https://rustup.rs/) (stable). On Windows, use the MSVC toolchain.

1. Put the comic source's URLs in `backend/.env`. They are baked into the exe at build time:
   ```
   RESOURCE_URL=https://…/
   POSTFIX=api/…/
   ```
   This file is git-ignored. Environment variables with the same names also work.
2. Build:
   ```powershell
   cd backend
   cargo build --release
   ```
3. The result is `backend/target/release/nhealth.exe`. The frontend and the database migrations are embedded, and the C runtime is statically linked, so this single file is all you need to hand to someone else.

## Development

```powershell
cd backend
cargo run
```

- `cargo run` keeps its data in `backend/dev-data/`, separate from the real `%APPDATA%\nhealth\`. This is set by `[env]` in `backend/.cargo/config.toml`.
- Debug builds read frontend files straight from `frontend/dist`. After a frontend change, just refresh the browser. Only backend changes need a new `cargo run`.
- Frontend tests:
  ```powershell
  cd frontend
  npm test
  ```
  No `npm install` needed; they use Node's built-in test runner.
- To change the database schema, **add** a new migration file in `backend/migrations/`. Never edit one that has already shipped, or existing users will see `Database upgrade failed` at startup.

## Project layout

```
backend/                 Rust (axum + sqlx + SQLite)
  src/main.rs            Startup, routes, port binding
  src/config.rs          Data folder, config.json, API key prompt
  src/web.rs             Embeds frontend/dist into the exe and serves it
  src/api_client.rs      Comic source API client, fastest image server
  src/event.rs           Comic list, comic detail, single-page APIs
  src/auth.rs            Register, login, logout, sessions
  src/favorite.rs        Favorites and favorites-list snapshots
  src/state.rs           Shared state, page cache, CDN cache
  src/error_handler.rs   Uniform JSON error responses
  migrations/            Database schema
  build.rs               Reads the upstream URLs from .env at build time
frontend/                Plain HTML / CSS / ES modules, no build step
  dist/                  The web app (embedded into the exe)
  tests/                 node --test tests
  docs/api-errors.md     Error response spec
```

## Not yet implemented

- Saving images locally and keeping the cache across restarts (see [Local caching and faster loading](#local-caching-and-faster-loading))
- A server log page reachable only from this computer
- Opening the browser automatically on launch
- Falling back to another port when the port is taken (currently it shows an error and stops)

## Contributing

**This project is still at an early stage of development. External pull requests are not accepted until the first stable release.**
