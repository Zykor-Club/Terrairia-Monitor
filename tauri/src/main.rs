// MapViewer 桌面壳（Tauri 2 + WebView2），地图页面直接复用 client/。
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod config;
mod server;

use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use config::WindowState;
use server::{StaticServer, CONNECT_FORM, CONNECT_SUBMIT};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::webview::PageLoadEvent;
use tauri::{
    App, AppHandle, Manager, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};

const MAIN: &str = "main";
const CONNECT: &str = "connect";

type ShellResult<T> = Result<T, Box<dyn std::error::Error>>;

struct Shell {
    client_dir: PathBuf,
    config_path: Option<PathBuf>,
    data_dir: PathBuf,
    world: Option<PathBuf>,
    server: StaticServer,
    normal_window: Option<WindowState>,
    maximized_before_fullscreen: Option<bool>,
}

static LOG_PATH: OnceLock<Option<PathBuf>> = OnceLock::new();
static LOG_LOCK: Mutex<()> = Mutex::new(());

fn exe_dir() -> Option<PathBuf> {
    std::env::current_exe()
        .ok()?
        .parent()
        .map(Path::to_path_buf)
}

fn log_path() -> Option<&'static Path> {
    LOG_PATH
        .get_or_init(|| {
            [exe_dir(), config::app_dir(), Some(std::env::temp_dir())]
                .into_iter()
                .flatten()
                .map(|dir| dir.join("mapviewer.log"))
                .find(|path| {
                    if let Some(dir) = path.parent() {
                        let _ = fs::create_dir_all(dir);
                    }
                    OpenOptions::new()
                        .create(true)
                        .append(true)
                        .open(path)
                        .is_ok()
                })
        })
        .as_deref()
}

fn log_line(text: &str) {
    let Ok(_guard) = LOG_LOCK.lock() else { return };
    let Some(path) = log_path() else { return };
    if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(path) {
        let millis = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis();
        let _ = writeln!(file, "[{millis}] {text}");
    }
}

fn resolve_client_dir(app: &App) -> io::Result<PathBuf> {
    let bundled = app.path().resource_dir().ok().map(|dir| dir.join("client"));
    let source = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../client");
    bundled
        .into_iter()
        .chain([source])
        .find(|dir| dir.join("index.html").is_file())
        .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "找不到 client/index.html"))?
        .canonicalize()
}

fn prepare_profile(path: PathBuf) -> io::Result<PathBuf> {
    fs::create_dir_all(&path)?;
    let probe = path.join(format!(".write-test-{}", std::process::id()));
    drop(
        OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&probe)?,
    );
    fs::remove_file(probe)?;
    Ok(path)
}

fn webview_data_dir() -> io::Result<PathBuf> {
    if let Some(path) = std::env::var_os("MAPVIEWER_WEBVIEW_DATA") {
        return prepare_profile(path.into());
    }
    if let Some(dir) = exe_dir() {
        let path = dir.join("data/webview");
        match prepare_profile(path.clone()) {
            Ok(path) => return Ok(path),
            Err(error) => log_line(&format!("WebView 数据目录不可写 {path:?} {error}")),
        }
    }
    let path = config::app_dir()
        .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "找不到可写 WebView 数据目录"))?;
    prepare_profile(path.join("data/webview"))
}

fn make_menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let item = |id, title, key: Option<&str>| MenuItem::with_id(app, id, title, true, key);
    let file = Submenu::with_items(
        app,
        "文件",
        true,
        &[
            &item("open", "打开世界…", Some("Ctrl+O"))?,
            &item("reload", "重新加载", Some("F5"))?,
            &PredefinedMenuItem::separator(app)?,
            &item("exit", "退出", Some("Alt+F4"))?,
        ],
    )?;
    let connection = Submenu::with_items(
        app,
        "连接",
        true,
        &[
            &item("connect", "连接插件服务器…", None)?,
            &item("disconnect", "断开", None)?,
        ],
    )?;
    let view = Submenu::with_items(
        app,
        "视图",
        true,
        &[
            &item("devtools", "开发者工具", Some("F12"))?,
            &PredefinedMenuItem::separator(app)?,
            &item("zoom-in", "放大", Some("Ctrl+Equal"))?,
            &item("zoom-out", "缩小", Some("Ctrl+Minus"))?,
            &item("zoom-reset", "重置缩放", Some("Ctrl+0"))?,
            &item("fullscreen", "全屏", Some("F11"))?,
        ],
    )?;
    let help = Submenu::with_items(
        app,
        "帮助",
        true,
        &[&item("about", "关于 MapViewer", None)?],
    )?;
    Menu::with_items(app, &[&file, &connection, &view, &help])
}

