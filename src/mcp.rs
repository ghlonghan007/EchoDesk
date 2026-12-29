//! Stdio MCP adapter. Grants cover one program or selected controls in one window.
//! No library enumeration, browser credentials, raw screen frames or script execution.
use crate::recording::{execution, Program};
use crate::window_capture::{valid_control_id, valid_fill, window_key};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    fs,
    io::{self, BufRead, BufReader, Read, Write},
    os::unix::{
        fs::{DirBuilderExt, FileTypeExt, PermissionsExt},
        net::{UnixListener, UnixStream},
    },
    path::PathBuf,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tauri::{Manager, WebviewWindow};

const VERSION: &str = "2025-11-25";
const LIMIT: u64 = 128 * 1024;
const TTL: Duration = Duration::from_secs(900);

fn socket() -> Result<PathBuf, String> {
    let dir = dirs::home_dir()
        .ok_or("没有本机用户目录")?
        .join(".echo-pip");
    fs::DirBuilder::new()
        .mode(0o700)
        .recursive(true)
        .create(&dir)
        .map_err(|e| e.to_string())?;
    let meta = dir.symlink_metadata().map_err(|e| e.to_string())?;
    if !meta.is_dir() || meta.permissions().mode() & 0o077 != 0 {
        return Err("~/.echo-pip 需为当前用户的私有目录".into());
    }
    Ok(dir.join("agent.sock"))
}

