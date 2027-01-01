# EchoDesk 开发工作流指南：OpenSpec × pstack 协同手册

> 适用仓库：`/Users/lh/Workspace/EchoDesk`（远端：`https://github.com/ghlonghan007/EchoDesk.git`）  
> 目标：用 **OpenSpec** 管住需求边界、架构演进与历史真相源；用精选 **pstack** 技能管住分析深度、类型纪律、防回归与验证闭环。

---

## 1. 一图看懂分工：为什么两者互补而非互斥

```text
仓库级规格账本（持久化，跨会话、跨工具）          执行期工程纪律（按需加载，提升单次交付质量）
┌─────────────────────────────────────┐         ┌──────────────────────────────────────┐
│              OpenSpec               │         │           pstack (18 精选)            │
│                                     │         │                                      │
│  1. Explore  摸清现状与问题边界      │ ◄─────► │  how / why          摸清代码与历史决策│
│  2. Propose  写 proposal/design/spec│ ◄─────► │  architect          先定类型与模块边界│
│              + tasks 清单           │ ◄─────► │  interrogate        对抗评审找盲点    │
│  3. Apply    逐项实现任务            │ ◄─────► │  tdd + principle-*  先测后写、防过度抽象│
│                                     │ ◄─────► │  typescript-best-practices 前端类型规范│
│  4. Verify   核对验收与影响面        │ ◄─────► │  blast-radius       实跑证明无连带破坏│
│                                     │ ◄─────► │  show-me-your-work  留存可复审决策日志│
│                                     │ ◄─────► │  unslop             去 AI 腔文档润色  │
│  5. Archive  合并入 openspec/specs/  │ ◄─────► │  correct            把重复错误固化进检查│
└─────────────────────────────────────┘         └──────────────────────────────────────┘
```

一句话记住：
- **OpenSpec** 回答：**做什么（What）、为什么做（Why）、改了哪些契约（Spec Delta）、做到哪一步（Tasks）**。
- **pstack** 回答：**怎么拆模块（architect）、怎么不改坏别处（blast-radius）、怎么先写测试（tdd）、怎么防止越写越烂（principle-* / correct）**。

---

## 2. 本仓库已完成的配置清单

### 2.1 OpenSpec 目录现状（`openspec/`）

- **已归档并沉淀的 8 份主规格**（`openspec/specs/`）：
  `agent-flow`、`agent-memory`、`chat-tasks`、`chrome-tab-automation`、`native-window-controls`、`pip-interface`、`shared-agent-model`、`task-replay`。
- **当前 3 个活跃变更**（`openspec/changes/`）：
  - `verify-sales-daily-report`（0/17 tasks — 销售日报核验业务闭环）
  - `verify-macos-user-sessions`（4/7 tasks — macOS 双用户后台会话实验）
  - `verify-isolated-macos-desktop`（5/9 tasks — 独立桌面虚拟化验证）
- **多工具指令已就位**：
  - Antigravity / Cursor：`/opsx-explore`、`/opsx-propose`、`/opsx-apply`、`/opsx-update`、`/opsx-sync`、`/opsx-archive`
  - Claude Code：`/opsx:explore`、`/opsx:propose`、`/opsx:apply`、`/opsx:update`、`/opsx:sync`、`/opsx:archive`
  - Codex：自动识别 `.codex/skills/openspec-*`

### 2.2 已安装的 18 个精选 `pstack` 技能（`.agents/skills/`，由 `skills-lock.json` 锁定）

#### A. 主动调用型工作流技能（10 个）

| 技能名 | 何时触发 | 对 EchoDesk 的实际用途 |
| --- | --- | --- |
| `how` | 改动前不熟某模块链路 | 梳理 `live.rs`、`chrome.rs`、`workspace.js` 的真实调用链与职责归属 |
| `why` | 疑惑某段代码为什么这样写 | 追溯历史取舍（如为什么用临时签名缓存、为什么禁 `eval`），防止改回旧坑 |
| `architect` | 写代码前定模块/接口形状 | 设计 `echo-core`、`ResourceLease`、IPC 协议、React `ViewHost` 边界 |
| `interrogate` | 重大设计稿或高危代码评审 | 对抗式挑刺，且要求用实跑验证盲点，避免纸上谈兵 |
| `tdd` | 纯逻辑算法或明确本地 Bug | 聚合滑动窗口边界、归一化点击坐标、权限交集、幂等回执校验 |
| `blast-radius` | 合并关键改动前 | 超出当前 diff 查找隐藏破坏点，并用真实运行结果证明安全 |
| `show-me-your-work` | 长任务、多阶段重构 | 产出可审查的决策日志（TSV：做了什么、为什么、证据、结果） |
| `unslop` | 写完文档、提案、README 后 | 清除 AI 套话与空泛表述，让规格书和文档紧凑准确 |
| `correct` | 发现 Agent 反复犯同一错 | 把教训升级为类型、lint、脚本或测试，而不是往提示词里堆文字 |
| `create-verification-skill` + `maintain-verification-skill` | 建立/维护端到端控制脚本 | 后续为 EchoDesk 生成并维护自动驱动真实 UI/MCP/服务的项目验证技能 |

