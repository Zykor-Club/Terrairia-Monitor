# 20 · MapViewer 桌面壳（Tauri 2）

MapViewer 使用 Rust、Tauri 2 和系统 WebView2。内置 HTTP 服务监听 `127.0.0.1:0`，直接提供 `client/` 和所选世界的 `/world.wld`。离线和实时模式加载同一套地图页面。

## 使用

双击 `启动 MapViewer (Tauri).cmd` 启动开发构建。也可以把 `.wld` 文件拖到启动脚本上作为本次的世界，或从菜单打开。

| 菜单 | 操作 |
| --- | --- |
| 文件 | **打开世界…**（Ctrl+O）选取 `.wld`。内置服务换端口，页面重新加载为离线世界，同时保存 `worldPath`。**重新加载**（F5）保留当前页面参数。**退出**保存窗口状态。 |
| 连接 | **连接插件服务器…** 输入 HTTP 或 HTTPS 基础地址，例如 `http://127.0.0.1:7788/`。页面以 URL 编码后的 `live` 参数重新加载。**断开**回到所选离线世界。连接地址仅用于当前会话。 |
| 视图 | **开发者工具**（F12），地图放大（Ctrl+=）、缩小（Ctrl+-）、重置缩放（Ctrl+0），以及全屏（F11）。地图缩放复用地图滚轮和适应窗口，保留前端负责的渲染逻辑。 |
| 帮助 | **关于 MapViewer** 显示版本、离线世界文件、实时连接状态和当前使用的日志路径。 |

连接及断开时保留页面已有的普通查询参数（包括 `x/y/z`）。换世界时清除上一个世界的坐标和缩放参数。连接窗口由桌面壳提供，输入框只接受基础地址。

「服务器」面板通过同源 `/rest/` 访问 TShock REST。可用 `MAPVIEWER_REST` 指定上游，默认 `http://127.0.0.1:7878`。代理保留查询参数，日志只记录路径。回环服务每次启动、换世界都会分配新端口，新端口的页面有自己的浏览器本地存储。 [操作面板说明](21-操作面板.md)

## 配置与诊断

用户配置位于 `%APPDATA%\MapViewer\shell.json`。以下窗口尺寸和位置以物理像素计，坐标允许为负。

```json
{
  "worldPath": "D:\\worlds\\West.wld",
  "window": {
    "x": 80,
    "y": 40,
    "w": 1440,
    "h": 900,
    "maximized": false
  }
}
```

保存配置会保留旧壳写入的其他字段。启动时还原屏幕位置和尺寸，并按记录最大化。已拔掉副屏或原位置移出工作区时，窗口会重新居中。最小化和全屏的临时几何不会替换普通窗口的位置与尺寸。

Windows 的 WebView2 默认资料目录曾出现 `os error 5`，导致 release 程序启动后直接退出。桌面壳优先使用 exe 同级的 `data\webview`。该目录不可写时回退到 `%APPDATA%\MapViewer\data\webview`。可用 `MAPVIEWER_WEBVIEW_DATA` 显式指定目录。遇到启动异常时，先看 `mapviewer.log`。依次尝试写入 exe 同级、`%APPDATA%\MapViewer`、系统临时目录。日志会记录窗口创建、回环地址、资源路径和世界文件字节数。插件服务器 URL 的查询参数不会写进请求日志。

## 构建和打包

在 Windows 安装 Rust MSVC 工具链、Visual Studio C++ Build Tools 和 WebView2 Runtime。若采用 npx 方式打包，还需要 Node.js。

```powershell
Set-Location .\MapViewer\tauri
cargo build --release
# 使用 npm 提供的 Tauri 2 CLI
npx.cmd --yes --package @tauri-apps/cli@2 tauri build --bundles nsis
# 或使用 Cargo 安装的 CLI
cargo install tauri-cli --version "^2.0.0" --locked
cargo tauri build --bundles nsis
```

开发产物在 `target\release\mapviewer.exe`，安装包在 `target\release\bundle\nsis\`。NSIS 走当前用户安装。打包配置把 `../client/` 整个目录递归映射到安装目录中的 `client/`，保留子目录。桌面壳从 `resource_dir/client/index.html` 读取页面，前端资源由安装包单独携带。世界文件从启动参数或用户配置选择。

## 自检

1. 启动开发版，确认窗口出现、地图加载。通过**文件 → 打开世界…**换一个世界，确认日志出现新的 `server=`、`worldPath saved` 与 `world bytes=`。
2. 将窗口移动、缩放或最大化，从菜单退出后再打开，检查 `shell.json` 的 `window` 字段和还原状态。
3. 运行插件后，用**连接 → 连接插件服务器…**切到实时模式，确认页面显示插件世界和在线实体，再断开并回到离线图。
4. 运行 NSIS 安装包，从已安装的 `mapviewer.exe` 启动，检查 `client_dir` 指向安装目录下的 `client`，并确认地图能加载。
5. 在回环页面的「服务器」面板填入 REST 令牌，确认状态卡能显示 TShock 返回的数据。也可请求同源 `/rest/v2/server/status?token=<令牌>` 验证状态 JSON。

需要单独检查 HTTP 时，可用 `MAPVIEWER_SERVER_ONLY=1` 启动 exe，按日志中的回环地址检查 `/index.html`、`/src/world/tex.js` 和 `/world.wld`。

## 源码

| 文件 | 用途 |
| --- | --- |
| `tauri/src/main.rs` | 窗口、Tauri 原生菜单、导航和日志 |
| `tauri/src/config.rs` | JSON 配置和窗口几何 |
| `tauri/src/server.rs` | 回环静态服务和换世界时的实例切换 |
| `tauri/src/connect.html` | 桌面壳的连接地址输入 |
| `tauri/tauri.conf.json` | NSIS 目标、图标、资源布局 |

`shell/` 与 `electron/` 保留为旧壳。历史 WebView2 故障记录见 [桌面壳验收记录](19-桌面壳验收记录.md)。