fn current_page(window: &WebviewWindow, shell: &Shell) -> Url {
    window
        .url()
        .ok()
        .filter(|url| url.origin() == shell.server.url.origin())
        .unwrap_or_else(|| shell.server.url.clone())
}

fn navigate(
    window: &WebviewWindow,
    base: &Url,
    current: &Url,
    live: Option<&Url>,
) -> tauri::Result<()> {
    let mut page = base.clone();
    let query: Vec<_> = current
        .query_pairs()
        .filter(|(key, _)| key != "live" && key != "token")
        .collect();
    if !query.is_empty() || live.is_some() {
        let mut params = page.query_pairs_mut();
        params.extend_pairs(query);
        if let Some(address) = live {
            params.append_pair("live", address.as_str());
        }
    }
    window.navigate(page)
}

fn set_live(window: &WebviewWindow, live: Option<&Url>) -> ShellResult<()> {
    let state = window.state::<Mutex<Shell>>();
    let shell = state.lock().map_err(|_| "桌面壳状态不可用")?;
    let current = current_page(window, &shell);
    navigate(window, &shell.server.url, &current, live)?;
    // 仅记录主机和端口，避免 URL 参数进入日志。
    if let Some(address) = live {
        log_line(&format!(
            "live navigation requested {}",
            address.origin().ascii_serialization()
        ));
    } else {
        log_line("live disconnected");
    }
    Ok(())
}

fn choose_world(window: &WebviewWindow) -> ShellResult<()> {
    let app = window.app_handle().clone();
    let initial_dir = {
        let state = window.state::<Mutex<Shell>>();
        let shell = state.lock().map_err(|_| "桌面壳状态不可用")?;
        shell
            .world
            .as_deref()
            .and_then(Path::parent)
            .map(Path::to_path_buf)
    };
    let mut dialog = app
        .dialog()
        .file()
        .set_title("打开 Terraria 世界")
        .add_filter("Terraria 世界", &["wld"])
        .set_parent(window);
    if let Some(dir) = initial_dir {
        dialog = dialog.set_directory(dir);
    }
    let dispatcher = app.clone();
    dialog.pick_file(move |selected| {
        let Some(selected) = selected else { return };
        if let Err(error) = dispatcher.run_on_main_thread(move || {
            let Some(window) = app.get_webview_window(MAIN) else {
                return;
            };
            if let Err(error) = selected
                .into_path()
                .map_err(|e| -> Box<dyn std::error::Error> { Box::new(e) })
                .and_then(|path| open_world(&window, path))
            {
                show_error(&window, "打开世界失败", &error.to_string());
            }
        }) {
            log_line(&format!("派发打开世界失败 {error}"));
        }
    });
    Ok(())
}

fn is_world(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("wld"))
}

fn open_world(window: &WebviewWindow, path: PathBuf) -> ShellResult<()> {
    if !is_world(&path) || !path.is_file() {
        return Err("请选择可读取的 .wld 文件".into());
    }
    fs::File::open(&path)?;
    let state = window.state::<Mutex<Shell>>();
    let mut shell = state.lock().map_err(|_| "桌面壳状态不可用")?;
    let server = StaticServer::start(shell.client_dir.clone(), Some(path.clone()))?;
    let current = current_page(window, &shell);
    // 换世界优先展示离线图。仅保留与具体世界无关的前端参数。
    let mut previous = current.clone();
    previous.set_query(None);
    {
        let pairs: Vec<_> = current
            .query_pairs()
            .filter(|(key, _)| !matches!(key.as_ref(), "live" | "token" | "x" | "y" | "z"))
            .collect();
        if !pairs.is_empty() {
            previous.query_pairs_mut().extend_pairs(pairs);
        }
    }
    navigate(window, &server.url, &previous, None)?;
    shell.server = server;
    shell.world = Some(path.clone());
    log_line(&format!("world opened {path:?}"));
    let config_path = shell
        .config_path
        .as_deref()
        .ok_or("找不到 shell.json 的配置目录")?;
    config::save_field(config_path, "worldPath", serde_json::to_value(&path)?)?;
    log_line("worldPath saved");
    Ok(())
}