#### B. 工程原则与语言规范技能（8 个）

| 技能名 | 约束核心 |
| --- | --- |
| `principle-type-system-discipline` | 用 Rust/TS 类型让非法状态不可表示，在边界解析外部输入，穷尽枚举分支 |
| `principle-make-operations-idempotent` | 写操作、停止/释放、重连、导出在崩溃与重试下收敛到同一终态 |
| `principle-boundary-discipline` | 校验集中在系统边界（IPC / 配置 / 外部服务），内部信任强类型与纯函数 |
| `principle-prove-it-works` | 必须对真实运行产物取证验证，绝不拿“编译通过”当完成 |
| `principle-laziness-protocol` | 优先删减和最小改动，抑制过早抽象与多余中间层 |
| `principle-test-behavior-not-implementation` | 测可观测行为而非内部实现细节，重构时测试不脆 |
| `typescript-best-practices` | M2 起编写 React + TypeScript 代码时的类型与工程规范 |

> 注：未全量安装 `pstack` 全部 60 个技能（例如 `poteto-mode`、`ketchup-video`、`make-bot-ui`），刻意避免提示词过载。若后续对复杂并发状态机需要形式化模型检查，再按需补装 `create-formal-verification-skill` 或 `statechart`。

---

## 3. 变更分级决策矩阵（避免杀鸡用牛刀）

动手前先花 10 秒判定当前改动属于哪一级：

| 级别 | 典型例子 | OpenSpec | 推荐搭配的 pstack 技能 | 必须跑的验收 |
| --- | --- | --- | --- | --- |
| **L1 轻量** | 修明确小 Bug、调 CSS、改文案、补单测 | **不开** | 仅必要时用 `tdd` | `./scripts/verify.sh fast` |
| **L2 标准** | 新增单个组件/IPC、小范围重构、补一个验证项 | **轻量开**（proposal + tasks） | `how` → `tdd` → `blast-radius` → `unslop` | `./scripts/verify.sh fast` + 相关 `ui` 测试 |
| **L3 架构/里程碑** | M1 浏览器租约与 Epoch、M2 新前端壳、M3 数据库与审核、销售日报闭环 | **完整开**（proposal + design + spec delta + tasks） | `how`/`why` → `architect` → `interrogate` → `tdd` → `blast-radius` → `show-me-your-work` | `./scripts/verify.sh fast` + `ui` + `build` + 真机验证 |

---

## 4. 标准操作 SOP（从想法到归档）

### 阶段 A：建分支 + 探索现状（L2 / L3）
1. 从干净的 `main` 切短分支：
   ```bash
   git switch -c feat/<change-name>
   ```
2. 在对话里先用：
   - **OpenSpec**：输入 `/opsx-explore`（Claude Code 为 `/opsx:explore`）
   - **pstack 口令**：「先用 `how` 和 `why` 摸清 `<模块>` 的现有链路和历史原因，先不要改代码。」

### 阶段 B：立提案与接口设计（L2 / L3）
1. 生成变更目录与四件套（`proposal.md`、`design.md`、`specs/`、`tasks.md`）：
   - 对话输入：`/opsx-propose <change-name>`
2. L3 架构变更在写代码前多走两步：
   - **定接口**：「用 `architect` 先给出 Rust 类型、状态转换和边界签名，遵循 `principle-type-system-discipline` 和 `principle-laziness-protocol`。」
   - **挑刺**：「用 `interrogate` 对这份 `design.md` 做对抗评审，找出竞态、泄漏或权限盲点。」
3. 终端检查提案格式：
   ```bash
   openspec validate <change-name>
   openspec status --change <change-name>
   ```

### 阶段 C：按清单实现与自测（L1 / L2 / L3）
1. 对话输入：`/opsx-apply <change-name>`
2. 实现时明确告知 Agent：
   - 核心逻辑先用 `tdd` 写失败测试；
   - 写操作/恢复逻辑遵循 `principle-make-operations-idempotent`；
   - 跨端或长耗时多步任务配合 `show-me-your-work` 记录关键决策与证据。

### 阶段 D：爆炸半径核查、验证与去噪（合并前必做）
1. 在对话里执行一次合并前自审：
   - 「对当前分支 diff 运行 `blast-radius`，找出 grep 看不出的破坏点并跑命令证明。」
   - 如有文档改动：「对新增文档跑一遍 `unslop`。」
2. 在终端执行统一验收：
   ```bash
   ./scripts/verify.sh fast
   # 涉及前端交互时：
   ./scripts/verify.sh ui
   # 涉及打包、签名、Build 脚本或里程碑发版时：
   ./scripts/verify.sh build
   ```

### 阶段 E：归档规格 + 固化防错 + 合入主线
1. 归档本次变更，把 spec delta 合并进 `openspec/specs/`（对话输入 `/opsx-archive`，或终端执行）：
   ```bash
   openspec archive -y <change-name>
   openspec validate --all
   ```
2. 若本次踩了重复坑，在对话里跑一句 `/correct`（把经验编码成 `scripts/verify.sh` 检查、Rust 类型约束或测试）。
3. 合并到 `main`；若完成一个里程碑，打语义化 Tag（例如 `git tag v0.11.0-m1`）。

