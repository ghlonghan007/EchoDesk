//! Local-only task summaries and explicit Agent notes. Never mounted on the HTTP service.
use crate::engine::now;
use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{fs, path::Path, time::Duration};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Summary {
    id: String,
    session: String,
    agent: String,
    title: String,
    kind: String,
    phase: String,
    result: String,
    time: i64,
}

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "camelCase", deny_unknown_fields)]
pub enum Request {
    Index {
        runs: Vec<Summary>,
    },
    Search {
        agent: Option<String>,
        query: String,
        offset: u32,
    },
    History {
        agent: String,
        session: String,
        offset: u32,
    },
    Context {
        agent: String,
        session: Option<String>,
    },
    Profile {
        agent: String,
    },
    Identity {
        agent: String,
        text: String,
        version: i64,
    },
    Add {
        agent: String,
        text: String,
        source: Option<String>,
    },
    SaveCandidate {
        text: String,
    },
    Edit {
        agent: String,
        text: String,
        id: i64,
        version: i64,
    },
    Forget {
        agent: String,
        id: i64,
        version: i64,
    },
}

fn default_identity(agent: &str) -> Result<&'static str> {
    Ok(match agent {
        "echo" => "我是 Echo，协助你完成本机任务。",
        "project" => "我是项目助理，协助追踪进度、风险与交付。",
        "files" => "我是文件整理员，协助整理和核对本机文件。",
        "research" => "我是调研助手，协助整理资料并标注来源。",
        "meetings" => "我是会议助手，协助整理会议要点与行动项。",
        key if key.strip_prefix("agent-").is_some_and(|id| {
            id.len() == 32
                && id
                    .bytes()
                    .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
        }) =>
        {
            "我是本机自定义 Agent，协助完成当前任务。"
        }
        _ => return Err("未知 Agent".into()),
    })
}

