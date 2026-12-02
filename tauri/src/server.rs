use std::fs::File;
use std::io::{self, BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::Duration;

use tauri::Url;

use crate::log_line;

pub const CONNECT_FORM: &str = "/__mapviewer/connect";
pub const CONNECT_SUBMIT: &str = "/__mapviewer/connect/submit";

/// 每次换世界用新的服务实例及新端口，旧窗口的请求仍只会读到旧世界。
pub struct StaticServer {
    pub url: Url,
    stop: Arc<AtomicBool>,
    thread: thread::Thread,
}

impl StaticServer {
    pub fn start(client_dir: PathBuf, world: Option<PathBuf>) -> io::Result<Self> {
        let listener = TcpListener::bind("127.0.0.1:0")?;
        listener.set_nonblocking(true)?;
        let address = listener.local_addr()?.to_string();
        let url = Url::parse(&format!("http://{address}/index.html")).map_err(io::Error::other)?;
        let stop = Arc::new(AtomicBool::new(false));
        let stopped = Arc::clone(&stop);
        let context = Arc::new(Context {
            client_dir,
            world,
            address,
        });
        let worker = thread::Builder::new()
            .name("mapviewer-http".into())
            .spawn(move || {
                while !stopped.load(Ordering::Acquire) {
                    match listener.accept() {
                        Ok((stream, _)) => {
                            let context = Arc::clone(&context);
                            if let Err(error) =
                                thread::Builder::new().spawn(move || handle(stream, &context))
                            {
                                log_line(&format!("启动静态资源请求线程失败 {error}"));
                            }
                        }
                        Err(error) if error.kind() == io::ErrorKind::WouldBlock => {
                            thread::park_timeout(Duration::from_millis(15));
                        }
                        Err(error) => {
                            log_line(&format!("回环服务停止接收请求 {error}"));
                            break;
                        }
                    }
                }
                log_line(&format!("server stopped {}", context.address));
            })?;
        log_line(&format!("server={url}"));
        Ok(Self {
            url,
            stop,
            thread: worker.thread().clone(),
        })
    }
}

impl Drop for StaticServer {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Release);
        self.thread.unpark();
    }
}

struct Context {
    client_dir: PathBuf,
    world: Option<PathBuf>,
    address: String,
}

fn handle(mut stream: TcpStream, context: &Context) {
    if let Err(error) = stream.set_nonblocking(false) {
        log_line(&format!("设置静态服务连接失败 {error}"));
        return;
    }
    let _ = stream.set_read_timeout(Some(Duration::from_secs(3)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(10)));
    if let Err(error) = serve(&mut stream, context) {
        if !matches!(
            error.kind(),
            io::ErrorKind::BrokenPipe
                | io::ErrorKind::ConnectionReset
                | io::ErrorKind::ConnectionAborted
        ) {
            log_line(&format!("静态资源请求失败 {error}"));
        }
    }
}

fn serve(stream: &mut TcpStream, context: &Context) -> io::Result<()> {
    let mut reader = BufReader::new(&mut *stream).take(8192);
    let mut request = String::new();
    reader.read_line(&mut request)?;
    if request.is_empty() {
        return Ok(());
    }
    let mut parts = request.split_whitespace();
    let (Some(method @ ("GET" | "HEAD")), Some(target), Some("HTTP/1.1" | "HTTP/1.0")) =
        (parts.next(), parts.next(), parts.next())
    else {
        return text(stream, false, "400 Bad Request", "无效的静态资源请求");
    };
    let head = method == "HEAD";
    let mut host_ok = false;
    let mut line = String::new();
    loop {
        line.clear();
        if reader.read_line(&mut line)? == 0 {
            return text(stream, head, "400 Bad Request", "请求头不完整或超限");
        }
        if line == "\r\n" || line == "\n" {
            break;
        }
        if let Some((key, value)) = line.split_once(':') {
            if key.eq_ignore_ascii_case("Host") {
                host_ok = value.trim() == context.address;
            }
        }
    }
    if !host_ok || !target.starts_with('/') {
        return text(stream, head, "400 Bad Request", "无效的回环地址");
    }
    let requested = target.split('?').next().unwrap_or("/");
    if requested.starts_with("/rest/") {
        // TShock 令牌必须继续通过查询串转发，上游路径和日志分开处理。
        if head {
            return text(stream, true, "405 Method Not Allowed", "REST 仅支持 GET");
        }
        proxy_rest(stream, &target["/rest".len()..]);
        return Ok(());
    }
    if requested == CONNECT_FORM {
        let body = include_bytes!("connect.html");
        header(
            stream, "200 OK", "text/html; charset=utf-8", body.len() as u64,
            "Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'\r\n",
        )?;
        return if head { Ok(()) } else { stream.write_all(body) };
    }
    let file = if requested == "/world.wld" {
        context.world.clone()
    } else {
        let relative = if requested == "/" {
            "index.html"
        } else {
            requested.trim_start_matches('/')
        };
        context
            .client_dir
            .join(relative)
            .canonicalize()
            .ok()
            .filter(|path| path.starts_with(&context.client_dir) && path.is_file())
    };
    let Some((path, mut file)) =
        file.and_then(|path| File::open(&path).ok().map(|file| (path, file)))
    else {
        return text(
            stream,
            head,
            "404 Not Found",
            if requested == "/world.wld" {
                "未选择世界文件或文件无法读取"
            } else {
                "404"
            },
        );
    };
    let len = file.metadata()?.len();
    if requested == "/world.wld" {
        log_line(&format!("world bytes={len}"));
    } else {
        log_line(&format!("req {method} {requested}"));
    }
    header(stream, "200 OK", content_type(&path), len, "")?;
    if !head {
        io::copy(&mut Read::by_ref(&mut file).take(len), stream)?;
    }
    Ok(())
}

