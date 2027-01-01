## Why

目前 Echo 主聊天只能匹配演示场景，用户需要用一个模型完成普通对话和按需提炼长期记忆，同时保留离线关键词聊天与既有 /task 工作流。

## What Changes

- 增加桌面端共享的模型服务。主 Agent 与记忆 Agent 复用同一个服务地址、模型和凭据。
- 聊天提供自动、模型和关键词路由。任务命令优先，关键词模式不调用模型。
- 用户主动选择文本发起记忆提炼，预览、编辑并确认后写入 Echo 的长期记忆。保留原有按 Agent 手动记笔记的功能。

## Capabilities

### New Capabilities

- `shared-agent-model` 规定模型配置、聊天路由、提炼与显式保存的边界。

## Impact

Rust 通过仅主窗口可用的 IPC 访问用户配置的兼容 Chat Completions 的服务。在 add-local-agent-memory 基础上增加来源标记，沿用原 SQLite 和 Markdown 写入路径。保留固定流程执行器与授权机制。

## 会话补充需求

每个会话提供 /compact 和可暂缓的上下文窗口提醒。压缩沿用主模型，原文保留在会话内。
