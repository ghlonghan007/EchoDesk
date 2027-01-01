use super::*;
use std::path::PathBuf;

struct Fixture(PathBuf);
impl Fixture {
    fn new() -> Self {
        let mut bytes = [0u8; 8];
        getrandom::fill(&mut bytes).unwrap();
        Self(std::env::temp_dir().join(format!("echo-memory-{}", u64::from_le_bytes(bytes))))
    }
    fn submit(&self, req: Value) -> Result<Value> {
        execute(&self.0, serde_json::from_value(req)?)
    }
    fn call(&self, req: Value) -> Value {
        self.submit(req).unwrap()
    }
}
impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}
fn run(time: u64) -> Value {
    json!({"id":format!("r{time}"),"time":time,"title":"华东销售日报","session":"r1","kind":"report","agent":"echo","phase":"completed","result":"汇总金额 \"ABC\""})
}
#[test]
fn reopens_searches_and_groups_literal_matches() {
    let f = Fixture::new();
    let mut other = run(3);
    other["agent"] = json!("project");
    other["session"] = json!("r3");
    other["phase"] = json!("failed");
    other["result"] = json!("不应索引的错误详情");
    let batch = json!({"op":"index","runs":[run(1),run(2),other]});
    f.call(batch.clone());
    f.call(batch);
    for q in ["华", "销售", "销售日报", "汇总金额", "\"abc\""] {
        let result = f.call(json!({"op":"search","query":q,"agent":"echo","offset":0}));
        assert_eq!(result, json!([run(2)]));
    }
    for q in ["不应索引", "%", "OR *", "a\"b"] {
        assert_eq!(
            f.call(json!({"op":"search","query":q,"offset":0})),
            json!([])
        );
    }
    let rows = f.call(json!({"op":"search","query":"","offset":0}));
    assert_eq!(rows.as_array().unwrap().len(), 2);
    assert_eq!(rows[0]["result"], "");
    assert_eq!(
        f.call(json!({"op":"history","agent":"echo","session":"r1","offset":0})),
        json!([run(2), run(1)])
    );
    assert_eq!(
        f.call(json!({"op":"history","agent":"project","session":"r1","offset":0})),
        json!([])
    );
}
#[test]
fn preserves_source_and_forgets_without_erasing_history() {
    let f = Fixture::new();
    f.call(json!({"op":"index","runs":[run(1)]}));
    let p = f.call(json!({"op":"add","agent":"echo","text":"旧值","source":"r1"}));
    assert_eq!(p["mirrored"], true);
    let edit = json!({"op":"edit","agent":"echo","id":1,"text":"按月汇总","version":0});
    let p = f.call(edit.clone());
    assert_eq!(p["notes"][0]["title"], "华东销售日报");
    assert!(f.submit(edit).is_err());
    let md = f.0.join("agents/echo/MEMORY.md");
    assert!(fs::read_to_string(&md).unwrap().contains("按月汇总"));
    assert!(f
        .submit(json!({"op":"forget","agent":"project","id":1,"version":1}))
        .is_err());
    f.call(json!({"op":"forget","agent":"echo","id":1,"version":1}));
    assert_eq!(fs::read_to_string(&md).unwrap(), "");
    let ctx = f.call(json!({"op":"context","agent":"echo","session":"r1"}));
    assert_eq!(ctx["notes"], json!([]));
    assert_eq!(ctx["recent"][0]["title"], "华东销售日报");
}
#[test]
fn rejects_invalid_agents_sources_and_mixed_sessions() {
    let f = Fixture::new();
    f.call(json!({"op":"index","runs":[run(1)]}));
    for agent in ["../echo", "project", "invalid"] {
        assert!(f
            .submit(json!({"op":"add","agent":agent,"text":"test","source":"r1"}))
            .is_err());
    }
    let mut bad = run(3);
    bad["agent"] = json!("meetings");
    assert!(f.submit(json!({"op":"index","runs":[run(2),bad]})).is_err());
    let rows = f.call(json!({"op":"history","agent":"echo","session":"r1","offset":0}));
    assert_eq!(rows, json!([run(1)]));
    assert!(f
        .submit(json!({"op":"add","agent":"echo","text":"x","token":"forbidden"}))
        .is_err());
}
#[test]
fn bounds_context_and_isolates_sessions() {
    let f = Fixture::new();
    let body = "中".repeat(1001);
    f.call(json!({"op":"identity","agent":"echo","text":body,"version":0}));
    assert_eq!(
        fs::read_to_string(f.0.join("agents/echo/SOUL.md")).unwrap(),
        body
    );
    f.call(json!({"op":"index","runs":(1..=7).map(run).collect::<Vec<_>>()}));
    let read = || f.call(json!({"op":"context","agent":"echo","session":"r1"}));
    for _ in 0..4 {
        f.call(json!({"op":"add","agent":"echo","text":"笔".repeat(1000)}));
    }
    let ctx = read();
    assert_eq!(ctx["notes"].as_array().unwrap().len(), 3);
    assert_eq!(ctx["recent"].as_array().unwrap().len(), 5);
    assert_eq!(ctx["identity"].as_str().unwrap().chars().count(), 1000);
    assert_eq!(ctx["truncated"], true);
    f.call(json!({"op":"add","agent":"echo","text":"行\n".repeat(200)}));
    assert_eq!(read()["notes"].as_array().unwrap().len(), 1);
    let blank = f.call(json!({"op":"context","agent":"project","session":"r1"}));
    assert_eq!(blank["notes"], json!([]));
    assert_eq!(blank["recent"], json!([]));
    assert_eq!(
        f.call(json!({"op":"context","agent":"echo"}))["recent"],
        json!([])
    );
}

