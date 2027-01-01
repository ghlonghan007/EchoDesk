mod browser_automation;
mod chrome;
mod engine;
mod live;
mod mcp;
mod memory;
mod model;
mod preview;
mod recording;
mod service;
mod sheets;
mod window_capture;

use engine::{now, EXAMPLES};
use http_body_util::{BodyExt, Full, Limited};
use hyper::{body::Bytes, client::conn::http1, Request};
use hyper_util::rt::TokioIo;
use serde_json::{json, Value};
use service::{address, origin};
use std::{
    fs,
    io::Write,
    process::{Command, Stdio},
    time::Duration,
};
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

async fn call(payload: Value) -> Result<Value, String> {
    let request = async {
        let stream = tokio::net::TcpStream::connect(address())
            .await
            .map_err(|_| "本机服务未启动")?;
        let (mut sender, conn) = http1::handshake(TokioIo::new(stream))
            .await
            .map_err(|e| e.to_string())?;
        tokio::spawn(async move {
            let _ = conn.await;
        });
        let builder = if payload.is_null() {
            Request::get("/health")
        } else {
            Request::post("/desktop/api")
        };
        let request = builder
            .header("Host", address())
            .header("Content-Type", "application/json")
            .header("X-Echo-Local", "1")
            .header("Connection", "close")
            .body(Full::new(Bytes::from(if payload.is_null() {
                String::new()
            } else {
                payload.to_string()
            })))
            .unwrap();
        let response = sender
            .send_request(request)
            .await
            .map_err(|e| e.to_string())?;
        let ok = response.status().is_success();
        let bytes = Limited::new(response.into_body(), 4 * 1024 * 1024)
            .collect()
            .await
            .map_err(|e| e.to_string())?
            .to_bytes();
        if !ok {
            return Err(String::from_utf8_lossy(&bytes).into_owned());
        }
        serde_json::from_slice(&bytes).map_err(|e| e.to_string())
    };
    tokio::time::timeout(Duration::from_secs(3), request)
        .await
        .map_err(|_| "Echo 本机服务连接超时".to_string())?
}

