## ADDED Requirements

### Requirement: Reproducible host probe

探针 MUST 分开报告虚拟化支持、真实固件运行和 macOS 配置校验，且不修改现有 Echo 应用或用户资料。

#### Scenario: Firmware runs

- **WHEN** 宿主支持虚拟化且允许启动测试虚拟机
- **THEN** 探针检查运行、暂停及停止状态，不能将此记录为 macOS 桌面启动

#### Scenario: Restore metadata unavailable

- **WHEN** 无法获取可用恢复镜像元数据
- **THEN** macOS 配置校验返回失败原因，保留已完成的固件结果且不下载系统镜像

### Requirement: Isolated macOS configuration

探针 SHALL 使用新机器身份、独立键鼠、显示设备、临时磁盘及只读测试目录验证 macOS 配置。

#### Scenario: Valid configuration

- **WHEN** Apple 返回此宿主支持的 macOS 配置
- **THEN** 调用框架校验并报告资源、系统版本及宿主可用空间，运行结束清理临时文件

### Requirement: Guest desktop acceptance

验证报告 MUST 只在真实来宾中完成相应操作后才将隔离、共享和应用兼容性标为通过。

#### Scenario: Concurrent interaction

- **WHEN** 来宾连续点击和输入时用户在宿主编辑另一份测试文本
- **THEN** 来宾收到预期操作，宿主无额外字符、焦点切换或光标跳转，且只读共享拒绝写入

#### Scenario: Persistent environment

- **WHEN** 来宾中完成浏览器与表格操作并重启来宾
- **THEN** 记录文件持久化、应用可用性、重新认证需求及 PiP 观测结果

### Requirement: Optional guest input smoke test

独立来宾测试 MUST 校验内核包、限制共享范围、核对来宾事件回读，并将宿主观察与来宾通过条件分开报告。

#### Scenario: Invalid kernel package

- **WHEN** 输入包校验值不同
- **THEN** 在解包或启动前返回错误，清理临时目录

#### Scenario: Guest loopback

- **WHEN** 无盘 Linux 来宾执行五轮移动、点击与按键
- **THEN** 核对事件、样例内容和写入拒绝，单列宿主光标与前台应用变化次数，不采集宿主键入内容
