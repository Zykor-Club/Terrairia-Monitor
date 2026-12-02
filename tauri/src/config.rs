use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{PhysicalPosition, PhysicalSize, WebviewWindow};

/// 尺寸和位置按物理像素保存，负坐标可用于左侧或上侧的副屏。
#[derive(Clone, Copy, Deserialize, Serialize)]
pub struct WindowState {
    x: i32,
    y: i32,
    w: u32,
    h: u32,
    maximized: bool,
}

impl WindowState {
    pub fn capture(window: &WebviewWindow) -> tauri::Result<Self> {
        let position = window.outer_position()?;
        let size = window.inner_size()?;
        Ok(Self {
            x: position.x,
            y: position.y,
            w: size.width,
            h: size.height,
            maximized: false,
        })
    }

    pub fn restore(self, window: &WebviewWindow) -> tauri::Result<()> {
        let monitors = window.available_monitors()?;
        let visible = (self.w >= 320 && self.h >= 200)
            && monitors.iter().any(|monitor| {
                let area = monitor.work_area();
                let (left, top) = (i64::from(area.position.x), i64::from(area.position.y));
                let right = left + i64::from(area.size.width);
                let bottom = top + i64::from(area.size.height);
                let (x, y) = (i64::from(self.x), i64::from(self.y));
                // 至少让窗口顶部的 160×40 区域能在屏幕上被拖动。
                let width = (x + i64::from(self.w)).min(right) - x.max(left);
                width >= 160 && y >= top && y + 40 <= bottom
            });
        if visible {
            window.set_size(PhysicalSize::new(self.w, self.h))?;
            window.set_position(PhysicalPosition::new(self.x, self.y))?;
        } else {
            window.center()?;
        }
        if self.maximized {
            window.maximize()?;
        }
        Ok(())
    }

    pub fn maximized(self, maximized: bool) -> Self {
        Self { maximized, ..self }
    }
}

pub fn app_dir() -> Option<PathBuf> {
    std::env::var_os("APPDATA").map(|base| PathBuf::from(base).join("MapViewer"))
}

pub fn path() -> io::Result<PathBuf> {
    app_dir()
        .map(|dir| dir.join("shell.json"))
        .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "APPDATA 未设置"))
}

pub fn load(path: &Path) -> io::Result<Value> {
    let source = match fs::read_to_string(path) {
        Ok(source) => source,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(serde_json::json!({})),
        Err(error) => return Err(error),
    };
    let document: Value =
        serde_json::from_str(source.trim_start_matches('\u{feff}')).map_err(io::Error::other)?;
    if !document.is_object() {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "配置根节点必须是对象",
        ));
    }
    Ok(document)
}

/// 每次读回原配置，保留旧壳的字段。先写同目录临时文件，再整体替换。
pub fn save_field(path: &Path, key: &str, value: Value) -> io::Result<()> {
    let mut document = load(path)?;
    document[key] = value;
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    let pending = path.with_file_name(format!("shell.{}.tmp", std::process::id()));
    let result = (|| {
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&pending)?;
        let write_result = (|| {
            serde_json::to_writer_pretty(&mut file, &document).map_err(io::Error::other)?;
            file.write_all(b"\n")?;
            file.sync_all()
        })();
        drop(file);
        let result = write_result.and_then(|_| fs::rename(&pending, path));
        if result.is_err() {
            let _ = fs::remove_file(&pending);
        }
        result
    })();
    result
}
