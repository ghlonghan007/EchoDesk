//! Chrome owns profile selection, permissions and the tab stream. Echo receives
//! only images from the user's selected tab or application window on a short-lived loopback origin.
use axum::{
    body::Bytes,
    extract::{DefaultBodyLimit, State},
    http::{header, HeaderMap, StatusCode},
    middleware::{self, Next},
    response::{Html, Response},
    routing::{get, post},
    Json, Router,
};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use serde_json::{json, Value};
use std::{
    path::PathBuf,
    process::{Command, Stdio},
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tauri::{Manager, WebviewWindow};
use tokio::sync::oneshot;

#[derive(Default)]
pub struct Chrome(Mutex<Option<Connection>>);
struct Connection {
    bridge: Arc<Bridge>,
    _close: oneshot::Sender<()>,
}
pub struct Bridge {
    host: String,
    token: String,
    state: Mutex<Stream>,
    desktop: bool,
}
#[derive(Default)]
struct Stream {
    frame: Option<(Instant, Bytes)>,
    sample: bool,
    generation: u64,
    next_id: u64,
    pending: Option<Step>,
    ended: bool,
}
struct Step {
    args: Option<Value>,
    reply: oneshot::Sender<String>,
    expires: Instant,
}
impl Stream {
    fn clear(&mut self) {
        self.frame = None;
        self.sample = false;
        self.pending = None;
        self.generation += 1;
    }
    fn expire(&mut self) {
        if self
            .frame
            .as_ref()
            .is_some_and(|(t, _)| t.elapsed() > Duration::from_secs(5))
        {
            self.clear();
        }
    }
}
impl Chrome {
    pub fn stop(&self) {
        if let Ok(mut current) = self.0.lock() {
            if let Some(conn) = current.take() {
                if let Ok(mut state) = conn.bridge.state.lock() {
                    state.ended = true;
                    state.clear();
                }
            }
        }
    }
    pub fn current(&self) -> Option<Arc<Bridge>> {
        self.0.lock().ok()?.as_ref().map(|c| c.bridge.clone())
    }
}
impl Bridge {
    fn id(&self, state: &Stream) -> String {
        format!("chrome://{}/{}", self.host, state.generation)
    }
    pub fn location(&self) -> Result<Value, String> {
        let mut s = self.state.lock().map_err(|_| "投屏状态不可用")?;
        s.expire();
        Ok(
            json!({"chrome":true,"desktop":self.desktop,"origin":self.id(&s),"sample":s.sample,
            "live":s.frame.is_some(),"ended":s.ended}),
        )
    }
    pub fn frame(&self, id: &str) -> Result<Bytes, String> {
        let mut s = self.state.lock().map_err(|_| "投屏状态不可用")?;
        s.expire();
        if self.id(&s) != id {
            return Err("投屏来源已切换".into());
        }
        s.frame
            .as_ref()
            .map(|(_, bytes)| bytes.clone())
            .ok_or("等待 Chrome 标签页".into())
    }
    pub async fn action(&self, id: &str, args: Value) -> Result<String, String> {
        let (tx, rx) = oneshot::channel();
        {
            let mut s = self.state.lock().map_err(|_| "投屏状态不可用")?;
            s.expire();
            if !s.sample || self.id(&s) != id {
                return Err("此 Chrome 标签页仅支持观看".into());
            }
            s.next_id += 1;
            s.pending = Some(Step {
                args: Some(args),
                reply: tx,
                expires: Instant::now() + Duration::from_secs(4),
            });
        }
        tokio::time::timeout(Duration::from_secs(5), rx)
            .await
            .ok()
            .and_then(Result::ok)
            .ok_or("操作没有收到回执，请检查页面".into())
    }
    fn authorized(&self, headers: &HeaderMap) -> bool {
        headers
            .get(header::HOST)
            .is_some_and(|h| h == self.host.as_str())
            && headers
                .get(header::ORIGIN)
                .is_some_and(|h| h == format!("http://{}", self.host).as_str())
            && headers
                .get("x-echo-cast")
                .is_some_and(|h| h == self.token.as_str())
    }
}
async fn receive(
    State(bridge): State<Arc<Bridge>>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Json<Value>, StatusCode> {
    if !bridge.authorized(&headers) {
        return Err(StatusCode::FORBIDDEN);
    }
    let mut s = bridge
        .state
        .lock()
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    if s.ended {
        return Err(StatusCode::GONE);
    }
    let kind = headers
        .get("x-echo-event")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    match kind {
        "stop" | "end" => {
            s.clear();
            s.ended = kind == "end";
        }
        "frame" => {
            if !body.starts_with(&[0xff, 0xd8, 0xff]) || !body.ends_with(&[0xff, 0xd9]) {
                return Err(StatusCode::BAD_REQUEST);
            }
            let sample = !bridge.desktop && headers.get("x-echo-sample").is_some_and(|h| h == "1");
            if sample != s.sample {
                s.clear();
            }
            s.sample = sample;
            s.frame = Some((Instant::now(), body));
            let id = s.next_id;
            if let Some(step) = &mut s.pending {
                if step.expires > Instant::now() && !step.reply.is_closed() {
                    if let Some(args) = step.args.take() {
                        return Ok(Json(json!({"id":id,"args":args})));
                    }
                }
            }
        }
        "reply" => {
            let result: Value =
                serde_json::from_slice(&body).map_err(|_| StatusCode::BAD_REQUEST)?;
            if result["id"].as_u64() == Some(s.next_id) {
                if let Some(step) = s.pending.take() {
                    let _ = step
                        .reply
                        .send(result["result"].as_str().unwrap_or("error").to_owned());
                }
            }
        }
        "ping" => (),
        _ => return Err(StatusCode::BAD_REQUEST),
    }
    Ok(Json(json!({})))
}

async fn protect(req: axum::extract::Request, next: Next) -> Response {
    let mut res = next.run(req).await;
    let headers = res.headers_mut();
    headers.insert(header::CACHE_CONTROL, "no-store".parse().unwrap());
    headers.insert("referrer-policy", "no-referrer".parse().unwrap());
    headers.insert("x-content-type-options", "nosniff".parse().unwrap());
    headers.insert("content-security-policy","default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'none'".parse().unwrap());
    res
}

fn routes(bridge: Arc<Bridge>) -> Router {
    const JS: [(header::HeaderName, &str); 1] =
        [(header::CONTENT_TYPE, "text/javascript; charset=utf-8")];
    const CSS: [(header::HeaderName, &str); 1] =
        [(header::CONTENT_TYPE, "text/css; charset=utf-8")];
    Router::new()
        .route(
            "/",
            get(|| async { Html(include_str!("../web/cast.html")) }),
        )
        .route(
            "/cast.css",
            get(|| async { (CSS, include_str!("../web/cast.css")) }),
        )
        .route(
            "/cast.js",
            get(|| async { (JS, include_str!("../web/cast.js")) }),
        )
        .route(
            "/sales",
            get(|| async {
                Html(format!(
                    "{}<script src='/sample.js'></script>",
                    include_str!("../web/sales.html")
                ))
            }),
        )
        .route(
            "/sales.css",
            get(|| async { (CSS, include_str!("../web/sales.css")) }),
        )
        .route(
            "/sales.js",
            get(|| async { (JS, include_str!("../web/sales.js")) }),
        )
        .route(
            "/sample.js",
            get(|| async {
                (
                    JS,
                    format!(
                        "const perform = {};\nconst record = {};\n{}",
                        include_str!("action.js"),
                        include_str!("record.js"),
                        include_str!("../web/sample.js")
                    ),
                )
            }),
        )
        .route("/cast", post(receive))
        .layer(DefaultBodyLimit::max(1024 * 1024))
        .layer(middleware::from_fn(protect))
        .with_state(bridge)
}

// No profile flags, debug port, cookie access or separate user-data directory.
// Chrome routes this request to the running regular-profile instance.
fn launch(urls: &[String]) -> Result<(), String> {
    let relative = "Google Chrome.app/Contents/MacOS/Google Chrome";
    let path = [
        Some(PathBuf::from("/Applications")),
        dirs::home_dir().map(|p| p.join("Applications")),
    ]
    .into_iter()
    .flatten()
    .map(|p| p.join(relative))
    .find(|p| p.is_file())
    .ok_or("未找到 Google Chrome，请安装到「应用程序」或选择 Echo 浏览器")?;
    let mut child = Command::new(path)
        .arg("--new-window")
        .args(urls)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("打开 Chrome 失败：{e}"))?;
    std::thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(())
}

#[tauri::command]
pub async fn open_chrome(
    window: WebviewWindow,
    url: String,
    existing: bool,
    desktop: Option<bool>,
) -> Result<(), String> {
    if !matches!(window.label(), "execution" | "main") {
        return Err("请从 Echo 打开".into());
    }
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|e| e.to_string())?;
    let host = listener
        .local_addr()
        .map_err(|e| e.to_string())?
        .to_string();
    let mut random = [0; 32];
    getrandom::fill(&mut random).map_err(|_| "无法创建投屏连接")?;
    let token = URL_SAFE_NO_PAD.encode(random);
    let desktop = desktop.unwrap_or(false);
    let mode = if desktop {
        "window"
    } else if existing {
        "tabs"
    } else if url.trim().is_empty() {
        "sample"
    } else {
        "new"
    };
    let mut urls = vec![format!("http://{host}/?mode={mode}#{token}")];
    if !existing && !desktop {
        urls.push(if mode == "sample" {
            format!("http://{host}/sales")
        } else {
            crate::parse_web_url(&url)?.to_string()
        });
    }
    let bridge = Arc::new(Bridge {
        host,
        token,
        desktop,
        state: Mutex::default(),
    });
    let (tx, rx) = oneshot::channel();
    let router = routes(bridge.clone());
    tokio::spawn(async move {
        let _ = axum::serve(listener, router)
            .with_graceful_shutdown(async {
                let _ = rx.await;
            })
            .await;
    });
    launch(&urls)?;
    window.state::<crate::mcp::Agent>().revoke();
    let chrome = window.state::<Chrome>();
    chrome.stop();
    window.state::<crate::preview::Sharing>().stop();
    *chrome.0.lock().map_err(|_| "投屏不可用")? = Some(Connection { bridge, _close: tx });
    Ok(())
}

