mod engine;
mod service;

use engine::{now, EXAMPLES};
use http_body_util::{BodyExt, Full, Limited};
use hyper::{body::Bytes, client::conn::http1, Request};
use hyper_util::rt::TokioIo;
use serde_json::{json, Value};
use service::{ADDRESS, ORIGIN};
use std::{
    fs,
    io::Write,
    process::{Command, Stdio},
    time::Duration,
};
use tauri::Manager;

async fn call(payload: Value) -> Result<Value, String> {
    let request = async {
        let stream = tokio::net::TcpStream::connect(ADDRESS)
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
            .header("Host", ADDRESS)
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
            Err("17873 端口已被另一服务占用".into())
        };
    }
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let mut child = Command::new(exe)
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
    Err("Echo 本机服务启动失败，请检查 17873 端口及任务文件".into())
}
#[tauri::command]
async fn bootstrap() -> Result<Value, String> {
    ensure_service().await?;
    call(json!({"cmd":"bootstrap"})).await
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
        Some(id) => format!("{ORIGIN}/#review={id}"),
        None => format!("{ORIGIN}/"),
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
        .on_window_event(|w, event| {
            if w.label() == "main" && matches!(event, tauri::WindowEvent::Destroyed) {
                w.app_handle().exit(0)
            }
        })
        .invoke_handler(tauri::generate_handler![
            bootstrap,
            snapshot,
            change,
            switch_window,
            export_document
        ])
        .run(tauri::generate_context!())
        .expect("无法启动 Echo");
}
