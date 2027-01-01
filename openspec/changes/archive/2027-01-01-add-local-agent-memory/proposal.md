## Why

Echo 的任务回放只在 WebView 保留最近 100 次记录。用户需要在本机找回早先的任务，并能决定每个 Agent 在后续执行中可参考的内容。

## What Changes

- 为本地 /task 提供独立的会话索引，可按 Agent 和关键词检索并继续。
- 在右侧增加会话历史、记忆和身份视图。仅在用户明确保存时写入长期记忆，保留来源。
- 启动子 Agent 前组装有长度上限的上下文，隔离不同 Agent 和不同会话。

## Capabilities

### New Capabilities

- `agent-memory` 规范本机会话、身份、长期记忆和上下文的生命周期。

## Impact

新增 Rust SQLite 依赖、主窗口 IPC 和本机数据目录。沿用原回放、权限与工具确认机制。本期不接入外部模型、跨设备同步或自动提取。
