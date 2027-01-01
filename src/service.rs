use crate::engine::{now, Action, Board, EXAMPLES};
use axum::{
    extract::{DefaultBodyLimit, Request, State},
    http::{header, StatusCode},
    middleware::{self, Next},
    response::{Html, IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use serde_json::{json, Value};
use std::{
    fs,
    io::Write,
    path::PathBuf,
    sync::{Arc, Mutex},
    time::Duration,
};

pub(crate) fn data_dir() -> Result<PathBuf, &'static str> {
    Ok(match std::env::var_os("ECHO_DATA_DIR") {
        Some(p) => PathBuf::from(p),
        None => dirs::data_dir()
            .ok_or("找不到应用数据目录")?
            .join("dev.echo.agent.preview"),
    })
}

pub fn address() -> &'static str {
    if std::env::var_os("ECHO_DATA_DIR").is_some() && std::env::var_os("ECHO_ISOLATED").is_some() {
        "127.0.0.1:17875"
    } else {
        "127.0.0.1:17873"
    }
}
pub fn origin() -> String {
    format!("http://{}", address())
}
type Shared = Arc<Mutex<Store>>;
type Failure = (StatusCode, String);
fn conflict(s: impl ToString) -> Failure {
    (StatusCode::CONFLICT, s.to_string())
}
struct Store {
    board: Board,
    path: PathBuf,
    focus: Option<u64>,
    last_client: u64,
    last_use: u64,
    error: Option<String>,
    stop: bool,
}
impl Store {
    fn load() -> Result<Self, Box<dyn std::error::Error>> {
        let dir = data_dir()?;
        fs::create_dir_all(&dir)?;
        let path = dir.join("tasks-web-v1.json");
        let legacy = dir.join("tasks-v1.json");
        let board = match fs::read(if path.exists() { &path } else { &legacy }) {
            Ok(bytes) => {
                let b: Board = serde_json::from_slice(&bytes)?;
                if !b.valid() {
                    return Err("任务记录格式错误".into());
                }
                b
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Board::seed(now()),
            Err(e) => return Err(e.into()),
        };
        let mut store = Self {
            board,
            path,
            focus: None,
            last_client: 0,
            last_use: now(),
            error: None,
            stop: false,
        };
        if !store.path.exists() {
            store.commit(store.board.clone())?;
        }
        Ok(store)
    }
    fn commit(&mut self, next: Board) -> Result<(), String> {
        let tmp = self.path.with_extension("new");
        let write = || -> std::io::Result<()> {
            let mut opts = fs::OpenOptions::new();
            opts.write(true).create(true).truncate(true);
            #[cfg(unix)]
            {
                use std::os::unix::fs::OpenOptionsExt;
                opts.mode(0o600);
            }
            let mut f = opts.open(&tmp)?;
            f.write_all(&serde_json::to_vec(&next)?)?;
            f.sync_all()?;
            fs::rename(&tmp, &self.path)
        };
        write().map_err(|e| format!("保存任务失败：{e}"))?;
        self.error = None;
        self.board = next;
        Ok(())
    }
}
async fn guard(req: Request, next: Next) -> Response {
    let headers = req.headers();
    let host = headers.get(header::HOST).and_then(|v| v.to_str().ok());
    let origin_url = origin();
    let origin = headers.get(header::ORIGIN);
    let is_post = req.method() == axum::http::Method::POST;
    let is_private = req.uri().path().starts_with("/desktop/");
    if host != Some(address())
        || origin.is_some_and(|v| v != origin_url.as_str())
        || (is_private && origin.is_some())
        || (is_post && headers.get("x-echo-local").is_none_or(|v| v != "1"))
        || (is_post && !is_private && origin.is_none())
        || headers
            .get("sec-fetch-site")
            .is_some_and(|v| v == "cross-site" && is_post)
    {
        return StatusCode::FORBIDDEN.into_response();
    }
    let mut resp = next.run(req).await;
    let h = resp.headers_mut();
    h.insert(header::CACHE_CONTROL, "no-store".parse().unwrap());
    h.insert("x-content-type-options", "nosniff".parse().unwrap());
    h.insert("content-security-policy","default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'none'".parse().unwrap());
    resp
}
async fn api(
    State(shared): State<Shared>,
    uri: axum::http::Uri,
    Json(v): Json<Value>,
) -> Result<Json<Value>, Failure> {
    let mut s = shared.lock().map_err(|_| conflict("任务存储不可用"))?;
    let web = uri.path() == "/api";
    let t = now();
    s.last_use = t;
    let out = match v["cmd"].as_str().unwrap_or("") {
        "bootstrap" => json!({"admin":web,"samples":&*EXAMPLES}),
        "snapshot" => {
            if !web {
                s.last_client = t;
            }
            if let Some(e) = &s.error {
                return Err(conflict(e));
            }
            let focus = if web { None } else { s.focus.take() };
            let connected = t.saturating_sub(s.last_client) < 7000;
            if focus.is_none() && v["revision"].as_u64() == Some(s.board.revision) {
                json!({"connected":connected})
            } else {
                json!({"board":s.board,"focus":focus,"connected":connected})
            }
        }
        "monitor_snapshot" if !web => {
            if let Some(e) = &s.error {
                return Err(conflict(e));
            }
            json!({"board":s.board, "samples":&*EXAMPLES})
        }
        "change" => {
            let a: Action = serde_json::from_value(v["request"].clone())
                .map_err(|_| conflict("无效的任务操作"))?;
            if web && !matches!(a, Action::Review { .. } | Action::Toggle) {
                return Err((StatusCode::FORBIDDEN, "此操作只能从客户端发起".into()));
            }
            let mut next = s.board.clone();
            next.apply(a, web, t).map_err(conflict)?;
            s.commit(next).map_err(conflict)?;
            json!(s.board)
        }
        "focus" if web => {
            if t.saturating_sub(s.last_client) > 7000 {
                return Err(conflict("请先在本机打开 Echo 客户端"));
            }
            let id = v["id"].as_u64().unwrap_or(0);
            if id != 0 && !s.board.tasks.iter().any(|x| x.id == id) {
                return Err(conflict("任务不存在"));
            }
            s.focus = Some(id);
            json!(true)
        }
        "document" if !web => {
            let task = s
                .board
                .tasks
                .iter()
                .find(|x| Some(x.id) == v["id"].as_u64())
                .ok_or_else(|| conflict("任务不存在"))?;
            json!({"k":task.k,"text":task.document().map_err(conflict)?})
        }
        "stop_service" if !web => {
            s.stop = true;
            json!(true)
        }
        _ => return Err(conflict("操作不可用")),
    };
    Ok(Json(out))
}
pub async fn serve() -> Result<(), Box<dyn std::error::Error>> {
    let listener = tokio::net::TcpListener::bind(address()).await?;
    let shared = Arc::new(Mutex::new(Store::load()?));
    let routes = Router::new()
        .route(
            "/",
            get(|| async { Html(include_str!("../web/index.html")) }),
        )
        .route(
            "/health",
            get(|| async {
                Json(json!({"service":"echo-local","version":env!("CARGO_PKG_VERSION")}))
            }),
        )
        .route(
            "/sales",
            get(|| async { Html(include_str!("../web/sales.html")) }),
        )
        .route("/api", post(api))
        .route("/desktop/api", post(api));
    macro_rules! asset {
        ($path:literal,$mime:literal,$file:literal) => {
            get(|| async { ([(header::CONTENT_TYPE, $mime)], include_str!($file)) })
        };
    }
    let routes = routes
        .route(
            "/sales.js",
            asset!(
                "/sales.js",
                "text/javascript; charset=utf-8",
                "../web/sales.js"
            ),
        )
        .route(
            "/sales.css",
            asset!("/sales.css", "text/css; charset=utf-8", "../web/sales.css"),
        )
        .route(
            "/admin.js",
            asset!(
                "/admin.js",
                "text/javascript; charset=utf-8",
                "../web/admin.js"
            ),
        )
        .route(
            "/admin.css",
            asset!("/admin.css", "text/css; charset=utf-8", "../web/admin.css"),
        )
        .route(
            "/workspace.css",
            asset!(
                "/workspace.css",
                "text/css; charset=utf-8",
                "../ui/workspace.css"
            ),
        )
        .route(
            "/client.js",
            asset!(
                "/client.js",
                "text/javascript; charset=utf-8",
                "../ui/client.js"
            ),
        )
        .route(
            "/workspace.js",
            asset!(
                "/workspace.js",
                "text/javascript; charset=utf-8",
                "../ui/workspace.js"
            ),
        )
        .layer(DefaultBodyLimit::max(16384))
        .layer(middleware::from_fn(guard))
        .with_state(shared.clone());
    println!("Echo Web · {}/", origin());
    let clock = async move {
        loop {
            tokio::time::sleep(Duration::from_millis(250)).await;
            let Ok(mut s) = shared.lock() else { break };
            let t = now();
            if s.stop || t.saturating_sub(s.last_use) > 1800000 {
                break;
            }
            if s.error.is_some() || !s.board.tasks.iter().any(|x| x.running()) {
                continue;
            }
            let mut next = s.board.clone();
            if next.tick(t) {
                if let Err(e) = s.commit(next) {
                    s.error = Some(e)
                }
            }
        }
    };
    axum::serve(listener, routes)
        .with_graceful_shutdown(clock)
        .await?;
    Ok(())
}
