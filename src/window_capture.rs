//! Only the trusted workspace or PiP may choose a source. Video never goes through the
//! Chrome bridge, a network listener or the agent's program API.
use crate::recording::{task_host, Recorder};
use serde::Deserialize;
use serde_json::Value;
use std::ffi::{c_char, c_void, CString};
use tauri::{Manager, WebviewWindow};
use tokio::sync::oneshot;

type Receive = extern "C" fn(*mut c_void, *const u8, usize);
extern "C" {
    fn echo_control_call(
        key: u64,
        input: *const c_char,
        ctx: *mut c_void,
        callback: Option<Receive>,
    );
    fn echo_window_call(op: i32, key: u64, ctx: *mut c_void, callback: Option<Receive>);
}

#[derive(Deserialize, Clone, Copy)]
#[serde(rename_all = "snake_case")]
#[repr(i32)]
pub enum Command {
    Reset = 0,
    Pick = 1,
    List = 2,
    Thumbnail = 3,
    Select = 4,
    Status = 5,
    Stop = 7,
    Forget = 8,
    Cancel = 9,
}
const FRAME: i32 = 6;

pub fn reset() {
    // Fire-and-forget release, including when the PiP has already gone away.
    unsafe { echo_window_call(Command::Reset as i32, 0, std::ptr::null_mut(), None) }
}

async fn request(op: i32, key: u64, input: Option<CString>) -> Result<Vec<u8>, String> {
    extern "C" fn receive(ctx: *mut c_void, ptr: *const u8, len: usize) {
        // Each native operation invokes its callback once, including cancellation.
        let tx = unsafe { Box::from_raw(ctx.cast::<oneshot::Sender<Vec<u8>>>()) };
        let data = if ptr.is_null() || len == 0 {
            Vec::new()
        } else {
            unsafe { std::slice::from_raw_parts(ptr, len) }.to_vec()
        };
        let _ = tx.send(data);
    }
    let (tx, rx) = oneshot::channel::<Vec<u8>>();
    let ctx = Box::into_raw(Box::new(tx)).cast();
    // The native side copies the input before scheduling work on its queue.
    unsafe {
        match input {
            Some(data) => echo_control_call(key, data.as_ptr(), ctx, Some(receive)),
            None => echo_window_call(op, key, ctx, Some(receive)),
        }
    }
    rx.await.map_err(|_| "窗口选择已取消".to_string())
}

#[tauri::command]
pub async fn native_window(
    window: WebviewWindow,
    op: Command,
    key: Option<u32>,
) -> Result<Value, String> {
    task_host(&window)?;
    let bytes = request(op as i32, key.unwrap_or_default().into(), None).await?;
    if bytes.is_empty() {
        return Err("共享单个应用窗口需要 macOS 14 或更高版本".into());
    }
    let mut result: Value = serde_json::from_slice(&bytes).map_err(|_| "无法读取共享窗口状态")?;
    if let Some(msg) = result["error"].as_str() {
        return Err(msg.into());
    }
    if matches!(op, Command::Stop | Command::Reset) || result["selected"] == true {
        window.state::<crate::mcp::Agent>().revoke();
    }
    if result["selected"] == true {
        window.state::<crate::chrome::Chrome>().stop();
        window.state::<crate::preview::Sharing>().stop();
    }
    if result["desktop"] == true {
        result["interrupted"] = Value::Bool(window.state::<Recorder>().interrupted());
    }
    Ok(result)
}

#[tauri::command]
pub async fn native_frame(
    window: WebviewWindow,
    origin: String,
) -> Result<tauri::ipc::Response, String> {
    task_host(&window)?;
    let key = origin
        .strip_prefix("window:")
        .and_then(|s| s.parse::<u64>().ok())
        .ok_or("无效窗口")?;
    let bytes = request(FRAME, key, None).await?;
    if bytes.is_empty() {
        return Err("窗口已切换或暂不可见".into());
    }
    window.state::<Recorder>().frame(&origin, &bytes);
    Ok(tauri::ipc::Response::new(bytes))
}

pub fn valid_control_id(id: &str) -> bool {
    id.len() == 36
        && id.bytes().enumerate().all(|(i, b)| {
            if matches!(i, 8 | 13 | 18 | 23) {
                b == b'-'
            } else {
                b.is_ascii_hexdigit()
            }
        })
}
pub fn valid_fill(value: &str) -> bool {
    value.encode_utf16().count() <= 1024 && !value.chars().any(char::is_control)
}
pub fn window_key(origin: &str) -> Result<u64, String> {
    origin
        .strip_prefix("window:")
        .and_then(|s| s.parse::<u64>().ok())
        .filter(|k| *k > 0)
        .ok_or_else(|| "无效窗口".into())
}

#[tauri::command]
pub async fn native_control(
    window: WebviewWindow,
    origin: String,
    action: String,
    id: Option<String>,
    value: Option<String>,
) -> Result<Value, String> {
    task_host(&window)?;
    let key = window_key(&origin)?;
    match (action.as_str(), id.as_deref(), value.as_deref()) {
        ("inspect" | "release", None, None) => (),
        ("click", Some(id), None) if valid_control_id(id) => (),
        ("fill", Some(id), Some(v)) if valid_control_id(id) && valid_fill(v) => (),
        _ => return Err("无效控件或操作参数，请使用不超过 1024 字的单行文本".into()),
    }
    let args = serde_json::json!({"action":action,"id":id,"value":value});
    let input = CString::new(args.to_string()).map_err(|_| "无效参数")?;
    let bytes = request(0, key, Some(input)).await?;
    let result: Value = serde_json::from_slice(&bytes).map_err(|_| "无法读取控件状态")?;
    if let Some(msg) = result["error"].as_str() {
        return Err(msg.into());
    }
    Ok(result)
}