fn header(
    stream: &mut TcpStream,
    status: &str,
    kind: &str,
    len: u64,
    extra: &str,
) -> io::Result<()> {
    write!(stream, "HTTP/1.1 {status}\r\nContent-Type: {kind}\r\nContent-Length: {len}\r\nCache-Control: no-store\r\nConnection: close\r\n{extra}\r\n")
}

fn text(stream: &mut TcpStream, head: bool, status: &str, body: &str) -> io::Result<()> {
    header(
        stream,
        status,
        "text/plain; charset=utf-8",
        body.len() as u64,
        "",
    )?;
    if !head {
        stream.write_all(body.as_bytes())?;
    }
    Ok(())
}

fn content_type(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("")
        .to_ascii_lowercase()
        .as_str()
    {
        "html" => "text/html; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "json" => "application/json",
        "png" => "image/png",
        "svg" => "image/svg+xml",
        "woff2" => "font/woff2",
        _ => "application/octet-stream",
    }
}

/// 转发同源 REST 请求，保留 TShock 的状态行、响应头及响应体。
fn proxy_rest(stream: &mut TcpStream, tail: &str) {
    let base =
        std::env::var("MAPVIEWER_REST").unwrap_or_else(|_| "http://127.0.0.1:7878".to_string());
    let hostport = base
        .trim_start_matches("http://")
        .trim_end_matches('/')
        .to_string();
    let (host, port) = match hostport.rsplit_once(':') {
        Some((h, p)) => (h.to_string(), p.parse::<u16>().unwrap_or(7878)),
        None => (hostport.clone(), 7878),
    };
    let target = if tail.is_empty() {
        "/".to_string()
    } else {
        tail.to_string()
    };
    let path = target.split('?').next().unwrap_or("/");
    log_line(&format!("rest {path} -> {host}:{port}"));
    let mut up = match TcpStream::connect((host.as_str(), port)) {
        Ok(s) => s,
        Err(e) => {
            let body = format!("REST 服务未启动：{}", e);
            let head = format!("HTTP/1.1 502 Bad Gateway\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len());
            let _ = stream.write_all(head.as_bytes());
            let _ = stream.write_all(body.as_bytes());
            return;
        }
    };
    let req = format!(
        "GET {} HTTP/1.1\r\nHost: {}:{}\r\nAccept: application/json\r\nConnection: close\r\n\r\n",
        target, host, port
    );
    if up.write_all(req.as_bytes()).is_err() {
        return;
    }
    // 上游用 Connection: close，读到 EOF 即完整响应；原样转发（状态行/头/体）。
    let _ = up.set_read_timeout(Some(Duration::from_secs(3)));
    let _ = up.set_write_timeout(Some(Duration::from_secs(3)));
    let mut buf = Vec::new();

    let _ = up.read_to_end(&mut buf);
    if buf.is_empty() {
        let body = "REST 无响应";
        let head = format!("HTTP/1.1 502 Bad Gateway\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len());
        let _ = stream.write_all(head.as_bytes());
        let _ = stream.write_all(body.as_bytes());
        return;
    }
    log_line(&format!("rest bytes={}", buf.len()));
    let _ = stream.write_all(&buf);
}