fn open(dir: &Path) -> Result<Connection> {
    fs::create_dir_all(dir)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(dir, fs::Permissions::from_mode(0o700))?;
    }
    let db = Connection::open(dir.join("memory.sqlite3"))?;
    db.busy_timeout(Duration::from_secs(3))?;
    db.execute_batch("
        PRAGMA foreign_keys=ON;
        PRAGMA secure_delete=ON;
        CREATE TABLE IF NOT EXISTS runs(
            id TEXT PRIMARY KEY, agent TEXT NOT NULL, session TEXT NOT NULL, time INTEGER NOT NULL,
            kind TEXT NOT NULL, phase TEXT NOT NULL, title TEXT NOT NULL, result TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS by_session ON runs(session,time DESC);
        CREATE VIRTUAL TABLE IF NOT EXISTS words USING fts5(title,result,tokenize='trigram');
        CREATE TRIGGER IF NOT EXISTS index_run AFTER INSERT ON runs BEGIN
            INSERT INTO words(rowid,title,result) VALUES(new.rowid,new.title,new.result);
        END;
        CREATE TABLE IF NOT EXISTS profiles(agent TEXT PRIMARY KEY, identity TEXT NOT NULL, version INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS notes(
            id INTEGER PRIMARY KEY AUTOINCREMENT, agent TEXT NOT NULL REFERENCES profiles(agent),
            text TEXT NOT NULL, source TEXT REFERENCES runs(id), updated INTEGER NOT NULL, version INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS extracted_notes(
            note_id INTEGER PRIMARY KEY REFERENCES notes(id) ON DELETE CASCADE);
        CREATE INDEX IF NOT EXISTS by_agent ON notes(agent,updated DESC,id DESC);
    ")?;
    Ok(db)
}

fn valid_id(id: &str) -> bool {
    (2..=22).contains(&id.len())
        && id.starts_with('r')
        && id[1..].bytes().all(|b| b.is_ascii_digit())
}
fn validate(text: &str, limit: usize) -> Result<()> {
    if text.trim().is_empty() || text.contains('\0') || text.chars().count() > limit {
        return Err(format!("请输入 1 至 {limit} 个字符").into());
    }
    Ok(())
}
fn index(db: &Connection, runs: Vec<Summary>) -> Result<Value> {
    if runs.len() > 100 {
        return Err("每批最多同步 100 条任务".into());
    }
    for r in runs {
        default_identity(&r.agent)?;
        validate(&r.title, 96)?;
        if !valid_id(&r.id)
            || !valid_id(&r.session)
            || r.time <= 0
            || !matches!(r.kind.as_str(), "report" | "sheet" | "window" | "chrome")
            || !matches!(
                r.phase.as_str(),
                "completed" | "failed" | "taken" | "stopped" | "interrupted"
            )
        {
            return Err("任务摘要无效".into());
        }
        if db.query_row(
            "SELECT EXISTS(SELECT 1 FROM runs WHERE session=? AND agent<>?)",
            params![r.session, r.agent],
            |row| row.get::<_, bool>(0),
        )? {
            return Err("会话与 Agent 不匹配".into());
        }
        let result = if r.phase == "completed" {
            r.result.chars().take(512).collect::<String>()
        } else {
            String::new()
        };
        db.execute(
            "INSERT INTO runs VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING",
            params![r.id, r.agent, r.session, r.time, r.kind, r.phase, r.title, result],
        )?;
    }
    Ok(Value::Null)
}

fn row_summary(row: &rusqlite::Row<'_>) -> rusqlite::Result<Value> {
    Ok(
        json!({"id":row.get::<_,String>("id")?,"agent":row.get::<_,String>("agent")?,
        "session":row.get::<_,String>("session")?,"time":row.get::<_,i64>("time")?,
        "kind":row.get::<_,String>("kind")?,"phase":row.get::<_,String>("phase")?,
        "title":row.get::<_,String>("title")?,"result":row.get::<_,String>("result")?}),
    )
}
fn search(db: &Connection, agent: Option<String>, query: &str, offset: u32) -> Result<Value> {
    if let Some(a) = &agent {
        default_identity(a)?;
    }
    if query.chars().count() > 128 || query.contains('\0') {
        return Err("搜索词无效".into());
    }
    // Literal FTS phrase. Trigram cannot match a one- or two-character query.
    let (condition, term) = if query.chars().count() >= 3 {
        (
            "rowid IN (SELECT rowid FROM words WHERE words MATCH ?2)",
            format!("\"{}\"", query.replace('"', "\"\"")),
        )
    } else {
        (
            "instr(lower(title),lower(?2)) OR instr(lower(result),lower(?2))",
            query.to_owned(),
        )
    };
    let sql = format!(
        "WITH hits AS (
        SELECT *,row_number() OVER(PARTITION BY session ORDER BY time DESC,id DESC) AS position
        FROM runs WHERE (?1 IS NULL OR agent=?1) AND ({condition})
    ) SELECT * FROM hits WHERE position=1 ORDER BY time DESC,id DESC LIMIT 31 OFFSET ?3"
    );
    let mut stmt = db.prepare(&sql)?;
    let rows = stmt
        .query_map(params![agent, term, offset], row_summary)?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(json!(rows))
}

fn context(db: &Connection, agent: &str, identity: &str, session: Option<String>) -> Result<Value> {
    let mut truncated = false;
    let mut budget = 3000;
    let mut lines = 200;
    let mut notes = Vec::new();
    let mut stmt =
        db.prepare("SELECT text FROM notes WHERE agent=? ORDER BY updated DESC,id DESC LIMIT 201")?;
    for row in stmt.query_map([agent], |r| r.get::<_, String>(0))? {
        let text = row?;
        let count = text.chars().count();
        let height = text.split('\n').count();
        if count > budget || height > lines {
            truncated = true;
            // Include the fitting prefix of a long first note rather than losing all notes.
            if notes.is_empty() {
                notes.push(text.split('\n').take(lines).collect::<Vec<_>>().join("\n"));
            }
            break;
        }
        notes.push(text);
        lines -= height;
        budget -= count;
    }
    let mut recent = Vec::new();
    let mut remaining = 2000;
    if let Some(session) = session {
        let mut stmt=db.prepare("SELECT title,phase,result FROM runs WHERE agent=? AND session=? ORDER BY time DESC,id DESC LIMIT 6")?;
        let mut rows = stmt.query(params![agent, session])?;
        while let Some(row) = rows.next()? {
            let title: String = row.get(0)?;
            let phase: String = row.get(1)?;
            let result: String = row.get(2)?;
            let count = title.chars().count() + result.chars().count() + phase.len();
            if count > remaining || recent.len() == 5 {
                truncated = true;
                break;
            }
            remaining -= count;
            recent.push(json!({"title":title,"result":result,"phase":phase}));
        }
        recent.reverse();
    }
    Ok(
        json!({"identity":identity.chars().take(1000).collect::<String>(),"notes":notes,
        "recent":recent,"truncated":truncated||identity.chars().count()>1000}),
    )
}

fn mirror(dir: &Path, name: &str, text: &str) -> Result<()> {
    let path = dir.join(name);
    if fs::read_to_string(&path).ok().as_deref() == Some(text) {
        return Ok(());
    }
    let tmp = dir.join(format!(".{name}.tmp"));
    // Clean up an interrupted export before writing the current snapshot.
    match fs::remove_file(&tmp) {
        Ok(()) => (),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => (),
        Err(e) => return Err(e.into()),
    }
    use std::io::Write;
    let mut file = fs::File::create_new(&tmp)?;
    file.write_all(text.as_bytes())?;
    drop(file);
    fs::rename(tmp, path)?;
    Ok(())
}

fn profile(db: &Connection, dir: &Path, agent: &str) -> Result<Value> {
    let (identity, version): (String, i64) = db.query_row(
        "SELECT identity,version FROM profiles WHERE agent=?",
        [agent],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;
    let mut stmt = db.prepare(
        "SELECT n.id,n.text,n.source,n.updated,n.version,r.title,e.note_id IS NOT NULL
        FROM notes n LEFT JOIN runs r ON r.id=n.source
        LEFT JOIN extracted_notes e ON e.note_id=n.id
        WHERE n.agent=? ORDER BY updated DESC,n.id DESC",
    )?;
    let mut rows = stmt.query([agent])?;
    let mut notes = vec![];
    let mut md = String::new();
    while let Some(row) = rows.next()? {
        let text: String = row.get(1)?;
        let source: Option<String> = row.get(2)?;
        let updated: i64 = row.get(3)?;
        let extracted: bool = row.get(6)?;
        let origin = if extracted {
            "记忆 Agent · 手动确认"
        } else {
            source.as_deref().unwrap_or("手动添加")
        };
        md.push_str(&format!(
            "- {}\n  来源 {} · {}\n",
            text.replace('\n', "\n  "),
            origin,
            updated
        ));
        notes.push(
            json!({"id":row.get::<_,i64>(0)?,"text":text,"source":source,"updated":updated,
            "extracted":extracted,"version":row.get::<_,i64>(4)?,"title":row.get::<_,Option<String>>(5)?}),
        );
    }
    let dir = dir.join("agents").join(agent);
    let mirrored = fs::create_dir_all(&dir).is_ok()
        && mirror(&dir, "MEMORY.md", &md).is_ok()
        && mirror(&dir, "SOUL.md", &identity).is_ok();
    Ok(json!({"identity":identity,"version":version,"notes":notes,"mirrored":mirrored}))
}

fn execute(dir: &Path, request: Request) -> Result<Value> {
    use Request::*;
    let mut conn = open(dir)?;
    // Serialize profile changes and mirror regeneration across application instances.
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let db = &tx;
    let agent = match &request {
        Index { .. } | Search { .. } => None,
        SaveCandidate { .. } => Some("echo".into()),
        Profile { agent }
        | Identity { agent, .. }
        | Add { agent, .. }
        | Edit { agent, .. }
        | Forget { agent, .. }
        | Context { agent, .. }
        | History { agent, .. } => Some(agent.clone()),
    };
    let new_profile = if let Some(a) = &agent {
        db.execute(
            "INSERT OR IGNORE INTO profiles VALUES(?,?,0)",
            params![a, default_identity(a)?],
        )? == 1
    } else {
        false
    };
    let stale = "内容已变更，请刷新后重试";
    let needs_profile = matches!(
        &request,
        Profile { .. }
            | Identity { .. }
            | SaveCandidate { .. }
            | Add { .. }
            | Edit { .. }
            | Forget { .. }
    );
    let result = match request {
        Index { runs } => index(db, runs)?,
        Search {
            agent,
            query,
            offset,
        } => search(db, agent, query.trim(), offset)?,
        History {
            agent,
            session,
            offset,
        } => {
            let mut stmt=db.prepare("SELECT * FROM runs WHERE agent=? AND session=? ORDER BY time DESC,id DESC LIMIT 31 OFFSET ?")?;
            let rows = stmt
                .query_map(params![agent, session, offset], row_summary)?
                .collect::<rusqlite::Result<Vec<_>>>()?;
            json!(rows)
        }
        Context { agent, session } => {
            let identity: String = db.query_row(
                "SELECT identity FROM profiles WHERE agent=?",
                [&agent],
                |r| r.get(0),
            )?;
            context(db, &agent, &identity, session)?
        }
        Profile { .. } => Value::Null,
        Identity {
            agent,
            text,
            version,
        } => {
            validate(&text, 4000)?;
            if db.execute(
                "UPDATE profiles SET identity=?,version=version+1 WHERE agent=? AND version=?",
                params![text.trim(), agent, version],
            )? != 1
            {
                return Err(stale.into());
            }
            Value::Null
        }
        Add {
            agent,
            text,
            source,
        } => {
            validate(&text, 1000)?;
            if let Some(id) = &source {
                if db
                    .query_row(
                        "SELECT 1 FROM runs WHERE agent=? AND id=?",
                        params![agent, id],
                        |_| Ok(()),
                    )
                    .optional()?
                    .is_none()
                {
                    return Err("找不到当前 Agent 的来源任务".into());
                }
            }
            db.execute(
                "INSERT INTO notes(agent,text,source,updated,version) VALUES(?,?,?,?,0)",
                params![agent, text.trim(), source, now()],
            )?;
            Value::Null
        }
        SaveCandidate { text } => {
            validate(&text, 1000)?;
            db.execute(
                "INSERT INTO notes(agent,text,updated,version) VALUES('echo',?,?,0)",
                params![text.trim(), now()],
            )?;
            db.execute(
                "INSERT INTO extracted_notes VALUES(?)",
                [db.last_insert_rowid()],
            )?;
            Value::Null
        }
        Edit {
            agent,
            id,
            text,
            version,
        } => {
            validate(&text, 1000)?;
            if db.execute(
                "UPDATE notes SET text=?,updated=?,version=version+1
                 WHERE agent=? AND id=? AND version=?",
                params![text.trim(), now(), agent, id, version],
            )? != 1
            {
                return Err(stale.into());
            }
            Value::Null
        }
        Forget { agent, id, version } => {
            if db.execute(
                "DELETE FROM notes WHERE agent=? AND id=? AND version=?",
                params![agent, id, version],
            )? != 1
            {
                return Err(stale.into());
            }
            Value::Null
        }
    };
    tx.commit()?;
    if let Some(agent) = agent.filter(|_| new_profile || needs_profile) {
        // Only mirror committed changes. Retrying Profile repairs a failed export.
        let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let data = profile(&tx, dir, &agent)?;
        tx.commit()?;
        if needs_profile {
            return Ok(data);
        }
    }
    Ok(result)
}

pub(crate) fn echo_context(dir: &Path) -> std::result::Result<Value, String> {
    execute(
        dir,
        Request::Context {
            agent: "echo".into(),
            session: None,
        },
    )
    .map_err(|_| "无法读取 Echo 身份和记忆".to_owned())
}

#[tauri::command]
pub async fn agent_memory(
    window: tauri::WebviewWindow,
    request: Request,
) -> std::result::Result<Value, String> {
    if window.label() != "main" {
        return Err("仅工作区可访问本机记忆".into());
    }
    let dir = crate::service::data_dir()?.join("memory");
    tauri::async_runtime::spawn_blocking(move || execute(&dir, request).map_err(|e| e.to_string()))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests;
