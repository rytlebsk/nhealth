[English](README.md) | [繁體中文](README.zh-TW.md) | 简体中文

# nHealth 漫画服务器

架在自己家里电脑上的漫画阅读服务器。它帮你连到漫画来源 API，让家里的手机、平板、电脑都能用同一个网页界面看漫画。

## 核心功能

状态标示：✅ 已实现　⬜ 尚未实现

### 单手操作界面

| 状态 | 功能 |
|---|---|
| ✅ | 阅读页只留下漫画和一条操作栏，按钮全部集中在一侧 |
| ✅ | 一键切换左右手 |
| ✅ | 键盘快捷键：方向键／Space 翻页、Home 回漫画详情、End 最后一页、G 页面总览、F 收藏、H 换手、B 保护模式 |
| ✅ | 深色模式、五种主题色、会模糊图片的保护模式 |

### 本地缓存与加速加载

| 状态 | 功能 | 说明 |
|---|---|---|
| ✅ | 页面列表缓存 | 打开漫画时，把每一页的图片网址记在内存里（最多 `max_cached_comics` 本），翻页时不用再问漫画来源 |
| ✅ | 自动选最快的图片服务器 | 同时连接所有图片服务器，选最快响应的那台，每 `cdn_cache_minutes` 分钟重测一次 |
| ✅ | 收藏列表快照 | 收藏的漫画数据存在数据库里，打开收藏页时直接返回，过期的数据在后台更新 |
| ✅ | 预加载下一页 | 当前这页显示后，浏览器会先下载下一页的图片 |
| ⬜ | 图片保存到本机 | 由 nhealth 下载图片并存到硬盘，家里其他设备再看同一本就不用重新下载。目前图片是各设备的浏览器直接从图片服务器下载 |
| ⬜ | 缓存在重启后保留 | 目前页面列表缓存只放在内存里，关掉服务器就会清空 |

## 其他特色

- **一个 exe 就能跑**：前端网页、数据库都包在里面，不用安装其他东西。
- **局域网共享**：同一个 Wi-Fi 下的设备都能连。
- **各自的账号**：每个人有自己的收藏，阅读进度存在各自的浏览器里。

## 使用方式

1. 双击 `nhealth.exe`。
2. 第一次启动时，在窗口里输入漫画来源的 API key（如尚未拥有 key，请到 nhentai 官网申请"nhk..."）。
3. 窗口会列出网址：

   ```
   nhealth is running
     Local: http://127.0.0.1:8089
     LAN:   http://192.168.0.83:8089 (以太网)
   Close this window to stop the server
   ```

   - 这台电脑用 `Local`（本机）网址。
   - 手机或其他电脑用 `LAN`（局域网）网址。有多张网卡时会全部列出，选和手机同一个网段的那个（通常是 `192.168.x.x`）。

4. 打开网页后先注册账号，就可以开始看了。
5. 关闭窗口就会停止服务器。

程序的窗口信息是英文，网页界面目前是繁体中文。

第一次启动时，Windows 防火墙可能会询问是否允许连接。请勾选**专用网络**，局域网里的设备才连得到。

## 设置

