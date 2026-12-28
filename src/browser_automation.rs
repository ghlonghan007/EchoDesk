use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::time::Duration;
use tauri::{Manager, WebviewWindow};

#[derive(Default)]
pub struct BrowserAutomation(tokio::sync::Mutex<()>);

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum BrowserAction {
    Highlight,
    Click,
    Fill,
}

fn browser(window: &WebviewWindow) -> Result<Option<WebviewWindow>, String> {
    if window.label() != "execution" {
        return Err("只能从自动化小窗执行".into());
    }
    Ok(window.get_webview_window("shared-browser"))
}

#[tauri::command]
pub async fn browser_action(
    window: WebviewWindow,
    action: BrowserAction,
    selector: String,
    value: Option<String>,
    origin: String,
) -> Result<(), String> {
    let selector = selector.trim();
    let value = value.unwrap_or_default();
    if selector.is_empty() || selector.len() > 512 || value.len() > 4096 {
        return Err("选择器或输入内容无效".into());
    }
    let state = window.state::<BrowserAutomation>();
    let _guard = state.0.try_lock().map_err(|_| "已有步骤正在执行")?;
    if window.label() != "execution" {
        return Err("仅限自动化小窗".into());
    }
    let args = json!({"action":action,"selector":selector,"value":value,"origin":origin});
    let result = if let Some(bridge) = window.state::<crate::chrome::Chrome>().current() {
        Some(bridge.action(&origin, args).await?)
    } else {
        let browser = browser(&window)?.ok_or("请先打开浏览器小窗")?;
        let url = browser.url().map_err(|e| e.to_string())?;
        if !matches!(url.scheme(), "http" | "https") || url.origin().ascii_serialization() != origin
        {
            return Err("网页已切换，请检查后重新开始".into());
        }

        let source = format!("({})({args})", include_str!("action.js"));
        let (tx, mut rx) = tokio::sync::mpsc::channel(1);
        browser
            .eval_with_callback(source, move |raw| {
                let _ = tx.try_send(raw);
            })
            .map_err(|e| e.to_string())?;
        tokio::time::timeout(Duration::from_secs(5), rx.recv())
            .await
            .ok()
            .flatten()
            .and_then(|raw| serde_json::from_str::<String>(&raw).ok())
    };
    match result.as_deref() {
        Some("ok") => Ok(()),
        Some("invalid_selector") => Err("CSS 选择器无效".into()),
        Some("not_found") => Err("未找到匹配的元素".into()),
        Some("not_editable") => Err("无法填写该文本框".into()),
        Some("unavailable") => Err("目标已禁用或不可见".into()),
        Some("moved") => Err("网页已切换，请检查后重新开始".into()),
        _ => Err("未收到网页回执，请核对页面后再试".into()),
    }
}

#[tauri::command]
pub async fn browser_location(window: WebviewWindow) -> Result<Option<Value>, String> {
    if window.label() != "execution" {
        return Err("仅限自动化小窗".into());
    }
    if let Some(bridge) = window.state::<crate::chrome::Chrome>().current() {
        let mut info = bridge.location()?;
        let sharing = window.state::<crate::preview::Sharing>();
        sharing.check_origin(info["origin"].as_str().unwrap_or_default());
        info["sharing"] = json!(sharing.active());
        return Ok(Some(info));
    }
    let Some(browser) = browser(&window)? else {
        return Ok(None);
    };
    let url = browser.url().map_err(|e| e.to_string())?;
    if !matches!(url.scheme(), "http" | "https") {
        return Ok(None);
    }
    Ok(Some(
        json!({"origin":url.origin().ascii_serialization(),"path":url.path(),
        "sample":url.as_str()==format!("{}/sales",crate::service::origin()),
        "sharing":window.state::<crate::preview::Sharing>().active()}),
    ))
}

#[tauri::command]
pub async fn focus_browser(window: WebviewWindow) -> Result<(), String> {
    if window.label() != "execution" {
        return Err("仅限自动化小窗".into());
    }
    if window.state::<crate::chrome::Chrome>().current().is_some() {
        return std::process::Command::new("/usr/bin/open")
            .args(["-a", "Google Chrome"])
            .status()
            .ok()
            .filter(|s| s.success())
            .map(|_| ())
            .ok_or("无法切换到 Chrome".into());
    }
    let browser = browser(&window)?.ok_or("请先打开浏览器小窗")?;
    browser.unminimize().map_err(|e| e.to_string())?;
    browser.show().map_err(|e| e.to_string())?;
    browser.set_focus().map_err(|e| e.to_string())
}
