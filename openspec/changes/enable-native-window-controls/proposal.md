## Why

当前 PiP 支持共享原生窗口，Agent 无法直接操作该窗口的控件。把已验证的辅助功能调用接入共享窗口，先覆盖可识别的按钮和普通输入框。

## What Changes

- 默认保持只读，用户可从选中的窗口检查并操作原生控件。
- 提供仅限勾选控件的 MCP 授权，支持列出、点击、填写和接管。
- 检测本机办公软件并以临时文件验证实际控件能力。

## Capabilities

### New Capabilities

- `native-window-controls` — 经过窗口绑定及逐项授权的原生控件操作。

### Modified Capabilities

无。

## Impact

macOS 桌面端、PiP 和本地 MCP 适配器；使用系统辅助功能权限。原有共享、录屏和程序授权保留。