所有数据都放在 `%APPDATA%\nhealth\`：

| 文件 | 内容 |
|---|---|
| `config.json` | API key 和启动设置 |
| `nhealth.db`（另外还有 `-wal`、`-shm`） | 账号、登录状态、收藏 |

要备份的话，先关掉服务器，再把整个文件夹复制起来。

### config.json

每次启动时，没写到的字段会用默认值补上并写回文件，所以打开文件就看得到所有能改的设置。改完要**重新启动**才会生效。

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

| 字段 | 默认 | 说明 |
|---|---|---|
| `api_key` | — | 漫画来源的 API key。改成 `""` 或删掉这行，下次启动会重新询问 |
| `port` | 8089 | 端口。环境变量 `PORT` 优先 |
| `lan` | `true` | `true`：局域网设备也能连。`false`：只有这台电脑能连 |
| `session_days` | 30 | 登录后几天内不用重新登录 |
| `favorite_snapshot_days` | 7 | 收藏列表里的漫画数据超过几天，就在后台重新获取 |
| `favorite_refresh_concurrency` | 5 | 后台重新获取收藏时，最多同时发几个请求 |
| `cdn_cache_minutes` | 15 | 几分钟重新测一次最快的图片服务器 |
| `max_cached_comics` | 100 | 内存里最多缓存几本漫画的页面列表 |
| `upstream_timeout_secs` | 10 | 向漫画来源发请求，几秒没响应就算超时 |
| `cdn_connect_timeout_secs` | 3 | 测图片服务器速度时，几秒连不上就放弃那一台 |
| `default_retry_after_secs` | 30 | 让前端稍后重试时，默认等几秒 |

- `config.json` 格式错误，或必须大于 0 的字段填了 0 时，服务器会显示错误然后停下来。它不会用默认值覆盖你的文件。
- 用 `PORT` 环境变量临时换端口的例子：
  ```powershell
  $env:PORT=8090; .\nhealth.exe
  ```

## 安全性

这个服务器是为家用局域网设计的，有两点取舍要先知道：

- **开放注册**：任何连得到服务器的人（包括来家里的客人）都能自己创建账号。所有账号权限相同，没有管理员。
- **使用 HTTP**：密码在局域网里是明文传输的。

所以**不要把端口开放到互联网上**。只想自己在这台电脑上用的话，把 `lan` 设成 `false`。

其他保护措施：

- 密码用 argon2 哈希后才存储。
- 登录状态放在 `HttpOnly`、`SameSite=Lax` 的 cookie 里。退出登录后服务器端的 session 立刻失效。
- API key 只存在这台电脑的 `config.json`，不会传给前端。

## 从源代码编译

需要 [Rust](https://rustup.rs/)（stable）。Windows 上要用 MSVC 工具链。

1. 在 `backend/.env` 填入漫画来源的网址。它们会在编译时写进 exe：
   ```
   RESOURCE_URL=https://…/
   POSTFIX=api/…/
   ```
   这个文件不会被推送到 git。也可以改用同名的环境变量。
2. 编译：
   ```powershell
   cd backend
   cargo build --release
   ```
3. 生成的文件在 `backend/target/release/nhealth.exe`。前端和数据库 migration 都已经打包在里面，C 运行库也是静态链接，所以只要把这一个文件复制给别人就能用。

## 开发

```powershell
cd backend
cargo run
```

- `cargo run` 的数据放在 `backend/dev-data/`，和正式使用的 `%APPDATA%\nhealth\` 分开。设置在 `backend/.cargo/config.toml` 的 `[env]`。
- debug 编译时，前端文件直接从 `frontend/dist` 读取。改前端只要刷新浏览器；改后端才需要重新 `cargo run`。
- 前端测试：
  ```powershell
  cd frontend
  npm test
  ```
  不需要 `npm install`，用的是 Node 内置的 test runner。
- 数据库结构要变更时，在 `backend/migrations/` **新增** migration 文件。不要修改已经发布过的文件，否则现有用户启动时会出现 `Database upgrade failed`（数据库升级失败）。

## 项目结构

```
backend/                 Rust（axum + sqlx + SQLite）
  src/main.rs            启动流程、路由、绑定端口
  src/config.rs          数据文件夹位置、config.json、询问 API key
  src/web.rs             把 frontend/dist 嵌入 exe 并提供静态文件
  src/api_client.rs      调用漫画来源 API、挑选最快的图片服务器
  src/event.rs           漫画列表、漫画详情、单页图片 API
  src/auth.rs            注册、登录、退出登录、session
  src/favorite.rs        收藏与收藏列表快照
  src/state.rs           共享状态、页面缓存、CDN 缓存
  src/error_handler.rs   统一的 JSON 错误响应
  migrations/            数据库结构
  build.rs               编译时读取 .env 里的上游网址
frontend/                原生 HTML / CSS / ES Modules，没有构建步骤
  dist/                  网页本体（会被嵌入 exe）
  tests/                 node --test 测试
  docs/api-errors.md     错误响应格式规范
```

## 尚未实现

- 图片保存到本机、缓存在重启后保留（见[本地缓存与加速加载](#本地缓存与加速加载)）
- 只允许本机访问的服务器日志页
- 启动时自动打开浏览器
- 端口被占用时自动换一个（目前会显示错误然后停下来）

## 贡献

**本项目目前尚处于开发早期版本，在正式版之前不接受外部 pull request。**