fn show_error(window: &WebviewWindow, title: &str, message: &str) {
    log_line(&format!("{title} {message}"));
    window
        .dialog()
        .message(message)
        .title(title)
        .kind(MessageDialogKind::Error)
        .parent(window)
        .show(|_| {});
}

fn parse_address(input: &str) -> Result<Url, &'static str> {
    if input.len() > 2048 {
        return Err("服务器地址过长");
    }
    let url = Url::parse(input.trim()).map_err(|_| "请输入完整的 HTTP 或 HTTPS 地址")?;
    if !matches!(url.scheme(), "http" | "https")
        || url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.fragment().is_some()
        || url.query().is_some()
    {
        return Err("请输入 HTTP 或 HTTPS 服务的基础地址，地址中不要包含登录信息或查询参数");
    }
    Ok(url)
}

fn show_connect(window: &WebviewWindow) -> ShellResult<()> {
    let app = window.app_handle();
    if let Some(dialog) = app.get_webview_window(CONNECT) {
        dialog.set_focus()?;
        return Ok(());
    }
    let (mut form, profile) = {
        let state = window.state::<Mutex<Shell>>();
        let shell = state.lock().map_err(|_| "桌面壳状态不可用")?;
        (shell.server.url.clone(), shell.data_dir.clone())
    };
    form.set_path(CONNECT_FORM);
    let origin = form.origin();
    let handle = app.clone();
    WebviewWindowBuilder::new(app, CONNECT, WebviewUrl::External(form))
        .title("连接插件服务器")
        .inner_size(480.0, 195.0)
        .resizable(false)
        .center()
        .parent(window)?
        .data_directory(profile)
        .on_navigation(move |url| {
            if url.origin() != origin {
                return false;
            }
            if url.path() == CONNECT_FORM {
                return true;
            }
            if url.path() == CONNECT_SUBMIT {
                let address = url
                    .query_pairs()
                    .find(|(key, _)| key == "address")
                    .map(|(_, value)| value.into_owned())
                    .unwrap_or_default();
                let app = handle.clone();
                if let Err(error) = handle.run_on_main_thread(move || {
                    let Some(dialog) = app.get_webview_window(CONNECT) else {
                        return;
                    };
                    let Some(main) = app.get_webview_window(MAIN) else {
                        return;
                    };
                    let result = parse_address(&address)
                        .map_err(|error| -> Box<dyn std::error::Error> { error.into() })
                        .and_then(|url| set_live(&main, Some(&url)));
                    match result {
                        Ok(()) => {
                            if let Err(error) = dialog.close() {
                                log_line(&format!("关闭连接窗口失败 {error}"));
                            }
                        }
                        Err(error) => show_error(&dialog, "连接失败", &error.to_string()),
                    }
                }) {
                    log_line(&format!("派发连接失败 {error}"));
                }
            }
            false
        })
        .build()?;
    log_line("connect dialog opened");
    Ok(())
}

fn apply_zoom(window: &WebviewWindow, id: &str) -> tauri::Result<()> {
    // 复用地图现有滚轮和适应窗口行为，围绕当前视口中心缩放并保留平移。
    if id == "zoom-reset" {
        return window.eval("document.getElementById('fitBtn')?.click()");
    }
    let delta = if id == "zoom-in" { -150 } else { 150 };
    window.eval(format!(
        r#"(() => {{
        const canvas = document.getElementById('map');
        if (!canvas) return;
        const r = canvas.getBoundingClientRect();
        canvas.dispatchEvent(new WheelEvent('wheel', {{
            cancelable: true, deltaY: {delta},
            clientX: r.left + r.width / 2, clientY: r.top + r.height / 2
        }}));
    }})();"#
    ))
}

