# shared-agent-model Specification

## Purpose
TBD - created by archiving change integrate-shared-agent-model. Update Purpose after archive.
## Requirements
### Requirement: 共享模型服务
系统 MUST 为主聊天和手动记忆提炼使用同一份受控模型配置，密钥不得写入前端存储、日志或回放。
#### Scenario: 变更主模型
- **WHEN** 用户切换主模型或服务地址
- **THEN** 后续两个角色都使用新的配置，更换地址不转发旧密钥
#### Scenario: 请求失败
- **WHEN** 模型超时、拒绝请求或响应无效
- **THEN** 显示脱敏错误，不写入记忆且不自动执行工具

### Requirement: 聊天路由
系统 MUST 保留关键词匹配、独立的模型聊天和显式任务入口。
#### Scenario: 本地路由
- **WHEN** 选择关键词模式或没有模型
- **THEN** 普通聊天只走原有关键词逻辑，未命中时提供本地选项
#### Scenario: 已配置模型
- **WHEN** 选择模型模式或自动模式没有匹配到关键词
- **THEN** 将用户问题、有限的当前对话及 Echo 自身上下文交给模型，答复按纯文本展示
#### Scenario: 任务优先级
- **WHEN** 用户输入 /task
- **THEN** 打开原有任务确认表单，不向模型发送任务内容

### Requirement: 手动记忆提炼
系统 MUST 仅在用户手动发起后提炼可编辑候选，并在确认后才保存到主 Agent 的 MEMORY.md。
#### Scenario: 待确认或取消
- **WHEN** 普通聊天结束、仅生成候选或用户取消
- **THEN** 不写入任何 Agent 的长期记忆，提炼时仅发送用户确认的来源文本
#### Scenario: 用户确认
- **WHEN** 用户编辑候选并确认保存
- **THEN** 将最终文本写入 echo 的 SQLite 和 MEMORY.md，保留记忆 Agent 来源，其他 Agent 的笔记不变

### Requirement: 会话压缩与窗口提醒
系统 MUST 按不同聊天会话隔离压缩摘要，支持 /compact 命令。在近期原文即将移出 Echo 的上下文窗口或长回复将被裁剪时提示用户，禁止自动调用压缩或写入长期记忆。
#### Scenario: 主动压缩
- **WHEN** 用户在有成功轮次的会话执行 /compact 或点击提示中的压缩按钮
- **THEN** 使用当前主模型合并已有摘要和新增对话，保留原文供回看，下一轮使用摘要与压缩后的新消息
#### Scenario: 窗口提醒
- **WHEN** 当前会话未压缩的成功轮次达到 5 轮或单条回复超过 2000 字
- **THEN** 显示可暂缓的提示，不阻断继续聊天，不自动发送额外请求
#### Scenario: 隔离与重试
- **WHEN** 切换会话、压缩失败或存在尚未完成的回复
- **THEN** 不串用摘要，不替换原有上下文，不更改长期记忆，允许稍后重试

