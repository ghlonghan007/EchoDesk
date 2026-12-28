//! Only the trusted PiP may choose a source. Video never goes through the
//! Chrome bridge, a network listener or the agent's program API.
use crate::recording::{execution, Recorder};
use serde::Deserialize;
use serde_json::Value;
use std::ffi::c_void;
use tauri::{Manager, WebviewWindow};
use tokio::sync::oneshot;

type Receive = extern "C" fn(*mut c_void, *const u8, usize);
extern "C" {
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

async fn request(op: i32, key: u64) -> Result<Vec<u8>, String> {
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
    unsafe { echo_window_call(op, key, Box::into_raw(Box::new(tx)).cast(), Some(receive)) }
    rx.await.map_err(|_| "窗口选择已取消".to_string())
}

#[tauri::command]
pub async fn native_window(
    window: WebviewWindow,
    op: Command,
    key: Option<u32>,
) -> Result<Value, String> {
    execution(&window)?;
    let bytes = request(op as i32, key.unwrap_or_default().into()).await?;
    if bytes.is_empty() {
        return Err("共享单个应用窗口需要 macOS 14 或更高版本".into());
    }
    let mut result: Value = serde_json::from_slice(&bytes).map_err(|_| "无法读取共享窗口状态")?;
    if let Some(msg) = result["error"].as_str() {
        return Err(msg.into());
    }
    if result["selected"] == true {
        window.state::<crate::chrome::Chrome>().stop();
        window.state::<crate::mcp::Agent>().revoke();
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
    execution(&window)?;
    let key = origin
        .strip_prefix("window:")
        .and_then(|s| s.parse::<u64>().ok())
        .ok_or("无效窗口")?;
    let bytes = request(FRAME, key).await?;
    if bytes.is_empty() {
        return Err("窗口已切换或暂不可见".into());
    }
    window.state::<Recorder>().frame(&origin, &bytes);
    Ok(tauri::ipc::Response::new(bytes))
}
