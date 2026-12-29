## Why

Echo 能投屏和录制本机窗口，但投屏无法隔离系统键鼠。需要先验证 Apple Silicon 上的独立 macOS 桌面能否支持现有业务流程，并说明哪些本地状态需要重新配置。

## What Changes

- 新增可复跑的独立探针，验证宿主虚拟化能力、恢复镜像要求、独立设备和限定目录共享。
- 用分阶段证据区分配置通过、虚拟机启动、来宾桌面操作与实际业务验收。
- 在没有可用镜像或空间不足时记录阻塞原因，保护宿主数据和现有 Echo 会话。

## Capabilities

### New Capabilities

- `isolated-desktop-verification` — 验证隔离桌面的可行性、输入边界和环境复用程度。

### Modified Capabilities

无。

## Impact

仅新增本地验证工具和文档。使用系统 Virtualization.framework 与单独签名的测试进程。现有 Echo、MCP、投屏和打包权限保持不变。