#[test]
fn keeps_older_sessions_and_pages_after_the_replay_limit() {
    let f = Fixture::new();
    let runs: Vec<_> = (1..=102)
        .map(|i| {
            let mut x = run(i);
            x["session"] = x["id"].clone();
            x
        })
        .collect();
    for batch in runs.chunks(100) {
        f.call(json!({"op":"index","runs":batch}));
    }
    let rows = f.call(json!({"op":"search","query":"销售日","offset":90}));
    assert_eq!(rows.as_array().unwrap().len(), 12);
    assert_eq!(rows[11]["id"], "r1");
}

#[test]
fn repairs_a_failed_mirror_from_committed_data() {
    let f = Fixture::new();
    f.call(json!({"op":"context","agent":"echo"}));
    let md = f.0.join("agents/echo/MEMORY.md");
    fs::remove_file(&md).unwrap();
    fs::create_dir(&md).unwrap();
    let p = f.call(json!({"op":"add","text":"本机偏好","agent":"echo"}));
    assert_eq!(p["mirrored"], false);
    fs::remove_dir(&md).unwrap();
    let p = f.call(json!({"op":"profile","agent":"echo"}));
    assert_eq!(p["mirrored"], true);
    assert_eq!(p["notes"][0]["source"], Value::Null);
    assert!(fs::read_to_string(md).unwrap().contains("本机偏好"));
}

#[test]
fn extracted_candidate_is_explicitly_saved_only_to_echo() {
    let f = Fixture::new();
    f.call(json!({"op":"add","agent":"meetings","text":"会议组私有内容"}));
    let save = json!({"op":"saveCandidate","text":"偏好中文简报"});
    let mut wrong = save.clone();
    wrong["agent"] = json!("meetings");
    assert!(f.submit(wrong).is_err());
    let profile = f.call(save);
    let note = &profile["notes"][0];
    assert_eq!(note["extracted"], true);
    let echo = f.0.join("agents/echo/MEMORY.md");
    let md = fs::read_to_string(&echo).unwrap();
    assert!(md.contains("偏好中文简报") && md.contains("记忆 Agent"));
    assert!(!md.contains("会议组私有内容"));
    assert!(!fs::read_to_string(f.0.join("agents/meetings/MEMORY.md"))
        .unwrap()
        .contains("偏好中文简报"));
    assert_eq!(
        echo_context(&f.0).unwrap()["notes"],
        json!(["偏好中文简报"])
    );
    let data = f.call(
        json!({"op":"edit","id":note["id"],"agent":"echo","text":"编辑过的偏好","version":0}),
    );
    assert_eq!(data["notes"][0]["extracted"], true);
    f.call(json!({"op":"forget","id":note["id"],"agent":"echo","version":1}));
    assert_eq!(fs::read_to_string(echo).unwrap(), "");
    assert_eq!(
        open(&f.0)
            .unwrap()
            .query_row("SELECT count(*) FROM extracted_notes", [], |row| row
                .get::<_, i64>(0))
            .unwrap(),
        0
    );
}

#[test]
fn custom_agents_have_separate_safe_directories() {
    let f = Fixture::new();
    let a = "agent-0123456789abcdef0123456789abcdef";
    let b = "agent-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    for invalid in [
        "agent-../echo",
        "agent-",
        "agent-0123456789abcdef0123456789abcde/",
    ] {
        assert!(f.submit(json!({"op":"profile","agent":invalid})).is_err());
    }
    f.call(json!({"op":"add","agent":a,"text":"仅 A 可见"}));
    assert_eq!(
        f.call(json!({"op":"context","agent":a}))["notes"],
        json!(["仅 A 可见"])
    );
    assert_eq!(
        f.call(json!({"op":"context","agent":b}))["notes"],
        json!([])
    );
    assert_eq!(echo_context(&f.0).unwrap()["notes"], json!([]));
}
