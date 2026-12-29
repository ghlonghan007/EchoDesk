## Why

现有 Chrome 标签页只支持投屏。需要在保留登录状态的同时，允许用户把单个页面的操作交给 Echo，无需安装虚拟机。

## What Changes

- 新增用户主动配对的 Chrome 扩展和 PiP 入口，保留原有只读投屏。
- 复用单页上的点击、填写、录制、保存、暂停、接管及 MCP 授权。
- 断开或换页即撤销会话，不使用全局键鼠。

## Capabilities

### New Capabilities

- `chrome-tab-automation` — 配对一个页面并对其进行有限操作。

### Modified Capabilities

无。

## Impact

涉及桌面端回环服务、PiP、扩展打包及测试。无需更改用户的 Chrome 配置或开放调试端口。