#[tauri::command]
pub fn stop_chrome(window: WebviewWindow) -> Result<(), String> {
    if window.label() != "execution" {
        return Err("请从画中画停止".into());
    }
    window.state::<Chrome>().stop();
    window.state::<crate::preview::Sharing>().stop();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn session() -> (Arc<Bridge>, HeaderMap) {
        let bridge = Arc::new(Bridge {
            host: "127.0.0.1:43219".into(),
            token: "test-only".into(),
            desktop: false,
            state: Mutex::default(),
        });
        let mut headers = HeaderMap::new();
        headers.insert(header::HOST, bridge.host.parse().unwrap());
        headers.insert(
            header::ORIGIN,
            format!("http://{}", bridge.host).parse().unwrap(),
        );
        headers.insert("x-echo-cast", bridge.token.parse().unwrap());
        headers.insert("x-echo-event", "frame".parse().unwrap());
        (bridge, headers)
    }
    const JPEG: &[u8] = &[0xff, 0xd8, 0xff, 0xd9];

    #[test]
    fn invalid_requests_never_replace_a_frame() {
        let (bridge, headers) = session();
        for key in ["host", "origin", "x-echo-cast"] {
            let mut h = headers.clone();
            h.remove(key);
            assert!(!bridge.authorized(&h));
            h.insert(key, "wrong".parse().unwrap());
            assert!(!bridge.authorized(&h));
        }
        assert!(bridge.authorized(&headers));
        let result = tauri::async_runtime::block_on(receive(
            State(bridge.clone()),
            headers,
            Bytes::from_static(b"oops"),
        ));
        assert_eq!(result.unwrap_err(), StatusCode::BAD_REQUEST);
        assert_eq!(bridge.location().unwrap()["live"], false);
    }

    #[test]
    fn tab_switch_revokes_access_and_rejects_automation_on_existing_tabs() {
        tauri::async_runtime::block_on(async {
            let (bridge, mut headers) = session();
            let post =
                |h: &HeaderMap| receive(State(bridge.clone()), h.clone(), Bytes::from_static(JPEG));
            let _ = post(&headers).await.unwrap();
            let location = bridge.location().unwrap();
            let old = location["origin"].as_str().unwrap();
            assert_eq!(bridge.frame(old).unwrap().as_ref(), JPEG);
            assert!(bridge.action(old, json!({})).await.is_err());
            headers.insert("x-echo-event", "stop".parse().unwrap());
            let _ = post(&headers).await.unwrap();
            assert!(bridge.frame(old).is_err());
            headers.insert("x-echo-event", "frame".parse().unwrap());
            headers.insert("x-echo-sample", "1".parse().unwrap());
            let _ = post(&headers).await.unwrap();
            assert!(bridge.frame(old).is_err());
            assert!(bridge.action(old, json!({})).await.is_err());
            let loc = bridge.location().unwrap();
            assert_eq!(loc["sample"], true);
            let current = loc["origin"].as_str().unwrap();
            assert!(bridge.frame(current).is_ok());
            bridge.state.lock().unwrap().frame.as_mut().unwrap().0 -= Duration::from_secs(6);
            assert!(bridge.frame(current).is_err());
            headers.insert("x-echo-event", "end".parse().unwrap());
            let _ = post(&headers).await.unwrap();
            assert_eq!(post(&headers).await.unwrap_err(), StatusCode::GONE);
        })
    }

    #[test]
    fn desktop_windows_never_accept_demo_commands() {
        let (mut bridge, mut headers) = session();
        Arc::get_mut(&mut bridge).unwrap().desktop = true;
        headers.insert("x-echo-sample", "1".parse().unwrap());
        tauri::async_runtime::block_on(async {
            let _ = receive(State(bridge.clone()), headers, Bytes::from_static(JPEG))
                .await
                .unwrap();
            let loc = bridge.location().unwrap();
            assert_eq!(loc["desktop"], true);
            assert_eq!(loc["sample"], false);
            let id = loc["origin"].as_str().unwrap();
            assert!(bridge.frame(id).is_ok());
            assert!(bridge.action(id, json!({"action":"click"})).await.is_err());
        });
    }

    #[test]
    fn rejects_non_web_and_credential_urls() {
        for url in [
            "--incognito",
            "file:///tmp/foo",
            "javascript:alert(1)",
            "https://user:password@example.org/",
        ] {
            assert!(crate::parse_web_url(url).is_err());
        }
        assert_eq!(
            crate::parse_web_url(" https://example.org/a?b=1#c ")
                .unwrap()
                .as_str(),
            "https://example.org/a?b=1#c"
        );
    }
}
