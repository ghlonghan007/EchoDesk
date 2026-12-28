use axum::{
    http::{header, HeaderMap, StatusCode},
    response::{Html, IntoResponse},
    routing::get,
    Router,
};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use hyper::body::Bytes;
use std::{
    process::Command,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tauri::{Manager, WebviewWindow};
use tokio::sync::oneshot;

#[cfg(target_os = "macos")]
pub(crate) async fn capture(browser: WebviewWindow) -> Result<Bytes, String> {
    use std::ffi::c_void;
    extern "C" {
        fn echo_frame(
            view: *mut c_void,
            context: *mut c_void,
            callback: extern "C" fn(*mut c_void, *const u8, usize),
        );
    }
    extern "C" fn receive(context: *mut c_void, data: *const u8, len: usize) {
        // WebKit calls its completion once. Copy before the native buffer expires.
        let tx = unsafe { Box::from_raw(context.cast::<oneshot::Sender<Bytes>>()) };
        let bytes = if data.is_null() || len == 0 {
            Bytes::new()
        } else {
            Bytes::copy_from_slice(unsafe { std::slice::from_raw_parts(data, len) })
        };
        let _ = tx.send(bytes);
    }
    let (tx, rx) = oneshot::channel::<Bytes>();
    browser
        .with_webview(move |webview| {
            // Tauri dispatches this closure to the main thread with a live WKWebView.
            unsafe { echo_frame(webview.inner(), Box::into_raw(Box::new(tx)).cast(), receive) }
        })
        .map_err(|e| e.to_string())?;
    tokio::time::timeout(Duration::from_secs(3), rx)
        .await
        .ok()
        .and_then(Result::ok)
        .filter(|frame| !frame.is_empty())
        .ok_or_else(|| "画面暂不可用".to_string())
}

#[cfg(not(target_os = "macos"))]
pub(crate) async fn capture(_: WebviewWindow) -> Result<Bytes, String> {
    Err("当前平台不支持实时预览".into())
}

#[derive(Default)]
pub struct Sharing(Mutex<Option<Session>>);
struct Session {
    origin: String,
    frame: Arc<Mutex<Option<(Instant, Bytes)>>>,
    // Dropping the session also shuts down the loopback listener.
    _stop: oneshot::Sender<()>,
}
impl Sharing {
    pub fn active(&self) -> bool {
        self.0.lock().is_ok_and(|guard| guard.is_some())
    }
    pub fn check_origin(&self, origin: &str) {
        if let Ok(mut guard) = self.0.lock() {
            if guard
                .as_ref()
                .is_some_and(|session| session.origin != origin)
            {
                guard.take();
            }
        }
    }
    pub fn stop(&self) {
        if let Ok(mut guard) = self.0.lock() {
            guard.take();
        }
    }
}
impl Drop for Session {
    fn drop(&mut self) {
        if let Ok(mut frame) = self.frame.lock() {
            *frame = None;
        }
    }
}
fn execution(window: &WebviewWindow) -> Result<WebviewWindow, String> {
    if window.label() != "execution" {
        return Err("仅限自动化小窗".into());
    }
    window
        .get_webview_window("shared-browser")
        .ok_or_else(|| "请先打开浏览器小窗".into())
}

#[tauri::command]
pub async fn browser_frame(
    window: WebviewWindow,
    origin: String,
    revision: Option<u64>,
) -> Result<tauri::ipc::Response, String> {
    if window.label() != "execution" {
        return Err("仅限自动化小窗".into());
    }
    let sharing = window.state::<Sharing>();
    // A capture that started before sharing or during an old session must stay private.
    let target = sharing
        .0
        .lock()
        .map_err(|_| "共享不可用")?
        .as_ref()
        .map(|s| s.frame.clone());
    let bytes = if let Some(bridge) = window.state::<crate::chrome::Chrome>().current() {
        bridge.frame(&origin)?
    } else {
        let browser = execution(&window)?;
        let state = window.state::<crate::browser_automation::BrowserAutomation>();
        let url = browser.url().map_err(|e| e.to_string())?;
        if revision.is_none()
            || state.revision(&url) != revision
            || url.origin().ascii_serialization() != origin
        {
            return Err("浏览器来源已切换".into());
        }
        let frame = capture(browser.clone()).await?;
        let after = browser.url().map_err(|e| e.to_string())?;
        if url != after || state.revision(&after) != revision {
            return Err("页面已切换".into());
        }
        frame
    };
    window
        .state::<crate::recording::Recorder>()
        .frame(&origin, &bytes);
    if let Some(target) = target {
        let guard = sharing.0.lock().map_err(|_| "共享不可用")?;
        if guard
            .as_ref()
            .is_some_and(|session| Arc::ptr_eq(&session.frame, &target))
        {
            *target.lock().map_err(|_| "共享不可用")? = Some((Instant::now(), bytes.clone()));
        }
    }
    Ok(tauri::ipc::Response::new(bytes.to_vec()))
}

#[tauri::command]
pub async fn share_browser(
    window: WebviewWindow,
    enabled: bool,
    origin: String,
) -> Result<(), String> {
    if window.label() != "execution" {
        return Err("仅限自动化小窗".into());
    }
    let sharing = window.state::<Sharing>();
    sharing.stop();
    if !enabled {
        return Ok(());
    }
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|e| e.to_string())?;
    let host = listener
        .local_addr()
        .map_err(|e| e.to_string())?
        .to_string();
    let mut random = [0; 32];
    getrandom::fill(&mut random).map_err(|_| "无法创建本机观看链接")?;
    let token = URL_SAFE_NO_PAD.encode(random);
    let url = format!("http://{host}/#{token}");
    let frame = Arc::new(Mutex::new(None));
    let (stop, rx) = oneshot::channel();
    if let Some(bridge) = window.state::<crate::chrome::Chrome>().current() {
        bridge.frame(&origin)?;
    } else if execution(&window)?
        .url()
        .map_err(|e| e.to_string())?
        .origin()
        .ascii_serialization()
        != origin
    {
        return Err("网页已切换，请确认后重新共享".into());
    }
    *sharing.0.lock().map_err(|_| "共享不可用")? = Some(Session {
        origin,
        frame: frame.clone(),
        _stop: stop,
    });
    let routes = Router::new()
        .route(
            "/",
            get(|| async { Html(include_str!("../web/viewer.html")) }),
        )
        .route(
            "/frame",
            get(move |headers: HeaderMap| async move {
                if headers.get(header::HOST).is_none_or(|v| v != host.as_str())
                    || headers
                        .get("x-echo-view")
                        .is_none_or(|v| v != token.as_str())
                {
                    return StatusCode::FORBIDDEN.into_response();
                }
                let latest = frame.lock().ok().and_then(|guard| guard.clone());
                if let Some((_, bytes)) =
                    latest.filter(|(time, _)| time.elapsed() < Duration::from_secs(4))
                {
                    (
                        [
                            (header::CONTENT_TYPE, "image/jpeg"),
                            (header::CACHE_CONTROL, "no-store"),
                        ],
                        bytes,
                    )
                        .into_response()
                } else {
                    StatusCode::NO_CONTENT.into_response()
                }
            }),
        );
    tokio::spawn(async move {
        let _ = axum::serve(listener, routes)
            .with_graceful_shutdown(async {
                let _ = rx.await;
            })
            .await;
    });
    if !Command::new("/usr/bin/open")
        .arg(url)
        .status()
        .is_ok_and(|s| s.success())
    {
        sharing.stop();
        return Err("无法打开本机观看页".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sharing_ends_and_forgets_frames_when_leaving_site_or_stopping() {
        for manual in [true, false] {
            let (stop, mut stopped) = oneshot::channel();
            let frame = Arc::new(Mutex::new(Some((
                Instant::now(),
                Bytes::from_static(b"frame"),
            ))));
            let sharing = Sharing(Mutex::new(Some(Session {
                origin: "https://example.org".into(),
                frame: frame.clone(),
                _stop: stop,
            })));
            sharing.check_origin("https://example.org");
            assert!(sharing.active());
            assert!(frame.lock().unwrap().is_some());
            if manual {
                sharing.stop();
            } else {
                sharing.check_origin("https://other.example.org");
            }
            assert!(!sharing.active());
            assert!(frame.lock().unwrap().is_none());
            assert_eq!(
                stopped.try_recv(),
                Err(oneshot::error::TryRecvError::Closed)
            );
        }
    }
}