async fn ensure_service() -> Result<(), String> {
    let ok = |v: &Value| v["service"] == "echo-local" && v["version"] == env!("CARGO_PKG_VERSION");
    if let Ok(v) = call(Value::Null).await {
        return if ok(&v) {
            Ok(())
        } else {
            Err(format!(
                "{} 已被占用，请关闭旧版 Echo 和本机服务，或用独立模式启动",
                address()
            ))
        };
    }
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let mut child = Command::new(exe)
        .env_remove("ECHO_MODEL_API_KEY")
        .arg("--serve")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| e.to_string())?;
    std::thread::spawn(move || {
        let _ = child.wait();
    });
    for _ in 0..45 {
        tokio::time::sleep(Duration::from_millis(100)).await;
        if call(Value::Null).await.as_ref().is_ok_and(ok) {
            return Ok(());
        }
    }
    Err(format!(
        "Echo 本机服务启动失败，请检查 {} 及任务文件",
        address()
    ))
}
#[tauri::command]
async fn bootstrap(
    window: tauri::WebviewWindow,
    models: tauri::State<'_, model::Service>,
) -> Result<Value, String> {
    ensure_service().await?;
    let mut boot = call(json!({"cmd":"bootstrap"})).await?;
    boot["agentMemory"] = json!(true);
    if window.label() == "main" {
        boot["modelService"] = models.status();
    }
    boot["taskProfile"] = json!(address());
    if let Some(dir) = std::env::var_os("ECHO_DATA_DIR") {
        use std::hash::{DefaultHasher, Hash, Hasher};
        let mut hash = DefaultHasher::new();
        dir.hash(&mut hash);
        boot["taskProfile"] = json!(format!("{}-{:x}", address(), hash.finish()));
    }
    Ok(boot)
}
#[tauri::command]
async fn snapshot(window: tauri::WebviewWindow, revision: u64) -> Result<Value, String> {
    let v = call(json!({"cmd":"snapshot","revision":revision})).await?;
    if v["focus"].is_u64() {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
    Ok(v)
}
#[tauri::command]
async fn change(request: Value) -> Result<Value, String> {
    call(json!({"cmd":"change","request":request})).await
}
#[tauri::command]
async fn switch_window(admin: bool, id: Option<u64>) -> Result<(), String> {
    if !admin {
        return Ok(());
    }
    ensure_service().await?;
    let url = match id {
        Some(id) => format!("{}/#review={id}", origin()),
        None => format!("{}/", origin()),
    };
    let status = Command::new("/usr/bin/open")
        .arg(&url)
        .status()
        .map_err(|e| e.to_string())?;
    if status.success() {
        Ok(())
    } else {
        Err(format!("请用浏览器打开 {url}"))
    }
}
fn parse_web_url(url: &str) -> Result<tauri::Url, String> {
    let parsed =
        tauri::Url::parse(url.trim()).map_err(|_| "请输入完整的 http 或 https 地址".to_string())?;
    if !matches!(parsed.scheme(), "http" | "https")
        || parsed.host_str().is_none()
        || !parsed.username().is_empty()
        || parsed.password().is_some()
    {
        return Err("仅支持不含账号密码的 http 或 https 地址".into());
    }
    Ok(parsed)
}

#[tauri::command]
async fn open_browser_window(window: tauri::WebviewWindow, url: String) -> Result<(), String> {
    if !matches!(window.label(), "main" | "execution") {
        return Err("请从 Echo 打开网页".into());
    }
    let app = window.app_handle().clone();
    let url = if url.trim().is_empty() {
        format!("{}/sales", origin())
    } else {
        url
    };
    let parsed = parse_web_url(&url)?;
    window_capture::reset();
    window.state::<chrome::Chrome>().stop();
    window.state::<preview::Sharing>().stop();
    app.state::<mcp::Agent>().revoke();
    app.state::<browser_automation::BrowserAutomation>()
        .loading(false);
    if let Some(window) = app.get_webview_window("shared-browser") {
        window.navigate(parsed).map_err(|e| e.to_string())?;
        window.unminimize().map_err(|e| e.to_string())?;
        window.show().map_err(|e| e.to_string())?;
        window.set_focus().map_err(|e| e.to_string())?;
    } else {
        let browser_app = app.clone();
        WebviewWindowBuilder::new(&app, "shared-browser", WebviewUrl::External(parsed))
            .title("Echo · 可共享浏览器")
            .on_page_load(|w, event| {
                let ready = matches!(event.event(), tauri::webview::PageLoadEvent::Finished);
                w.state::<browser_automation::BrowserAutomation>()
                    .loading(ready);
                if !ready && w.state::<chrome::Chrome>().current().is_none() {
                    w.state::<mcp::Agent>().revoke();
                }
            })
            .on_navigation(move |url| {
                if browser_app.state::<chrome::Chrome>().current().is_none() {
                    browser_app
                        .state::<preview::Sharing>()
                        .check_origin(&url.origin().ascii_serialization());
                }
                matches!(url.scheme(), "http" | "https")
                    && url.username().is_empty()
                    && url.password().is_none()
            })
            .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny)
            .position(34., 80.)
            .inner_size(786.0, 505.0)
            .min_inner_size(360.0, 260.0)
            .build()
            .map_err(|e| e.to_string())?;
    }
    if window.label() == "execution" {
        window.set_focus().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
async fn open_execution_window(
    window: tauri::WebviewWindow,
    id: Option<u64>,
    configure: Option<bool>,
    windows: Option<bool>,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err("请从 Echo 主窗口打开".into());
    }
    let app = window.app_handle().clone();
    let configure = configure.unwrap_or(false);
    let windows = windows.unwrap_or(false);
    if let Some(window) = app.get_webview_window("execution") {
        window.unminimize().map_err(|e| e.to_string())?;
        window.show().map_err(|e| e.to_string())?;
        window
            .eval(format!(
                "window.selectTask?.({}, {configure}, {windows})",
                id.unwrap_or_default()
            ))
            .map_err(|e| e.to_string())?;
        window.set_focus().map_err(|e| e.to_string())?;
        return Ok(());
    }
    if let Some(id) = id {
        let board = call(json!({"cmd":"monitor_snapshot"})).await?;
        if !board["board"]["tasks"]
            .as_array()
            .is_some_and(|tasks| tasks.iter().any(|task| task["id"].as_u64() == Some(id)))
        {
            return Err("任务不存在".into());
        }
    }
    let id = id.unwrap_or_default();
    let (x, y) = window
        .current_monitor()
        .ok()
        .flatten()
        .map(|monitor| {
            let area = monitor.work_area();
            let scale = monitor.scale_factor();
            (
                (area.position.x as f64 + area.size.width as f64) / scale - 640.,
                (area.position.y as f64 + area.size.height as f64) / scale - 558.,
            )
        })
        .unwrap_or((640., 180.));
    WebviewWindowBuilder::new(
        &app,
        "execution",
        WebviewUrl::App(
            format!("execution.html?id={id}&configure={configure}&windows={windows}").into(),
        ),
    )
    .title("Echo · 自动化小窗")
    .inner_size(616., 518.)
    .title_bar_style(tauri::TitleBarStyle::Overlay)
    .hidden_title(true)
    .position(x, y)
    .min_inner_size(505., 395.)
    .always_on_top(true)
    .build()
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn monitor_snapshot() -> Result<Value, String> {
    call(json!({"cmd":"monitor_snapshot"})).await
}

#[tauri::command]
async fn export_document(app: tauri::AppHandle, id: u64) -> Result<String, String> {
    let dir = app.path().download_dir().map_err(|e| e.to_string())?;
    let v = call(json!({"cmd":"document","id":id})).await?;
    let title = &EXAMPLES
        .get(v["k"].as_u64().ok_or("找不到文档")? as usize)
        .ok_or("无效的文档")?
        .3;
    let text = v["text"].as_str().ok_or("文档内容为空")?;
    let file = format!("Echo-{title}-{}.md", now());
    let mut f = fs::OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(dir.join(&file))
        .map_err(|e| e.to_string())?;
    f.write_all(text.as_bytes()).map_err(|e| e.to_string())?;
    Ok(file)
}
fn main() {
    if let Some(arg) = std::env::args().nth(1) {
        if arg == "--mcp" {
            return mcp::stdio();
        }
        if matches!(arg.as_str(), "--serve" | "--stop" | "--health") {
            let rt = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
                .unwrap();
            if arg == "--serve" {
                if let Err(e) = rt.block_on(service::serve()) {
                    eprintln!("Echo Web: {e}");
                    std::process::exit(1)
                }
            } else {
                let request = if arg == "--stop" {
                    json!({"cmd":"stop_service"})
                } else {
                    Value::Null
                };
                match rt.block_on(call(request)) {
                    Ok(v) => println!("{v}"),
                    Err(e) => {
                        eprintln!("{e}");
                        std::process::exit(1)
                    }
                }
            }
            return;
        }
    }
    tauri::Builder::default()
        .manage(model::Service::from_env())
        .manage(mcp::Agent::default())
        .manage(live::Live::default())
        .manage(recording::Recorder::default())
        .manage(preview::Sharing::default())
        .manage(chrome::Chrome::default())
        .manage(browser_automation::BrowserAutomation::default())
        .on_window_event(|w, event| {
            if matches!(event, tauri::WindowEvent::Destroyed) {
                let chrome = w.state::<chrome::Chrome>();
                if matches!(w.label(), "main" | "execution") {
                    window_capture::reset();
                    w.state::<mcp::Agent>().revoke();
                    let _ = w.state::<recording::Recorder>().close();
                }
                if w.label() == "execution" {
                    chrome.stop();
                    w.state::<preview::Sharing>().stop();
                } else if w.label() == "shared-browser" && chrome.current().is_none() {
                    w.state::<mcp::Agent>().revoke();
                    w.state::<preview::Sharing>().stop();
                }
            }
            if w.label() == "main" && matches!(event, tauri::WindowEvent::Destroyed) {
                w.state::<live::Live>().close();
                w.app_handle().exit(0)
            }
        })
        .invoke_handler(tauri::generate_handler![
            bootstrap,
            memory::agent_memory,
            model::model_service,
            snapshot,
            change,
            switch_window,
            export_document,
            open_browser_window,
            window_capture::native_window,
            window_capture::native_frame,
            window_capture::native_control,
            live::open_live_copilot,
            live::live_workspace,
            chrome::open_chrome,
            chrome::pair_chrome,
            chrome::reveal_extension,
            chrome::stop_chrome,
            open_execution_window,
            monitor_snapshot,
            mcp::agent_access,
            mcp::agent_sync,
            sheets::sheet_demo,
            sheets::sheet_open,
            sheets::sheet_export,
            sheets::sheet_frame,
            recording::movie,
            recording::save_program,
            recording::recordings,
            recording::play_movie,
            browser_automation::collect_steps,
            preview::browser_frame,
            preview::share_browser,
            browser_automation::browser_action,
            browser_automation::focus_browser,
            browser_automation::browser_location
        ])
        .run(tauri::generate_context!())
        .expect("无法启动 Echo");
}