---

## 5. 三个高频实战剧本（直接照抄提示词）

### 剧本 1：启动 M1 重构（浏览器租约与 `pageEpoch` / `roomEpoch`）— L3
```text
1. 终端：git switch -c refactor/m1-live-lease
2. 对话：先用 how 和 why 梳理 src/live.rs 和 ui/live.js 当前连接、换房、坐标换算的完整链路和历史取舍。
3. 对话：/opsx-propose refactor-live-resource-lease
         请结合 architect 技能设计 Rust 侧 ResourceLease、pageEpoch/roomEpoch 和幂等 stop 协议，先只出提案和类型草图。
4. 对话：用 interrogate 审查 openspec/changes/refactor-live-resource-lease/design.md，重点攻重复 connect、跨页迟到事件和异常退出释放。
5. 对话：/opsx-apply refactor-live-resource-lease（核心状态机用 tdd 驱动）。
6. 合并前：对当前改动跑 blast-radius，再在终端跑 ./scripts/verify.sh fast && ./scripts/verify.sh build。
7. 收尾：openspec archive -y refactor-live-resource-lease
```

### 剧本 2：继续推进已有草案 `verify-sales-daily-report`（销售日报核验）— L3
```text
1. 终端：git switch -c feat/sales-daily-report
         openspec show verify-sales-daily-report
2. 对话：先结合 openspec/changes/verify-sales-daily-report/tasks.md 和 principle-boundary-discipline，拆出 P0.1 的第一批可测试任务，用 tdd 先写 12 个核算与异常用例测试。
3. 推进完成后：跑 blast-radius + ./scripts/verify.sh fast + ./scripts/verify.sh ui。
4. 全部 17 项完成并验证后：openspec archive -y verify-sales-daily-report
```

### 剧本 3：修一个小 Bug（例如快捷键冲突或文案错误）— L1
```text
1. 终端：git switch -c fix/shortcut-conflict
2. 对话：定位问题并用 tdd 补一个最小回归测试再修复（不开 OpenSpec）。
3. 终端：./scripts/verify.sh fast
4. 合并并删分支。
```

---

## 6. 命令速查表 & 需要你亲自执行的命令提醒

### 6.1 首次开启新仓：请你在终端亲自跑以下 4 组命令

> 说明：远端推送、本机依赖安装、应用签名打包和旧目录清理涉及账号鉴权或环境副作用，已留给你核对后执行。

```bash
# ① 进入独立新仓，确认 Git 身份（如需把提交邮箱改为 GitHub 邮箱，先设置局部 config）
cd /Users/lh/Workspace/EchoDesk
git status
git log -n 5 --oneline
# 可选：为本仓库单独设置 GitHub 身份（当前全局为 Gitee noreply 邮箱）
# git config user.name "ghlonghan007"
# git config user.email "<你的 GitHub 邮箱或 noreply 邮箱>"

# ② 首次推送主线并打基线标签到 GitHub
git push -u origin main
git tag -a v0.10.0-baseline -m "EchoDesk baseline migrated from Echo 0.10.0"
git push origin v0.10.0-baseline

# ③ 在新路径安装本机 Node 测试与直播运行依赖，并生成最新 MCP 绝对路径配置
npm --prefix tests ci --ignore-scripts
npm --prefix live/workspace ci --ignore-scripts --no-audit --no-fund
./scripts/verify.sh fast
./scripts/verify.sh build

# ④ （确认新仓一切正常后再做）清理此前误迁进 creator 仓库的临时拷贝，保持 13 课纯净
# rm -rf /Users/lh/Workspace/creator/echo-agent/apps
```

### 6.2 如果你在 Claude Code / Cursor 中也要读取 `.agents/skills/` 的 `pstack` 技能

Antigravity 与 Codex 会直接读取项目下的 `.agents/skills/`。如果你也会在 Claude Code 或 Cursor 里打开本仓库，可以按需执行：

```bash
cd /Users/lh/Workspace/EchoDesk
npx skills install -a claude-code -a cursor
```

如后续想按需增补某个 `pstack` 技能（例如形式化验证或对抗多候选）：

```bash
npx skills add backnotprop/pstack -p -y --skill statechart
# 或升级已锁定技能
npx skills update -p
```

### 6.3 日常高频命令速查

| 目的 | 命令 |
| --- | --- |
| 看活跃变更与主规格 | `openspec list` / `openspec list --specs` |
| 校验全部 OpenSpec | `openspec validate --all` |
| 归档已完成变更 | `openspec archive -y <change-name>` |
| OpenSpec 健康诊断 | `openspec doctor` |
| 查看已装 pstack 技能 | `npx skills list` |
| 提交前快速验收 | `./scripts/verify.sh fast` |
| 跑 Playwright UI 回归 | `./scripts/verify.sh ui` |
| 编译打包与签名校验 | `./scripts/verify.sh build` |
| 同步修改后的 `ui/live-*.js` 副本 | `cp ui/live-rules.js live/rules.js && cp ui/live-agent.js live/embedded/agent.js` |
