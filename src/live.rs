// One workspace agent owns one browser helper. Only the local main view can
// drive it. Browser data goes through a typed IPC channel, never through eval.
use serde_json::{json, Value};
use std::{
    io::{BufRead, BufReader, Write},
    path::Path,
    process::{ChildStdin, Command, Stdio},
    sync::Mutex,
};
use tauri::{ipc::JavaScriptChannelId, Manager, WebviewWindow};

#[derive(Default)]
pub struct Live(Mutex<Option<ChildStdin>>);
impl Live {
    pub fn close(&self) {
        if let Ok(mut slot) = self.0.lock() {
            slot.take();
        }
    }
}

#[tauri::command]
pub fn open_live_copilot(window: WebviewWindow) -> Result<(), String> {
    if !matches!(window.label(), "execution" | "main") {
        return Err("无权打开工作区".into());
    }
    let main = window.get_webview_window("main").ok_or("工作区已关闭")?;
    main.unminimize().map_err(|e| e.to_string())?;
    main.show().map_err(|e| e.to_string())?;
    main.set_focus().map_err(|e| e.to_string())?;
    main.eval("window.openEchoLive?.()")
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn live_workspace(
    window: WebviewWindow,
    state: tauri::State<'_, Live>,
    op: String,
    arg: Option<Value>,
    events: Option<JavaScriptChannelId>,
) -> Result<Value, String> {
    if window.label() != "main" || !cfg!(target_os = "macos") {
        return Err("请使用 macOS 版 Echo 工作空间".into());
    }
    if op == "export" {
        let content = arg
            .as_ref()
            .and_then(Value::as_str)
            .filter(|s| !s.is_empty() && s.len() <= 6_000_000)
            .ok_or("导出内容为空或过长")?;
        let name = format!("Echo-直播复盘-{}.txt", crate::engine::now());
        let file = dirs::download_dir().ok_or("找不到下载目录")?.join(&name);
        std::fs::OpenOptions::new()
            .create_new(true)
            .write(true)
            .open(file)
            .and_then(|mut f| f.write_all(content.as_bytes()))
            .map_err(|e| e.to_string())?;
        return Ok(json!(name));
    }
    if op == "close" {
        state.close();
        return Ok(Value::Null);
    }
    let mut slot = state.0.lock().map_err(|_| "直播服务不可用")?;
    if op == "connect" {
        let events = events
            .ok_or("缺少工作区通道")?
            .channel_on(window.as_ref().clone());
        if slot.is_some() {
            slot.take();
        }
        let runtime = dirs::home_dir()
            .ok_or("没有用户目录")?
            .join("Library/Application Support/dev.echo.live.runtime");
        let source = Path::new(env!("CARGO_MANIFEST_DIR"));
        let root = if cfg!(debug_assertions)
            && source
                .join("live/workspace/node_modules/playwright-core")
                .is_dir()
            && source.join("target/live/venv/bin/python").is_file()
        {
            source
        } else {
            runtime.as_path()
        };
        let node = ["/opt/homebrew/bin/node", "/usr/local/bin/node"]
            .into_iter()
            .find(|n| Path::new(n).is_file())
            .ok_or("请安装 Node.js")?;
        let profile = window
            .path()
            .app_local_data_dir()
            .map_err(|e| e.to_string())?
            .join("live-browser");
        let mut child = Command::new(node)
            .arg(root.join("live/workspace/browser.cjs"))
            .arg(profile)
            .current_dir(root)
            .env_remove("ECHO_MODEL_API_KEY")
            .env_remove("NODE_OPTIONS")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| format!("无法连接直播页，{e}"))?;
        *slot = child.stdin.take();
        let stdout = child.stdout.take().ok_or("直播页输出不可用")?;
        std::thread::spawn(move || {
            for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                if let Ok(msg) = serde_json::from_str::<Value>(&line) {
                    if events.send(msg).is_err() {
                        break;
                    }
                }
            }
            let _ = child.wait();
            let _ = events.send(json!(["disconnected", null]));
        });
        return Ok(Value::Null);
    }
    if !matches!(
        op.as_str(),
        "navigate"
            | "back"
            | "refresh"
            | "rate"
            | "login"
            | "pointerDown"
            | "pointerUp"
            | "sync"
            | "click"
            | "move"
            | "wheel"
            | "text"
            | "key"
            | "start"
            | "stop"
    ) {
        return Err("不支持的直播操作".into());
    }
    let line = json!({"op":op,"arg":arg}).to_string();
    if line.len() > 4096 {
        return Err("输入过长".into());
    }
    writeln!(slot.as_mut().ok_or("请先打开直播副驾")?, "{line}")
        .map_err(|_| "直播页已断开，请重连".to_string())?;
    Ok(Value::Null)
}
