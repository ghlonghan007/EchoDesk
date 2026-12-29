# 验证范围

- macOS Apple Silicon 版 Echo 0.10.0 使用单独的测试目录。实测在聊天创建销售任务、开始、暂停和继续。主窗口右侧显示工作表和日志，未自动弹出第二个窗口。聊天结果为 3 条销售明细，合计 ¥6,664.00。
- `npm --prefix tests ci --ignore-scripts` 后运行 `npm --prefix tests test`。Playwright 使用本机 Chrome、真实 Worker 和工作簿样本，覆盖表单、暂停、停止、接管、公式拒写、导出内容、重载后查看历史和独立小窗。桌面 IPC 使用测试替身。窗口点击确认与 Chrome 回放的这组结果仅覆盖工作区交互及调用顺序。
- Windows 原生编译、窗口画面、系统录屏、输入焦点和独立用户会话仍需真机验证，参见 [Windows TODO](../../../WINDOWS-TODO.md)。
