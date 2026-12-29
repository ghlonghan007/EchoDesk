# 0.9.0 验证记录

测试设备为 Apple 芯片 Mac。测试数据使用临时工作簿、本机测试网页和独立应用数据目录。

## WPS 与 MCP

- 使用 WPS Office 7.2.2 打开 `tests/fixtures/echo-sales.xlsx` 的临时副本。窗口提供 22 个具名按钮，未发现独立 AXCell。两个可写文本控件没有名称，未列入操作清单。
- 运行打包后的 Echo，通过工作区「共享窗口」选择该副本。点「窗口操作」后看到 22 个控件，只勾选「放大」和「缩小」并确认授权。
- 使用独立 HOME 的 stdio MCP 客户端调用 `echo_controls`，返回两项，每项仅含 id、label、action。访问程序、使用其他 ID、尝试向按钮填写均被拒绝。
- 依次调用两次 `echo_click`，轮询 `echo_status` 均返回 completed。独立读取 WPS 缩放滑块的数值依次为 205、211、205。接管后列举和点击均被拒绝。停止共享，关闭临时工作簿，放弃临时视图更改。
- 单独测试原生接口时，操作前后鼠标位置和前台应用一致。本次未验证原生 Excel，机器未安装该应用。

## Chrome 与录屏

`tools/session/chrome-test.sh` 在临时 Chrome 配置中执行 5 轮原生填写和点击，读取测试页面结果，验证错误操作、窗口不匹配及撤销后的拒绝行为。使用同一窗口画面输出 `target/session-check/background-chrome.mp4`，共 31 帧。启动 Chrome 时发生前台切换，回放阶段采样未观察到前台应用、焦点或鼠标位置变化。

## 回归检查

- `cargo test --locked` 通过 19 项，`cargo clippy --locked --all-targets -- -D warnings` 通过。
- `tests/*.cjs` 六个脚本通过，其中 `tests/native_window.cjs` 覆盖默认只读、手动填写、逐项授权、未授权操作、接管和切换窗口。
- `python3 tests/mcp.py --disconnected` 和 `python3 tests/local_web.py` 通过。
- `./package-macos.sh` 完成打包和解压后签名检查，`./Echo PiP.command --check` 通过。使用本机临时签名。