fn toggle_fullscreen(window: &WebviewWindow) -> ShellResult<()> {
    let state = window.state::<Mutex<Shell>>();
    if window.is_fullscreen()? {
        window.set_fullscreen(false)?;
        state
            .lock()
            .map_err(|_| "桌面壳状态不可用")?
            .maximized_before_fullscreen = None;
    } else {
        let maximized = window.is_maximized()?;
        let mut shell = state.lock().map_err(|_| "桌面壳状态不可用")?;
        if !maximized && !window.is_minimized()? {
            shell.normal_window = Some(WindowState::capture(window)?);
        }
        shell.maximized_before_fullscreen = Some(maximized);
        drop(shell);
        if let Err(error) = window.set_fullscreen(true) {
            state
                .lock()
                .map_err(|_| "桌面壳状态不可用")?
                .maximized_before_fullscreen = None;
            return Err(error.into());
        }
    }
    Ok(())
}

fn on_menu(app: &AppHandle, id: &str) -> ShellResult<()> {
    let Some(window) = app.get_webview_window(MAIN) else {
        return Ok(());
    };
    log_line(&format!("menu {id}"));
    match id {
        "open" => choose_world(&window)?,
        "reload" => window.reload()?,
        "exit" => {
            if let Some(child) = app.get_webview_window(CONNECT) {
                child.close()?;
            }
            window.close()?;
        }
        "connect" => {
            // Windows 的 WebView2 不能在同步菜单回调中创建第二个 WebView。
            std::thread::Builder::new()
                .name("mapviewer-connect".into())
                .spawn(move || {
                    if let Err(error) = show_connect(&window) {
                        show_error(&window, "打开连接窗口失败", &error.to_string());
                    }
                })?;
        }
        "disconnect" => set_live(&window, None)?,
        "devtools" => {
            if window.is_devtools_open() {
                window.close_devtools();
            } else {
                window.open_devtools();
            }
        }
        "zoom-in" | "zoom-out" | "zoom-reset" => apply_zoom(&window, id)?,
        "fullscreen" => toggle_fullscreen(&window)?,
        "about" => {
            let state = window.state::<Mutex<Shell>>();
            let shell = state.lock().map_err(|_| "桌面壳状态不可用")?;
            let world = shell
                .world
                .as_deref()
                .map(|value| value.display().to_string())
                .unwrap_or_else(|| "未选择".into());
            let log = log_path()
                .map(|value| value.display().to_string())
                .unwrap_or_else(|| "不可写".into());
            let current = current_page(&window, &shell);
            let active = current
                .query_pairs()
                .find(|(key, _)| key == "live")
                .and_then(|(_, value)| Url::parse(&value).ok())
                .map(|url| format!("实时服务器 {}", url.origin().ascii_serialization()))
                .unwrap_or_else(|| "离线世界".into());
            drop(shell);
            let version = app.package_info().version.to_string();
            let dialog = window.clone();
            // 读取页面已显示的世界名，实时模式也能显示正确的世界。
            window.eval_with_callback(
                "document.getElementById('worldName')?.textContent?.trim() || ''",
                move |value| {
                    let name = serde_json::from_str::<String>(&value)
                        .ok()
                        .filter(|name| !name.is_empty())
                        .unwrap_or_else(|| "未载入".into());
                    dialog
                        .dialog()
                        .message(format!(
                            "MapViewer {version}\n当前世界 {name}\n{active}\n世界文件 {world}\n日志 {log}"
                        ))
                        .title("关于 MapViewer")
                        .parent(&dialog)
                        .show(|_| {});
                },
            )?;
        }
        _ => {}
    }
    Ok(())
}

fn record_window(window: &WebviewWindow, event: &WindowEvent) -> ShellResult<()> {
    let closing = matches!(event, WindowEvent::CloseRequested { .. });
    if !closing && !matches!(event, WindowEvent::Moved(_) | WindowEvent::Resized(_)) {
        return Ok(());
    }
    let state = window.state::<Mutex<Shell>>();
    let mut shell = state.lock().map_err(|_| "桌面壳状态不可用")?;
    let maximized = shell
        .maximized_before_fullscreen
        .unwrap_or(window.is_maximized()?);
    if !maximized && !window.is_minimized()? && !window.is_fullscreen()? {
        shell.normal_window = Some(WindowState::capture(window)?);
    }
    if closing {
        if let (Some(path), Some(bounds)) = (&shell.config_path, shell.normal_window) {
            config::save_field(
                path,
                "window",
                serde_json::to_value(bounds.maximized(maximized))?,
            )?;
            log_line(&format!("window state saved maximized={maximized}"));
        }
        if let Some(child) = window.app_handle().get_webview_window(CONNECT) {
            child.close()?;
        }
    }
    Ok(())
}

