use crate::engine::now;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    ffi::{c_void, CString},
    fs::{self, OpenOptions},
    io::Write,
    os::unix::fs::{DirBuilderExt, OpenOptionsExt},
    path::PathBuf,
    process::Command,
    sync::Mutex,
    time::Instant,
};
use tauri::{Manager, WebviewWindow};

pub(crate) fn execution(window: &WebviewWindow) -> Result<(), String> {
    if window.label() == "execution" {
        Ok(())
    } else {
        Err("仅限自动化小窗".into())
    }
}
fn library() -> Result<PathBuf, String> {
    let root = dirs::video_dir()
        .or_else(dirs::home_dir)
        .ok_or("找不到影片目录")?
        .join("Echo");
    fs::DirBuilder::new()
        .recursive(true)
        .mode(0o700)
        .create(&root)
        .map_err(|e| e.to_string())?;
    Ok(root)
}
extern "C" {
    fn echo_movie_create(file: *const std::ffi::c_char) -> *mut c_void;
    fn echo_movie_append(ctx: *mut c_void, data: *const u8, len: usize, ms: i64) -> i32;
    fn echo_movie_finish(ctx: *mut c_void, ms: i64) -> i32;
}
struct Movie {
    handle: *mut c_void,
    origin: String,
    path: PathBuf,
    start: Instant,
    last: Option<i64>,
    failed: bool,
}
// AVAssetWriter may be used off-main. Only one caller accesses this retained handle at a time.
unsafe impl Send for Movie {}
impl Movie {
    fn finish(&mut self) -> Result<String, String> {
        let ptr = std::mem::replace(&mut self.handle, std::ptr::null_mut());
        let end = self.last.map_or(0, |last| {
            (self.start.elapsed().as_millis() as i64).max(last + 120)
        });
        // The native function consumes the retained reference exactly once.
        if unsafe { echo_movie_finish(ptr, end) } == 0 {
            if end == 0 {
                let _ = fs::remove_file(&self.path);
            }
            return Err("录屏未保存，请检查磁盘空间及画面连接".into());
        }
        Ok(self.path.to_string_lossy().into_owned())
    }
}
impl Drop for Movie {
    fn drop(&mut self) {
        if !self.handle.is_null() {
            let _ = self.finish();
        }
    }
}
#[derive(Default)]
pub struct Recorder(Mutex<Option<Movie>>);
impl Recorder {
    pub fn frame(&self, origin: &str, bytes: &[u8]) {
        let Ok(mut guard) = self.0.lock() else { return };
        let Some(m) = guard.as_mut() else { return };
        if m.origin != origin || m.failed {
            return;
        }
        let elapsed = m.start.elapsed().as_millis() as i64;
        if elapsed > 1_800_000 {
            m.failed = true;
            return;
        }
        let time = if m.last.is_none() { 0 } else { elapsed };
        if m.last.is_some_and(|t| time <= t) {
            return;
        }
        // JPEG memory stays borrowed until the native append returns.
        match unsafe { echo_movie_append(m.handle, bytes.as_ptr(), bytes.len(), time) } {
            1 => m.last = Some(time),
            0 => (),
            _ => m.failed = true,
        }
    }
    pub fn interrupted(&self) -> bool {
        self.0
            .lock()
            .is_ok_and(|g| g.as_ref().is_some_and(|m| m.failed))
    }
    pub fn close(&self) -> Result<String, String> {
        let mut movie = self
            .0
            .lock()
            .map_err(|_| "录像状态异常")?
            .take()
            .ok_or("没有正在进行的录屏")?;
        movie.finish()
    }
}
#[tauri::command]
pub async fn movie(window: WebviewWindow, origin: String, start: bool) -> Result<String, String> {
    execution(&window)?;
    let recorder = window.state::<Recorder>();
    if !start {
        return recorder.close();
    }
    let mut guard = recorder.0.lock().map_err(|_| "录像状态异常")?;
    if guard.is_some() {
        return Err("已在录屏".into());
    }
    let path = library()?.join(format!("Echo-{}.mp4", now()));
    let file = CString::new(path.as_os_str().as_encoded_bytes()).map_err(|_| "影片路径无效")?;
    // The native writer copies the URL and returns a retained reference on success.
    let handle = unsafe { echo_movie_create(file.as_ptr()) };
    if handle.is_null() {
        return Err("无法创建 MP4，请检查影片文件夹权限".into());
    }
    let result = path.to_string_lossy().into_owned();
    *guard = Some(Movie {
        handle,
        origin,
        path,
        start: Instant::now(),
        last: None,
        failed: false,
    });
    Ok(result)
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Program {
    pub name: String,
    pub scope: String,
    pub steps: String,
}
impl Program {
    pub fn validate(&self) -> Result<(), String> {
        if self.name.trim().is_empty()
            || self.name.chars().count() > 64
            || self.scope.len() > 2048
            || (self.scope != "echo:sales"
                && !tauri::Url::parse(&self.scope).is_ok_and(|url| {
                    matches!(url.scheme(), "http" | "https")
                        && self.scope
                            == format!("{}{}", url.origin().ascii_serialization(), url.path())
                }))
            || self.steps.trim().is_empty()
            || self.steps.len() > 32768
            || self.steps.lines().count() > 30
        {
            return Err("程序名称、执行范围或步骤数量无效".into());
        }
        for line in self.steps.lines() {
            let (op, arg) = line.trim().split_once(' ').ok_or("操作格式无效")?;
            let valid = match op {
                "wait" => arg.parse::<u32>().is_ok_and(|n| n <= 10000),
                "fill" => arg.split_once('|').is_some_and(|(selector, value)| {
                    !selector.trim().is_empty() && selector.len() <= 512 && value.len() <= 4096
                }),
                "highlight" | "click" => !arg.trim().is_empty() && arg.len() <= 512,
                _ => false,
            };
            if !valid {
                return Err("仅接受点击、定位、填写和等待步骤".into());
            }
        }
        Ok(())
    }
}
#[tauri::command]
pub fn save_program(window: WebviewWindow, program: Program) -> Result<String, String> {
    execution(&window)?;
    program.validate()?;
    let file = format!("Echo-{}.json", now());
    let path = library()?.join(&file);
    let mut output = OpenOptions::new()
        .mode(0o600)
        .create_new(true)
        .write(true)
        .open(path)
        .map_err(|e| e.to_string())?;
    output
        .write_all(&serde_json::to_vec_pretty(&program).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())?;
    Ok(file)
}
#[tauri::command]
pub fn recordings(window: WebviewWindow, reveal: bool) -> Result<Value, String> {
    execution(&window)?;
    let dir = library()?;
    if reveal {
        Command::new("/usr/bin/open")
            .arg(&dir)
            .spawn()
            .map_err(|e| e.to_string())?;
        return Ok(Value::Null);
    }
    let mut rows = Vec::new();
    for entry in fs::read_dir(&dir).map_err(|e| e.to_string())?.flatten() {
        let path = entry.path();
        if !entry.file_type().is_ok_and(|t| t.is_file()) {
            continue;
        }
        let Some(stamp) = path
            .file_stem()
            .and_then(|f| f.to_str())
            .and_then(|s| s.strip_prefix("Echo-"))
            .and_then(|s| s.parse::<u64>().ok())
        else {
            continue;
        };
        rows.push((stamp, path));
    }
    rows.sort_by_key(|r| std::cmp::Reverse(r.0));
    let mut files = vec![];
    for (time, path) in rows.into_iter().take(100) {
        let file = path.file_name().unwrap().to_string_lossy();
        if file.ends_with(".mp4") {
            files.push(json!({"time":time,"file":file}));
        } else if file.ends_with(".json") && path.metadata().is_ok_and(|m| m.len() < 100_000) {
            if let Some(program) = fs::read(&path)
                .ok()
                .and_then(|v| serde_json::from_slice::<Program>(&v).ok())
                .filter(|p| p.validate().is_ok())
            {
                files.push(json!({"time":time,"file":file,"program":program}));
            }
        }
    }
    Ok(json!({"folder":dir,"files":files}))
}
#[tauri::command]
pub fn play_movie(window: WebviewWindow, time: u64) -> Result<(), String> {
    execution(&window)?;
    let path = library()?.join(format!("Echo-{time}.mp4"));
    if !path.is_file() || path.is_symlink() {
        return Err("影片不存在".into());
    }
    Command::new("/usr/bin/open")
        .arg(path)
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[test]
fn validates_saved_browser_steps() {
    let check = |steps: &str| {
        Program {
            name: "demo".into(),
            scope: "echo:sales".into(),
            steps: steps.to_owned(),
        }
        .validate()
    };
    for invalid in [
        "",
        "wait 10001",
        "fill | x",
        "javascript alert()",
        "click ",
        &"click #a\n".repeat(31),
    ] {
        assert!(check(invalid).is_err());
    }
    assert!(check("fill #region | {{input1}}\nwait 100\nclick #search").is_ok());
}
