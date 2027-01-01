//! Chrome owns profile selection, permissions and the tab stream. Echo receives
//! images from a selected tab. Control requires a separate opt-in session.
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
    pairing_deadline: Option<Instant>,
    state: Mutex<Stream>,
}
struct PairedTab {
    client: String,
    secret: String,
    scope: String,
    connected: Instant,
}
#[derive(Default)]
struct Stream {
    frame: Option<(Instant, Bytes)>,
    paired: Option<PairedTab>,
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
        if self.paired.take().is_some() {
            self.ended = true;
        }
        self.frame = None;
        self.sample = false;
        self.pending = None;
        self.generation += 1;
    }
    fn expire(&mut self) {
        if self.frame.is_none()
            && self
                .paired
                .as_ref()
                .is_some_and(|p| p.connected.elapsed() > Duration::from_secs(10))
        {
            self.clear();
        }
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
        if s.paired.is_none()
            && self
                .pairing_deadline
                .is_some_and(|deadline| Instant::now() >= deadline)
        {
            s.ended = true;
        }
        Ok(
            json!({"chrome":true,"extension":self.pairing_deadline.is_some(),
            "site":s.paired.as_ref().map(|p| &p.scope),"origin":self.id(&s),"sample":s.sample,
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
            if (!s.sample && s.paired.is_none()) || s.frame.is_none() || self.id(&s) != id {
                return Err("此 Chrome 标签页仅支持观看".into());
            }
            if s.pending
                .as_ref()
                .is_some_and(|p| !p.reply.is_closed() && p.expires > Instant::now())
            {
                return Err("已有步骤正在执行".into());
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
    let kind = headers
        .get("x-echo-event")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    let mut s = bridge
        .state
        .lock()
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    s.expire();
    if let Some(deadline) = bridge.pairing_deadline {
        let client = headers
            .get(header::ORIGIN)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("");
        let token = headers
            .get("x-echo-cast")
            .and_then(|v| v.to_str().ok())
            .unwrap_or("");
        if headers
            .get(header::HOST)
            .is_none_or(|v| v != bridge.host.as_str())
            || !client
                .strip_prefix("chrome-extension://")
                .is_some_and(|id| id.len() == 32 && id.bytes().all(|b| (b'a'..=b'p').contains(&b)))
        {
            return Err(StatusCode::FORBIDDEN);
        }
        if s.ended {
            return Err(StatusCode::GONE);
        }
        if kind == "pair" {
            if s.paired.is_some() || Instant::now() >= deadline || token != bridge.token {
                return Err(StatusCode::FORBIDDEN);
            }
            let scope = std::str::from_utf8(&body).map_err(|_| StatusCode::BAD_REQUEST)?;
            let url = crate::parse_web_url(scope).map_err(|_| StatusCode::BAD_REQUEST)?;
            if scope.len() > 2048
                || scope != format!("{}{}", url.origin().ascii_serialization(), url.path())
            {
                return Err(StatusCode::BAD_REQUEST);
            }
            let mut random = [0; 32];
            getrandom::fill(&mut random).map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
            let secret = URL_SAFE_NO_PAD.encode(random);
            s.paired = Some(PairedTab {
                client: client.into(),
                secret: secret.clone(),
                scope: scope.into(),
                connected: Instant::now(),
            });
            s.generation += 1;
            return Ok(Json(json!({"secret":secret})));
        }
        if !s
            .paired
            .as_ref()
            .is_some_and(|tab| tab.secret == token && tab.client == client)
        {
            return Err(StatusCode::FORBIDDEN);
        }
    } else if !bridge.authorized(&headers) {
        return Err(StatusCode::FORBIDDEN);
    }
    if s.ended {
        return Err(StatusCode::GONE);
    }
    match kind {
        "stop" | "end" => {
            s.clear();
            s.ended |= kind == "end";
        }
        "frame" => {
            if !body.starts_with(&[0xff, 0xd8, 0xff]) || !body.ends_with(&[0xff, 0xd9]) {
                return Err(StatusCode::BAD_REQUEST);
            }
            let sample =
                s.paired.is_none() && headers.get("x-echo-sample").is_some_and(|h| h == "1");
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
    if bridge.pairing_deadline.is_some() {
        return Router::new()
            .route("/cast", post(receive))
            .layer(DefaultBodyLimit::max(1024 * 1024))
            .layer(middleware::from_fn(protect))
            .with_state(bridge);
    }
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
        .env_remove("ECHO_MODEL_API_KEY")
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
pub async fn open_chrome(window: WebviewWindow, url: String, existing: bool) -> Result<(), String> {
    if !matches!(window.label(), "execution" | "main") {
        return Err("请从 Echo 打开".into());
    }
    connect(window, url, existing, false).await.map(|_| ())
}

#[tauri::command]
pub async fn pair_chrome(window: WebviewWindow) -> Result<String, String> {
    crate::recording::task_host(&window)?;
    connect(window, String::new(), true, true).await
}

#[tauri::command]
pub fn reveal_extension(window: WebviewWindow) -> Result<(), String> {
    crate::recording::execution(&window)?;
    let folder = std::env::current_exe()
        .ok()
        .and_then(|exe| {
            exe.parent()?
                .parent()
                .map(|p| p.join("Resources/Echo Chrome"))
        })
        .filter(|p| p.join("manifest.json").is_file())
        .ok_or("请使用已打包的 Echo 打开扩展目录")?;
    // Chrome may add metadata to unpacked extensions. Keep that outside the signed bundle.
    let dest = window
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join(env!("CARGO_PKG_VERSION"))
        .join("Echo Chrome");
    std::fs::create_dir_all(&dest).map_err(|e| e.to_string())?;
    for file in [
        "manifest.json",
        "page.js",
        "worker.js",
        "popup.js",
        "popup.html",
        "stream.js",
        "stream.html",
    ] {
        let source = std::fs::read(folder.join(file)).map_err(|e| e.to_string())?;
        let output = dest.join(file);
        if output.exists() {
            if std::fs::read(&output).map_err(|e| e.to_string())? != source {
                return Err("扩展目录有本地改动，请先移走旧目录".into());
            }
        } else {
            use std::io::Write;
            std::fs::File::create_new(output)
                .and_then(|mut f| f.write_all(&source))
                .map_err(|e| e.to_string())?;
        }
    }
    Command::new("/usr/bin/open")
        .arg("-R")
        .arg(dest)
        .status()
        .ok()
        .filter(|s| s.success())
        .map(|_| ())
        .ok_or("无法显示扩展目录".into())
}

async fn connect(
    window: WebviewWindow,
    url: String,
    existing: bool,
    extension: bool,
) -> Result<String, String> {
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
    let mode = if existing {
        "tabs"
    } else if url.trim().is_empty() {
        "sample"
    } else {
        "new"
    };
    let mut urls = vec![format!("http://{host}/?mode={mode}#{token}")];
    if !existing {
        urls.push(if mode == "sample" {
            format!("http://{host}/sales")
        } else {
            crate::parse_web_url(&url)?.to_string()
        });
    }
    let code = format!(
        "{}.{}",
        listener.local_addr().map_err(|e| e.to_string())?.port(),
        token
    );
    let bridge = Arc::new(Bridge {
        pairing_deadline: extension.then(|| Instant::now() + Duration::from_secs(180)),
        host,
        token,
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
    if !extension {
        launch(&urls)?;
    }
    crate::window_capture::reset();
    window.state::<crate::mcp::Agent>().revoke();
    let chrome = window.state::<Chrome>();
    chrome.stop();
    window.state::<crate::preview::Sharing>().stop();
    *chrome.0.lock().map_err(|_| "投屏不可用")? = Some(Connection { bridge, _close: tx });
    Ok(code)
}

#[tauri::command]
pub fn stop_chrome(window: WebviewWindow) -> Result<(), String> {
    crate::recording::task_host(&window)?;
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
            pairing_deadline: None,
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
    fn extension_session() -> (Arc<Bridge>, HeaderMap) {
        let (mut bridge, mut headers) = session();
        Arc::get_mut(&mut bridge).unwrap().pairing_deadline =
            Some(Instant::now() + Duration::from_secs(30));
        headers.insert(
            header::ORIGIN,
            "chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
                .parse()
                .unwrap(),
        );
        headers.insert("x-echo-event", "pair".parse().unwrap());
        (bridge, headers)
    }

    #[test]
    fn extension_code_only_pairs_once_and_is_not_an_action_token() {
        tauri::async_runtime::block_on(async {
            let (bridge, mut h) = extension_session();
            let post = |h: &HeaderMap, bytes: &'static [u8]| {
                receive(State(bridge.clone()), h.clone(), Bytes::from_static(bytes))
            };
            let site = b"https://example.test/orders";
            let mut site_headers = h.clone();
            site_headers.insert(header::ORIGIN, "https://example.test".parse().unwrap());
            assert_eq!(
                post(&site_headers, site).await.unwrap_err(),
                StatusCode::FORBIDDEN
            );
            assert_eq!(
                post(&h, b"https://example.test/orders?private=1")
                    .await
                    .unwrap_err(),
                StatusCode::BAD_REQUEST
            );
            let Json(reply) = post(&h, site).await.unwrap();
            assert_eq!(post(&h, site).await.unwrap_err(), StatusCode::FORBIDDEN);
            h.insert("x-echo-event", "frame".parse().unwrap());
            assert_eq!(post(&h, JPEG).await.unwrap_err(), StatusCode::FORBIDDEN);
            h.insert(
                "x-echo-cast",
                reply["secret"].as_str().unwrap().parse().unwrap(),
            );
            let mut wrong = h.clone();
            wrong.insert(
                header::ORIGIN,
                "chrome-extension://bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
                    .parse()
                    .unwrap(),
            );
            assert_eq!(post(&wrong, JPEG).await.unwrap_err(), StatusCode::FORBIDDEN);
            let _ = post(&h, JPEG).await.unwrap();
            let loc = bridge.location().unwrap();
            assert_eq!(loc["site"], "https://example.test/orders");
            assert_eq!(loc["sample"], false);
            let id = loc["origin"].as_str().unwrap().to_owned();
            let target = bridge.clone();
            let run = tokio::spawn(async move {
                target
                    .action(&id, json!({"action":"click","selector":"#submit"}))
                    .await
            });
            tokio::time::timeout(Duration::from_secs(2), async {
                while bridge.state.lock().unwrap().pending.is_none() {
                    tokio::task::yield_now().await;
                }
            })
            .await
            .unwrap();
            let Json(request) = post(&h, JPEG).await.unwrap();
            assert_eq!(request["args"]["selector"], "#submit");
            assert!(post(&h, JPEG).await.unwrap().0["args"].is_null());
            h.insert("x-echo-event", "reply".parse().unwrap());
            let _ = post(&h, br#"{"id":1,"result":"ok"}"#).await.unwrap();
            assert_eq!(run.await.unwrap().unwrap(), "ok");
            bridge.state.lock().unwrap().frame.as_mut().unwrap().0 -= Duration::from_secs(6);
            h.insert("x-echo-event", "frame".parse().unwrap());
            assert_eq!(post(&h, JPEG).await.unwrap_err(), StatusCode::GONE);
            assert_eq!(bridge.location().unwrap()["ended"], true);
        });
    }

    #[test]
    fn expired_pairing_rejects_even_a_correct_code() {
        let (mut bridge, headers) = extension_session();
        Arc::get_mut(&mut bridge).unwrap().pairing_deadline =
            Some(Instant::now() - Duration::from_secs(1));
        let result = tauri::async_runtime::block_on(receive(
            State(bridge.clone()),
            headers,
            Bytes::from_static(b"https://example.test/"),
        ));
        assert_eq!(result.unwrap_err(), StatusCode::FORBIDDEN);
        assert_eq!(bridge.location().unwrap()["ended"], true);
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
