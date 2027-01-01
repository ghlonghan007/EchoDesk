# AGENTS.md — EchoDesk 仓库协作与工程规范

EchoDesk（回声工作台）是面向企业场景的**本地可控、可审计、可回放数字员工桌面工作台**（Rust + Tauri，前端按阶段迁往 React + TypeScript）。

完整工作流手册见 [docs/workflow/openspec-and-pstack-guide.md](docs/workflow/openspec-and-pstack-guide.md)，重构设计与演进路线见 [docs/agents/architecture/code-structure.md](docs/agents/architecture/code-structure.md) 与 [docs/echo-role-roadmap.md](docs/echo-role-roadmap.md)。

## 1. 仓库目录地图

- `src/`：Tauri 桌面宿主、原生窗口/录屏（ObjC `*.m`）、MCP 服务、本地 HTTP 服务、记忆库、共享模型与直播桥接。
- `ui/`：当前 v1 桌面工作区前端（过渡期保留，新壳接管前勿破坏既有回归）。
- `web/`：本机 Web 管理后台与审批界面。
- `live/`：抖音直播副驾的本地 Python ASR / 精识别与 Playwright 浏览器助手（`live/rules.js` 与 `live/embedded/agent.js` 为普通副本，须与 `ui/` 对应文件保持一致，禁止改回 Git symlink）。
- `chrome-extension/`：Chrome 标签页后台操作扩展。
- `tests/`：JS 单元测试、Playwright UI/E2E 回归、Python MCP 与本地服务测试。
- `openspec/`：仓库级规格真相源（`specs/` 为已归档主规格，`changes/` 为进行中变更）。
- `.agents/skills/`：项目级精选 `pstack` 工程技能（由 `skills-lock.json` 锁定版本）。
- `scripts/verify.sh`：统一验证入口（`fast` / `ui` / `build`）。

## 2. 验证命令（声明完成前必须实跑）

```bash
# 快速离线验证（文件同步检查 + OpenSpec 校验 + Rust 单元测试 + JS 单元测试）
./scripts/verify.sh fast

# 界面回归（需先运行 npm --prefix tests ci --ignore-scripts）
./scripts/verify.sh ui

# 完整编译与 macOS 签名打包（更新 target/echo-mcp.* 路径）
./scripts/verify.sh build
```

## 3. OpenSpec × pstack 变更分级规则

| 级别 | 范围 | 必走流程 |
| --- | --- | --- |
| **L1 轻量** | 单点小 Bug、样式微调、文案/文档修正 | 不开 OpenSpec；直接短分支 → 必要时 `tdd` → `./scripts/verify.sh fast` |
| **L2 标准** | 新功能、新 IPC 命令、单模块重构 | OpenSpec（`propose` → `apply` → `archive`）+ `blast-radius` + `tdd` + `unslop` + `./scripts/verify.sh fast` |
| **L3 架构/协议** | 里程碑重构、状态机（租约/Epoch/审批）、存储 Schema、跨端协议 | 完整 OpenSpec + `how`/`why` + `architect` + `interrogate` + `blast-radius` + `show-me-your-work` + 真机验收 + 归档打 Tag |

## 4. 工程红线

1. **禁止跳过验证宣称完成**：严格遵循 `principle-prove-it-works`，交付结论必须附真实命令与输出。
2. **禁止静默回退与绕权**：缺失口径/字段/权限时必须显式报错或等待人工确认；写操作必须满足幂等（`principle-make-operations-idempotent`）。
3. **禁止污染用户真实数据**：测试必须隔离 `ECHO_DATA_DIR` / 临时目录；不得将真实凭据、Cookie、客户数据、直播原文写入仓库或日志。
4. **开发态直播运行时检查**：`src/live.rs` 在缺少 `live/workspace/node_modules` 或 `target/live/venv` 时会回退到 `~/Library/Application Support/dev.echo.live.runtime`，调试直播代码前务必确认加载目录。
5. **变更闭环**：每个已完成的 OpenSpec change 在合并前必须执行 `openspec archive -y <name>`，禁止长期堆积未归档变更。
6. **禁止使用 Git symlink**：为保证 Windows 克隆与验证正常，不得在仓库中引入符号链接。
