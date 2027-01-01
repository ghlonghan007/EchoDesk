# agent-memory Specification

## Purpose
TBD - created by archiving change add-local-agent-memory. Update Purpose after archive.
## Requirements
### Requirement: 本机会话索引
系统 MUST 持久化 /task 摘要并按 Agent、任务名与成功结果检索，按会话分组，且独立于回放容量。
#### Scenario: 重启和检索
- **WHEN** 重启后多次同步同一个任务并搜索中文短词或完整短语
- **THEN** 每个命中的会话只展示一次，能查看历次摘要，不包含文件、参数、失败详情或画面
#### Scenario: 继续会话
- **WHEN** 用户选择继续一个历史会话
- **THEN** 只预填对应 Agent、任务名和类型，等待用户重新选择必要资源并确认

### Requirement: 可控的 Agent 身份与笔记
系统 MUST 允许用户查看和编辑各 Agent 的独立身份，手动或从任务摘要保存一条有来源的记忆，更新对应的 SOUL.md 与 MEMORY.md。
#### Scenario: 编辑与遗忘
- **WHEN** 用户修改一条笔记并确认遗忘
- **THEN** 修改保留原始来源，遗忘后笔记从列表、Markdown 和后续上下文消失，来源会话保留
#### Scenario: 跨 Agent 请求
- **WHEN** 请求引用其他 Agent 的来源、笔记或非法目录名
- **THEN** 拒绝写入，原始数据不变

### Requirement: 有限的执行上下文
系统 MUST 在启动 Worker 前隔离身份、笔记及同会话历史，且不得据此授予权限或执行额外操作。
#### Scenario: 超量参考内容
- **WHEN** 身份、笔记或历史超过预算
- **THEN** 按字符及行数限制裁剪并标示截断，原文不写入回放或执行日志
#### Scenario: 读取失败
- **WHEN** 数据库读取失败
- **THEN** 提示上下文不可用，仍可执行用户确认的固定流程