fn setup(app: &mut App) -> ShellResult<()> {
    let config_path = config::path().ok();
    let settings = config_path
        .as_deref()
        .map(config::load)
        .transpose()
        .unwrap_or_else(|error| {
            log_line(&format!("读取 shell.json 失败 {error}"));
            None
        })
        .unwrap_or_default();
    let client_dir = resolve_client_dir(app)?;
    let world = std::env::args_os()
        .nth(1)
        .map(PathBuf::from)
        .filter(|path| is_world(path))
        .or_else(|| {
            settings
                .get("worldPath")
                .and_then(|value| value.as_str())
                .filter(|value| !value.is_empty())
                .map(PathBuf::from)
        });
    log_line(&format!("client_dir={client_dir:?} world={world:?}"));
    let server = StaticServer::start(client_dir.clone(), world.clone())?;
    if std::env::var_os("MAPVIEWER_SERVER_ONLY").is_some() {
        log_line("server-only mode");
        loop {
            std::thread::sleep(Duration::from_secs(3600));
        }
    }
    let data_dir = webview_data_dir()?;
    let menu = make_menu(app.handle())?;
    log_line(&format!("creating window data_dir={data_dir:?}"));
    let url = server.url.clone();
    let window = WebviewWindowBuilder::new(app, MAIN, WebviewUrl::External(url))
        .title("MapViewer — 泰拉瑞亚地图")
        .inner_size(1440.0, 900.0)
        .min_inner_size(960.0, 600.0)
        .menu(menu)
        .data_directory(data_dir.clone())
        .on_page_load(|_, page| {
            if page.event() == PageLoadEvent::Finished && page.url().path() == "/index.html" {
                let live = page.url().query_pairs().any(|(key, _)| key == "live");
                log_line(if live {
                    "page loaded live"
                } else {
                    "page loaded offline"
                });
            }
        })
        .build()
        .inspect_err(|error| log_line(&format!("window FAILED {error}")))?;
    log_line("webview initialized");
    let mut normal_window = WindowState::capture(&window).ok();
    if let Some(bounds) = settings
        .get("window")
        .and_then(|value| serde_json::from_value::<WindowState>(value.clone()).ok())
    {
        if let Err(error) = bounds.restore(&window) {
            log_line(&format!("还原窗口失败 {error}"));
        } else {
            log_line("window state restored");
        }
        normal_window = if window.is_maximized()? {
            Some(bounds)
        } else {
            WindowState::capture(&window).ok()
        };
    }
    app.manage(Mutex::new(Shell {
        client_dir,
        config_path,
        data_dir,
        world,
        server,
        normal_window,
        maximized_before_fullscreen: None,
    }));
    let callback_window = window.clone();
    window.on_window_event(move |event| {
        if let Err(error) = record_window(&callback_window, event) {
            log_line(&format!("记忆窗口状态失败 {error}"));
        }
    });
    log_line("window ok");
    Ok(())
}

fn main() {
    std::panic::set_hook(Box::new(|info| log_line(&format!("PANIC {info}"))));
    log_line("start");
    match tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .on_menu_event(|app, event| {
            if let Err(error) = on_menu(app, event.id().as_ref()) {
                if let Some(window) = app.get_webview_window(MAIN) {
                    show_error(&window, "菜单操作失败", &error.to_string());
                } else {
                    log_line(&format!("菜单操作失败 {error}"));
                }
            }
        })
        .setup(setup)
        .build(tauri::generate_context!())
    {
        Ok(app) => app.run(|_, event| {
            if matches!(event, tauri::RunEvent::Exit) {
                log_line("event loop exit");
            }
        }),
        Err(error) => log_line(&format!("tauri build/run FAILED {error}")),
    }
    log_line("process end");
}
