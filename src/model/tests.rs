use super::*;
use axum::{
    http::{HeaderMap, StatusCode},
    routing::post,
    Json, Router,
};
use std::fs;
use tokio::sync::mpsc;

#[test]
fn rejects_invalid_endpoints_and_role_overrides() {
    for base in [
        "http://outside.invalid/v1",
        "https://a:b@example.invalid/",
        "file:///tmp/test",
        "https://example.invalid/?secret=x",
        "https://example.invalid/chat/completions",
    ] {
        assert!(Config::new(base, "model", "").is_err());
    }
    assert!(Config::new("http://localhost:8899/v1", "model", "bad\nheader").is_err());
    assert!(serde_json::from_value::<Request>(
        json!({"op":"extract","text":"hello","model":"other"})
    )
    .is_err());
    assert!(extraction_messages("a".repeat(4001)).is_err());
}

#[test]
fn config_is_private_and_bound_to_the_endpoint() {
    let service = Service::default();
    let configure = |base, key| {
        service
            .configure(Some(Config::new(base, "example", key).unwrap()))
            .unwrap()
    };
    let base = "https://example.invalid/v1";
    let status = configure(base, "ephemeral-test-value");
    assert!(!status.to_string().contains("ephemeral-test-value"));
    assert_eq!(configure(base, "")["hasKey"], true);
    assert_eq!(
        configure("https://example.invalid/other", "")["hasKey"],
        false
    );
    assert_eq!(service.configure(None).unwrap()["model"], "");
}

#[test]
fn shared_http_configuration_and_isolated_memory_prompt() {
    tauri::async_runtime::block_on(async {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let dir = env::temp_dir().join(format!(
            "echo-model-test-{}-{}",
            std::process::id(),
            addr.port()
        ));
        let (sender, mut received) = mpsc::unbounded_channel();
        let router = Router::new().route(
            "/v1/chat/completions",
            post(move |headers: HeaderMap, Json(body): Json<Value>| {
                let send = sender.clone();
                async move {
                    let model = body["model"].as_str().unwrap().to_owned();
                    send.send((headers, body)).unwrap();
                    if model == "reject" {
                        return (
                            StatusCode::UNAUTHORIZED,
                            Json(json!({"error":"private-body"})),
                        );
                    }
                    let result = if model == "empty" {
                        "NO_MEMORY"
                    } else {
                        "简洁回复"
                    };
                    (
                        StatusCode::OK,
                        Json(json!({"choices":[{"message":{"content":result}}]})),
                    )
                }
            }),
        );
        let handle = tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
        let service = Service::default();
        let configure = |name| Request::Configure {
            base: format!("http://{addr}/v1"),
            model: String::from(name),
            key: "test-only-value".into(),
        };
        let extract = || Request::Extract {
            text: "仅选定原文".into(),
        };
        let chat = || Request::Chat {
            text: "当前提问".into(),
            summary: Some("仅本会话摘要".into()),
            history: vec![Turn {
                question: "上次问题".into(),
                answer: "上次回答".into(),
            }],
        };
        assert!(service.handle(&dir, extract()).await.is_err());
        for name in ["first", "second"] {
            service.handle(&dir, configure(name)).await.unwrap();
            let result = service.handle(&dir, chat()).await.unwrap();
            assert_eq!(result["text"], "简洁回复");
            let (headers, body) = received.recv().await.unwrap();
            assert_eq!(headers["authorization"], "Bearer test-only-value");
            assert_eq!(body["model"], name);
            assert!(body["messages"][1]["content"]
                .as_str()
                .unwrap()
                .contains("我是 Echo"));
            assert!(body["messages"][1]["content"]
                .as_str()
                .unwrap()
                .contains("仅本会话摘要"));
            let live: Request = serde_json::from_value(json!({
                "op": "liveChat", "text": "开场白", "history": []
            }))
            .unwrap();
            let response = service.handle(&dir, live).await.unwrap();
            assert_eq!(response["text"], "简洁回复");
            let (_, live_body) = received.recv().await.unwrap();
            let messages = live_body["messages"].as_array().unwrap();
            assert_eq!(messages.len(), 2);
            assert!(messages[0]["content"]
                .as_str()
                .unwrap()
                .contains("直播副驾"));
            assert_eq!(messages[1], json!({"role":"user","content":"开场白"}));
            let custom: Request = serde_json::from_value(json!({
                "op": "agentChat", "text": "检查正文", "history": [],
                "role":"校对员","instructions":"检查错别字","summary":null
            }))
            .unwrap();
            service.handle(&dir, custom).await.unwrap();
            let (_, custom_body) = received.recv().await.unwrap();
            let messages = custom_body["messages"].as_array().unwrap();
            assert_eq!(messages.len(), 3);
            assert!(messages[1]["content"]
                .as_str()
                .unwrap()
                .contains("检查错别字"));
            assert!(!custom_body.to_string().contains("我是 Echo"));
            assert_eq!(messages[2], json!({"role":"user","content":"检查正文"}));
            let compact = Request::Compact {
                history: vec![Turn {
                    question: "新提问".into(),
                    answer: "新回答".into(),
                }],
                summary: Some("已有摘要".into()),
            };
            let compressed = service.handle(&dir, compact).await.unwrap();
            assert_eq!(compressed["text"], "简洁回复");
            let (_, request) = received.recv().await.unwrap();
            assert_eq!(request["model"], name);
            assert!(request["messages"][1]["content"]
                .as_str()
                .unwrap()
                .contains("已有摘要"));
            assert!(!request.to_string().contains("我是 Echo"));
            assert_eq!(body["messages"][3]["content"], "上次回答");
            assert_eq!(body["messages"][4]["content"], "当前提问");
            assert!(body.get("tools").is_none());
            let result = service.handle(&dir, extract()).await.unwrap();
            assert_eq!(result["text"], "简洁回复");
            let (headers, body) = received.recv().await.unwrap();
            assert_eq!(headers["authorization"], "Bearer test-only-value");
            assert_eq!(body["model"], name);
            assert_eq!(body["messages"].as_array().unwrap().len(), 2);
            assert_eq!(body["messages"][1]["content"], "仅选定原文");
            assert!(!body.to_string().contains("上次问题"));
            assert_eq!(
                fs::read_to_string(dir.join("agents/echo/MEMORY.md")).unwrap(),
                ""
            );
        }
        for name in ["reject", "empty"] {
            service.handle(&dir, configure(name)).await.unwrap();
            let error = service.handle(&dir, extract()).await.unwrap_err();
            assert!(!error.contains("private-body") && !error.contains("test-only-value"));
        }
        handle.abort();
        fs::remove_dir_all(dir).unwrap();
    });
}
