# 独立桌面验证记录

2026-12-28 · Apple M4 / 24 GiB / macOS 27.3 (26C62) · OpenSpec 1.6.0

**结论**　此 Mac 可以运行独立虚拟机。已验证一个临时 Linux 来宾的设备事件和文件共享。macOS 目前只通过配置校验，尚未进入桌面，不能据此承诺现有应用登录态可迁移或用户与 Agent 同时输入完全无干扰。

## 实测

| 检查项 | 结果 | 证据和范围 |
| --- | --- | --- |
| 宿主与权限 | 通过 | arm64，kern.hv_support=1，临时探针单独签名，Echo 权限未变 |
| 无盘 EFI 虚拟机 | 通过 | 实际观察到运行、暂停、恢复、停止，无操作系统 |
| macOS 配置 | 通过 | Apple 返回 27.3.1 (26C91)，最低 2 核 / 4 GiB。4 核、8 GiB、64 GiB 稀疏盘、1440×900、独立身份、USB 键鼠与只读共享通过 validate() |
| Linux 只读共享 | 通过 | 读到 echo-test，写入返回 operation not permitted，宿主检查目录只有 example.txt |
| Linux 键鼠 | 通过 | 两次分段测试各 5 轮。每轮核对横向位移、左键按下与释放、A 键按下与释放及事件同步 |
| 错误路径 | 通过 | 缺失 IPSW 返回 2，伪 IPSW 返回 1 且保留固件结果，错误内核包在解包前返回 1。检查临时目录无残留 |
| macOS 桌面、Chrome、Office、PiP | 待测 | 没有安装来宾 macOS，也没有使用宿主登录资料 |

首个本地内核未加载测试根文件系统。随后改用校验过的 Debian 内核。初次单轮回读时，启动前和停止后宿主前台应用相同，光标位置不同，原因未确定。改为分段采样后结果如下。

| 复测 | 空闲段 | 动作段 | 观察到光标变化的段数 | 前台应用切换或未知的段数 |
| --- | --- | --- | --- | --- |
| 1 | 5/5 | 5/5 | 0 | 0 |
| 2 | 5/5 | 5/5 | 0 | 0 |

每段约 250 ms，以串口标记区分空闲与动作，宿主约每 20 ms 采样一次。采样可能遗漏短暂变化，前台应用相同也不能排除应用内部焦点变化。没有捕获宿主按键或保存光标坐标。来宾没有图形桌面，本轮不涉及 VZVirtualMachineView 或跨窗口输入转发。

## 复跑

在仓库根目录运行。需要 Apple Silicon、macOS 13 或更新版本、Xcode 命令行工具和支持稀疏文件的临时卷。默认命令只请求 Apple 镜像元数据及大小，无系统镜像下载。也可以传入已有的本地 IPSW 文件路径。

```sh
tools/vm/probe.sh
openspec validate verify-isolated-macos-desktop --strict
```

可选 Linux 实验还需 Go、xz。下载约 89 MiB 的 [Debian ARM64 内核包](https://deb.debian.org/debian/pool/main/l/linux-signed-arm64/)，仅在校验值与本次 Debian stable 软件包索引中的值相同后才解包。测试工具在退出时清理临时系统。下面的命令也会移除下载副本。

```sh
(
  set -eu
  tmp=$(mktemp -d)
  trap 'rm -f "$tmp/linux.deb"; rmdir "$tmp"' EXIT
  curl -fLsS https://deb.debian.org/debian/pool/main/l/linux-signed-arm64/linux-image-6.12.117+deb13-arm64_6.12.117-1_arm64.deb -o "$tmp/linux.deb"
  tools/vm/probe.sh --linux "$tmp/linux.deb"
)
```

## macOS 桌面验收条件

内置盘约 51.7 GiB 可用。Apple 镜像的 HEAD 响应显示约 23.96 GiB，下载后只剩约 28 GiB。未找到已下载的 IPSW 或独立数据卷。为避免挤占宿主运行空间，暂缓安装。建议使用空闲约 100 GiB 的卷，可同时容纳镜像、增长到 64 GiB 的系统盘和临时文件。这是本实验的容量预算，实际占用随系统和应用变化。

1. 在选定卷新建持久虚拟机，保存独立机器身份和辅助存储，完成 macOS 安装，使用测试账户。先验证离线重启，再配置需要的网络。
2. 将测试工具放在来宾中运行。宿主和来宾分别在独立测试文档中输入不同标记，来宾执行点击、拖动和滚动。检查两份文档内容、宿主光标和焦点，切换 PiP 显示状态后复测。禁止失败时降级到宿主输入。
3. 检查共享样例可读不可写。使用来宾 Chrome 和 Excel 或 WPS 执行查询、填表、另存副本，重启后核对文件、会话和需要重新认证的应用。避免复制用户凭据。
4. 用 Echo 共享来宾窗口，确认录制只包含所选窗口，暂停能停止后续输入，接管后 Agent 不再操作。区分虚拟机暂停与 Agent 暂停。
