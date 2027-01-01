# Echo Windows 测试与移植 TODO

## 先跑界面回归

在 Windows 上用能访问该仓库的 GitHub 账号拉取代码。已克隆的工作区从仓库根目录执行第三行起的命令。需要 Git、Node.js 22（含 npm）和本机 Chrome。

```powershell
git clone -b main https://github.com/ghlonghan007/EchoDesk.git
Set-Location EchoDesk
git rev-parse HEAD
npm.cmd --prefix tests ci --ignore-scripts
$env:ECHO_SCREENSHOTS = (New-Item -ItemType Directory -Force target/win-check).FullName
npm.cmd --prefix tests test
```

安装或测试失败时先检查报错。可单独运行 `npm.cmd --prefix tests run unit` 和 `npm.cmd --prefix tests run ui`。前者覆盖六组脚本，后者用 Playwright 启动临时 Chrome，运行聊天任务和独立小窗测试。测试使用真实 Worker 和 XLSX 样本，桌面 IPC 为模拟实现。截图写入 `target/win-check`。原生桌面端还需要移植，尚无已验证的 Windows 安装包。

## 复制给 Windows 上的 Codex

```text
请在当前 Echo 仓库的 Windows 真机上直接执行以下 TODO，先验证现状，再按优先级做最小修复并复测。先读 README.md、openspec/config.yaml 和 openspec/changes/run-chat-tasks-in-workspace。记录 git rev-parse HEAD、Windows 版本和架构、工具链版本。保留本地修改。用 OpenSpec 建立 Windows 适配变更并更新任务状态。如果有 windows-desktop-e2e 技能，用它检查原生窗口，用 Playwright 测 WebView 内容。

P0 先让聊天任务跑通
- 按 WINDOWS-TODO.md 顶部命令跑六组脚本和两组浏览器测试。即使 Rust 构建受阻，也要单独交付这部分结果。记录第一条真实错误和复现步骤。
- 检查 stable Rust MSVC、Visual Studio C++ Build Tools、Windows SDK、WebView2 Runtime。执行 cargo check --locked、cargo test --locked、cargo build --locked 和 cargo run --locked。修复后复跑。用单独测试数据目录，避免覆盖现有用户数据。确认打包资源、图标、主窗口、控制台和退出行为。
- 优先检查 src/mcp.rs 的 Unix socket 和文件权限、src/recording.rs 与 src/sheets.rs 的 Unix 扩展、src/window_capture.rs 和录屏的 Objective-C 符号、src/main.rs 的 macOS 窗口样式，以及 /usr/bin/open 和 Chrome 路径。按平台拆分，保留 Mac 原有行为。暂不支持的能力明确标为不可用，不返回虚假成功。检查 Windows 的 Ctrl+K、标题栏及缩放。
- 在真实 echo-desktop.exe 中验证 /task、搜索 task 和 tesk。开始前只有聊天内的 AG-UI 动态表单，无右侧执行区和子任务。点「开始执行」后只创建一个本地 Worker，主窗口右侧上方显示执行画面，下方显示日志。不要自动弹独立窗。保持侧栏 Agent 广场、Agent、Tasks、执行记录，输入框仅在需要时出现。
- 运行销售示例，预期 3 条明细、合计 ¥6,664.00。检查暂停、继续、停止、接管、失败及聊天回传。重启后从 Tasks 和执行记录查看日志，不能重放动作。用 tests/fixtures/echo-sales.xlsx 副本验证 C2 填写和导出、接管后手动改值、E2 公式拒写及原件哈希不变。区分工作簿副本与控制真实 Excel 应用。

- 在「执行记录」验证三联回放。对话、右上画面和右下日志同步，点击步骤、播放暂停、拖动进度和倍速有效。重启后测试内置示例、有授权快照、无授权和删除画面四种情况。回放期间不得再次调用自动化工具。

- 在聊天和三联回放里展开「执行过程」以及单条工具调用。检查同名调用的编号、耗时、脱敏参数和结果，点击定位后画面和日志同步。回到确认前不得提前显示确认结果。检查旧记录，确保没有虚构的调用信息。

P1 验证不抢键鼠的 PiP
- 使用系统选择器选定单个测试窗口后，用 Windows Graphics Capture 验证记事本和已安装的 Excel 的实时预览、换源、停止、窗口关闭和录屏回放。检查原生 UI Automation 能否通过 Invoke/Value 操作明确确认的控件。只用测试文件。检查 Chrome 扩展能否配对同一配置下的测试标签页，录制、回放并撤销授权。
- 在另一窗口持续输入，记录操作前后前台窗口、焦点、鼠标坐标和输入内容。任何抢焦点、移动指针、串字都记为失败。禁止用全局键鼠注入降级。记录目标应用和权限限制。未跑过的用例标为未验证。
- MCP 适配仅限当前用户的本地通信，例如受 ACL 限制的命名管道。测试未授权、授权到期、切换目标、停止和撤销后均拒绝执行。不要开放网络端口替代本机授权。

P2 独立会话单独验证
- 报告当前 Windows 版本和许可下，普通用户隔离会话能否在主桌面继续工作的同时保持图形输出、自动化和 PiP。把同桌面后台控件操作与独立用户会话分开验收。未经明确同意，不创建账号、不切换或注销用户、不开远程桌面、不改系统安全策略。需要这些操作时列出最小前提，继续其余用例。

交付中文报告，列出每项通过、失败、阻塞或未验证，区分模拟 IPC、真实 WebView2 和原生应用。附启动命令、实际产物路径、脱敏截图和日志、修改文件、仍需处理的问题。运行 openspec validate --all --strict 和 git diff --check。不要自动推送。
```