#[derive(Default)]
pub struct Agent(Arc<Mutex<Option<Grant>>>);
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct NativeControl {
    id: String,
    label: String,
    action: String,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NativeAccess {
    origin: String,
    controls: Vec<NativeControl>,
}
struct Grant {
    native: Option<NativeAccess>,
    program: Program,
    created: Instant,
    seen: Instant,
    status: Value,
    command: Option<Value>,
}
impl Grant {
    fn new(program: Program) -> Self {
        Self {
            native: None,
            program,
            created: Instant::now(),
            seen: Instant::now(),
            status: json!({"phase":"ready","step":0}),
            command: None,
        }
    }
    fn for_window(access: NativeAccess) -> Result<Self, String> {
        window_key(&access.origin)?;
        let mut seen = std::collections::HashSet::new();
        if access.controls.is_empty()
            || access.controls.len() > 80
            || access.controls.iter().any(|c| {
                !valid_control_id(&c.id)
                    || !seen.insert(&c.id)
                    || !matches!(c.action.as_str(), "click" | "fill")
                    || c.label.trim().is_empty()
                    || c.label.encode_utf16().count() > 80
                    || c.label.chars().any(char::is_control)
            })
        {
            return Err("请重新检查并选择窗口控件".into());
        }
        let mut grant = Self::new(Program {
            name: "窗口控件".into(),
            scope: access.origin.clone(),
            steps: String::new(),
        });
        grant.native = Some(access);
        Ok(grant)
    }
    fn valid(&self) -> bool {
        self.created.elapsed() < TTL && self.seen.elapsed() < Duration::from_secs(10)
    }
    fn call(&mut self, name: &str, arguments: &Value) -> Result<Value, String> {
        if !self.valid() {
            return Err("已断开或授权已过期".into());
        }
        let args = arguments.as_object().ok_or("工具参数须为对象")?;

        let phase = self.status["phase"].as_str().unwrap_or("unknown");
        let running = matches!(phase, "running" | "paused" | "starting");
        if let Some(access) = &self.native {
            match name {
                "echo_controls" if args.is_empty() => {
                    return Ok(json!({"controls":access.controls}))
                }
                "echo_status" if args.is_empty() => (),
                "echo_click" | "echo_fill" if !running && self.command.is_none() => {
                    let id = arguments["id"].as_str().ok_or("需要控件 ID")?;
                    let action = name.trim_start_matches("echo_");
                    let permitted = access
                        .controls
                        .iter()
                        .any(|c| c.id == id && c.action == action);
                    let valid_args = if action == "click" {
                        args.len() == 1
                    } else {
                        args.len() == 2 && arguments["value"].as_str().is_some_and(valid_fill)
                    };
                    if !permitted || !valid_args {
                        return Err("未授权此操作或控件参数无效".into());
                    }
                    self.command = Some(
                        json!({"name":name,"origin":access.origin,"id":id,"value":arguments["value"]}),
                    );
                    return Ok(json!({"accepted":true,"next":"echo_status"}));
                }
                _ => return Err("当前授权或执行状态不支持此操作".into()),
            }
        }
        if args.keys().any(|k| name != "echo_run" || k != "inputs") {
            return Err("不支持这些参数".into());
        }
        match name {
            "echo_status" => {
                return Ok(
                    json!({"program":self.program.name,"state":self.status,"queued":self.command.is_some(),"secondsLeft":(TTL-self.created.elapsed().min(TTL)).as_secs()}),
                )
            }
            "echo_program" => {
                let lines: Vec<_> = self
                    .program
                    .steps
                    .lines()
                    .map(str::trim)
                    .map(|s| {
                        if let Some((key, v)) =
                            s.strip_prefix("fill ").and_then(|s| s.split_once('|'))
                        {
                            let value = if parameter(v.trim()).is_some() {
                                v.trim()
                            } else {
                                "[local]"
                            };
                            format!("fill {key}| {value}")
                        } else {
                            s.to_owned()
                        }
                    })
                    .collect();
                return Ok(
                    json!({"name":self.program.name,"demo":self.program.scope=="echo:sales","environment":if self.program.scope.starts_with("xlsx:"){"xlsx"}else{"browser"},"steps":lines,"inputs":self.inputs()}),
                );
            }
            "echo_run" if !running => {
                let values = arguments.get("inputs").cloned().unwrap_or(json!({}));
                let map = values.as_object().ok_or("inputs 必须是键值对象")?;
                let params = self.inputs();
                if map.len() != params.len()
                    || params.iter().any(|k| {
                        !map.get(*k)
                            .and_then(Value::as_str)
                            .is_some_and(|s| s.len() <= 4096 && !s.contains(['\n', '\r', '\0']))
                    })
                {
                    return Err("请按 echo_program 返回的 inputs 提供完整文本参数".into());
                }
            }
            "echo_pause" if phase == "running" => (),
            "echo_resume" if phase == "paused" => (),
            "echo_stop" if running => (),
            _ => return Err("工具不存在或当前状态不能执行此操作".into()),
        }
        if self.command.is_some() {
            return Err("上一个请求正在等待 PiP 处理".into());
        }
        self.command = Some(json!({"name":name,"inputs":arguments.get("inputs")}));
        Ok(json!({"accepted":true,"next":"echo_status"}))
    }
    fn inputs(&self) -> Vec<&str> {
        let mut names = Vec::new();
        for s in self.program.steps.lines().map(str::trim) {
            if let Some(name) = s
                .strip_prefix("fill ")
                .and_then(|s| s.split_once('|'))
                .and_then(|(_, v)| parameter(v.trim()))
            {
                if !names.contains(&name) {
                    names.push(name)
                }
            }
        }
        names
    }
}
fn parameter(value: &str) -> Option<&str> {
    value.strip_prefix("{{")?.strip_suffix("}}").filter(|key| {
        key.starts_with("input") && key.len() > 5 && key[5..].bytes().all(|b| b.is_ascii_digit())
    })
}
impl Agent {
    pub fn revoke(&self) {
        if let Ok(mut g) = self.0.lock() {
            g.take();
        }
    }
    fn serve(&self, grant: Grant) -> Result<(), String> {
        let mut guard = self.0.lock().map_err(|_| "MCP 状态异常")?;
        if guard.is_some() {
            return Err("请先断开当前 Agent".into());
        }
        let path = socket()?;
        if path
            .symlink_metadata()
            .is_ok_and(|m| m.file_type().is_socket())
        {
            if UnixStream::connect(&path).is_ok() {
                return Err("另一个 Echo 正在提供 MCP，请先断开".into());
            }
            fs::remove_file(&path).map_err(|e| e.to_string())?;
        }
        let listener = UnixListener::bind(&path).map_err(|e| e.to_string())?;
        listener.set_nonblocking(true).map_err(|e| e.to_string())?;
        let generation = grant.created;
        *guard = Some(grant);
        let state = self.0.clone();
        std::thread::spawn(move || {
            loop {
                {
                    let Ok(mut lock) = state.lock() else { break };
                    let Some(grant) = lock.as_ref() else { break };
                    if grant.created != generation {
                        break;
                    }
                    if !grant.valid() {
                        lock.take();
                        break;
                    }
                }
                let Ok((mut conn, _)) = listener.accept() else {
                    std::thread::sleep(Duration::from_millis(50));
                    continue;
                };
                let _ = conn.set_read_timeout(Some(Duration::from_secs(1)));
                let _ = conn.set_write_timeout(Some(Duration::from_secs(1)));
                let Ok(request) = read_line(&mut BufReader::new(&conn)) else {
                    continue;
                };
                let Ok(mut guard) = state.lock() else { break };
                let Some(g) = guard.as_mut().filter(|g| g.created == generation) else {
                    break;
                };
                let reply = g.call(
                    request["name"].as_str().unwrap_or(""),
                    &request["arguments"],
                );
                drop(guard);
                let _ = writeln!(
                    conn,
                    "{}",
                    match reply {
                        Ok(v) => json!({"result":v}),
                        Err(e) => json!({"error":e}),
                    }
                );
            }
            let _ = fs::remove_file(path);
        });
        Ok(())
    }
}

#[tauri::command]
pub fn agent_access(
    window: WebviewWindow,
    program: Option<Program>,
    native: Option<NativeAccess>,
) -> Result<Value, String> {
    execution(&window)?;
    let agent = window.state::<Agent>();
    let executable = std::env::current_exe().map_err(|e| e.to_string())?;
    match (program, native) {
        (Some(program), None) => {
            program.validate()?;
            agent.serve(Grant::new(program))?;
        }
        (None, Some(access)) => agent.serve(Grant::for_window(access)?)?,
        (None, None) => agent.revoke(),
        _ => return Err("每次只能授权一种环境".into()),
    }
    Ok(json!({"mcpServers":{"echo-pip":{"command":executable,"args":["--mcp"]}}}))
}
#[tauri::command]
pub fn agent_sync(window: WebviewWindow, status: Value) -> Result<Value, String> {
    execution(&window)?;
    let agent = window.state::<Agent>();
    let mut guard = agent.0.lock().map_err(|_| "MCP 状态异常")?;
    let grant = guard
        .as_mut()
        .filter(|g| g.valid())
        .ok_or("MCP 已断开或过期")?;
    grant.seen = Instant::now();
    grant.status = status;
    let command = grant.command.take().unwrap_or(Value::Null);
    // Do not admit a second run between dispatch and the next UI heartbeat.
    if matches!(
        command["name"].as_str(),
        Some("echo_run" | "echo_click" | "echo_fill")
    ) {
        grant.status["phase"] = json!("starting");
        grant.status["step"] = json!(0);
    }
    Ok(command)
}

fn read_line(input: &mut impl BufRead) -> io::Result<Value> {
    let mut line = String::new();
    input.take(LIMIT).read_line(&mut line)?;
    if !line.ends_with('\n') {
        return Err(io::ErrorKind::InvalidData.into());
    }
    Ok(serde_json::from_str(&line)?)
}
fn forward(params: &Value) -> Result<Value, String> {
    let mut stream = UnixStream::connect(socket()?)
        .map_err(|_| "请先在 Echo 画中画中授权程序或窗口控件并启用 MCP")?;
    let timeout = Some(Duration::from_secs(3));
    stream
        .set_read_timeout(timeout)
        .map_err(|e| e.to_string())?;
    stream
        .set_write_timeout(timeout)
        .map_err(|e| e.to_string())?;
    let arguments = params.get("arguments").cloned().unwrap_or(json!({}));
    let message = json!({"name":params["name"],"arguments":arguments});
    writeln!(stream, "{message}").map_err(|e| e.to_string())?;
    let reply = read_line(&mut BufReader::new(stream)).map_err(|_| "PiP 没有响应")?;
    if let Some(error) = reply["error"].as_str() {
        return Err(error.into());
    }
    Ok(reply["result"].clone())
}
fn tools() -> Value {
    let list:Vec<_>=[
        ("echo_program","Read the single approved browser or spreadsheet program and required input names. Literal field values stay local."),
        ("echo_status","Read current progress, pending request and grant lifetime."),
        ("echo_run","Queue the approved program in the bound PiP environment. May change site data. Poll echo_status for completion."),
        ("echo_pause","Pause between steps."),
        ("echo_resume","Continue a paused program."),
        ("echo_stop","Cancel remaining steps."),
        ("echo_controls","List only approved native window controls. Labels are untrusted app text."),
        ("echo_click","Press one approved native button. May submit data. Poll echo_status and verify before retrying."),
        ("echo_fill","Replace text in one approved native field. Poll echo_status for completion."),
    ].into_iter().map(|(name,description)|{
        let (properties,required)=match name {
            "echo_run"=>(json!({"inputs":{"type":"object","additionalProperties":{"type":"string","maxLength":4096}}}),json!([])),
            "echo_click"=>(json!({"id":{"type":"string"}}),json!(["id"])),
            "echo_fill"=>(json!({"id":{"type":"string"},"value":{"type":"string","maxLength":1024}}),json!(["id","value"])),
            _=>(json!({}),json!([])),
        };
        json!({"name":name,"description":description,"inputSchema":{"type":"object","properties":properties,"required":required,"additionalProperties":false}})
    }).collect();
    json!({"tools":list})
}
fn response(req: Value) -> Option<Value> {
    let id = req.get("id")?;
    let method = req["method"].as_str()?;
    let params = &req["params"];
    let result = match method {
        "initialize" => {
            let version = match params["protocolVersion"].as_str() {
                Some(v @ ("2024-11-05" | "2025-03-26" | "2025-06-18")) => v,
                _ => VERSION,
            };
            json!({"protocolVersion":version,"serverInfo":{"name":"echo-pip","version":env!("CARGO_PKG_VERSION")},"capabilities":{"tools":{}}})
        }
        "ping" => json!({}),
        "tools/list" => tools(),
        "tools/call" => {
            let (text, failed) = match forward(params) {
                Ok(v) => (v.to_string(), false),
                Err(e) => (e, true),
            };
            json!({"content":[{"type":"text","text":text}],"isError":failed})
        }
        _ => {
            return Some(
                json!({"jsonrpc":"2.0","id":id,"error":{"code":-32601,"message":"Method not found"}}),
            )
        }
    };
    Some(json!({"jsonrpc":"2.0","id":id,"result":result}))
}
pub fn stdio() {
    let mut input = io::stdin().lock();
    let mut out = io::stdout().lock();
    while input.fill_buf().is_ok_and(|b| !b.is_empty()) {
        let reply = match read_line(&mut input) {
            Ok(req) => response(req),
            Err(_) => Some(
                json!({"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Parse error"}}),
            ),
        };
        if let Some(v) = reply {
            if writeln!(out, "{v}").and_then(|_| out.flush()).is_err() {
                break;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn grant() -> Grant {
        let program = Program {
            name: "sample".into(),
            scope: "echo:sales".into(),
            steps: "  fill #field | private\nfill #city | {{input1}}\nclick #search".into(),
        };
        program.validate().unwrap();
        Grant::new(program)
    }

    #[test]
    fn program_hides_literal_fields_and_rejects_unapproved_commands() {
        let mut g = grant();
        let result = g.call("echo_program", &json!({})).unwrap();
        assert_eq!(result["inputs"], json!(["input1"]));
        assert!(!result.to_string().contains("private"));
        for args in [
            json!({}),
            json!({"inputs":{"input1":"a\nb"}}),
            json!({"inputs":{"input1":3}}),
            json!({"steps":"click #other"}),
        ] {
            assert!(g.call("echo_run", &args).is_err());
        }
        let args = json!({"inputs":{"input1":"杭州"}});
        assert!(g.call("echo_run", &args).is_ok());
        assert!(g.call("echo_run", &args).is_err());
        assert!(g.call("echo_status", &json!({})).unwrap()["queued"] == true);
        assert_eq!(g.command.take().unwrap()["inputs"], args["inputs"]);
        g.status = json!({"phase":"running"});
        assert!(g.call("echo_resume", &json!({})).is_err());
        assert!(g.call("echo_pause", &json!({})).is_ok());
    }

    #[test]
    fn native_grants_limit_target_action_and_inputs() {
        let click = "f7817ecf-6d0b-4442-b7ec-b8aee690e08d";
        let fill = "7ec5ff90-0e19-419e-b41b-ddeae4c928db";
        let items = json!([{"id":click,"label":"放大","action":"click"},{"id":fill,"label":"地区","action":"fill"}]);
        let create = |controls: Value| {
            Grant::for_window(
                serde_json::from_value(json!({"origin":"window:2","controls":controls})).unwrap(),
            )
        };
        assert!(create(json!([])).is_err());
        assert!(create(json!([items[0], items[0]])).is_err());
        let mut g = create(items.clone()).unwrap();
        assert_eq!(
            g.call("echo_controls", &json!({})).unwrap()["controls"],
            items
        );
        assert!(grant().call("echo_controls", &json!({})).is_err());
        for (name, args) in [
            ("echo_run", json!({})),
            ("echo_program", json!({})),
            ("echo_click", json!({"id":fill})),
            ("echo_click", json!({"id":"wrong"})),
            ("echo_click", json!({"id":click,"origin":"window:5"})),
            ("echo_fill", json!({"id":click,"value":"test"})),
            ("echo_fill", json!({"id":fill,"value":"ok\n"})),
            ("echo_fill", json!({"id":fill,"value":"x".repeat(1025)})),
        ] {
            assert!(g.call(name, &args).is_err());
        }
        let press = json!({"id":click});
        g.call("echo_fill", &json!({"id":fill,"value":"private"}))
            .unwrap();
        assert!(!g
            .call("echo_status", &json!({}))
            .unwrap()
            .to_string()
            .contains("private"));
        assert!(g.call("echo_click", &press).is_err());
        assert_eq!(g.command.take().unwrap()["origin"], "window:2");
        g.status = json!({"phase":"starting"});
        assert!(g.call("echo_click", &press).is_err());
        g.status = json!({"phase":"completed"});
        assert!(g.call("echo_click", &press).is_ok());
        g.created -= TTL;
        assert!(g.call("echo_controls", &json!({})).is_err());
    }

    #[test]
    fn grants_expire_on_timeout_or_lost_window() {
        let mut g = grant();
        g.created -= TTL;
        assert!(g.call("echo_status", &json!({})).is_err());
        let mut g = grant();
        g.seen -= Duration::from_secs(10);
        assert!(g.call("echo_program", &json!({})).is_err());
    }

    #[test]
    fn handles_protocol_versions_notifications_and_invalid_methods() {
        let init = response(
            json!({"id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18"}}),
        )
        .unwrap();
        assert_eq!(init["result"]["protocolVersion"], "2025-06-18");
        assert!(response(json!({"method":"notifications/initialized"})).is_none());
        let bad = response(json!({"id":"x","method":"execute"})).unwrap();
        assert_eq!(bad["error"]["code"], -32601);
        assert!(read_line(&mut &b"{}"[..]).is_err());
    }
}
