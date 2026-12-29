import AppKit
import Darwin

// A local one-way socket. No remote access, user-entered data or command channel.
func endpoint(_ path: String, listen server: Bool) throws -> Int32 {
  var address = sockaddr_un()
  address.sun_family = sa_family_t(AF_UNIX)
  address.sun_len = UInt8(MemoryLayout<sockaddr_un>.size)
  let bytes = Array(path.utf8) + [0]
  guard bytes.count <= MemoryLayout.size(ofValue: address.sun_path) else {
    throw Failure("套接字路径太长")
  }
  withUnsafeMutableBytes(of: &address.sun_path) { $0.copyBytes(from: bytes) }
  let fd = socket(AF_UNIX, SOCK_STREAM, 0)
  guard fd >= 0 else { throw Failure("无法创建本地连接") }
  let result = withUnsafePointer(to: &address) { ptr in
    ptr.withMemoryRebound(to: sockaddr.self, capacity: 1) { a in
      let n = socklen_t(MemoryLayout<sockaddr_un>.size)
      return server ? bind(fd, a, n) : connect(fd, a, n)
    }
  }
  guard result == 0, !server || (chmod(path, 0o666) == 0 && listen(fd, 4) == 0) else {
    close(fd)
    throw Failure("无法建立会话连接，请确认观察端已启动")
  }
  return fd
}

func peerUser(_ fd: Int32) throws -> uid_t {
  var uid: uid_t = 0
  var gid: gid_t = 0
  guard getpeereid(fd, &uid, &gid) == 0 else { throw Failure("无法确认对端身份") }
  return uid
}

func receive(_ fd: Int32) throws -> Receipt {
  var packet = Data()
  var block = [UInt8](repeating: 0, count: 8192)
  let deadline = ProcessInfo.processInfo.systemUptime + 2
  while packet.count < 256 * 1024 {
    var item = pollfd(fd: fd, events: Int16(POLLIN), revents: 0)
    guard ProcessInfo.processInfo.systemUptime < deadline, poll(&item, 1, 500) > 0 else {
      throw Failure("回传超时")
    }
    let n = read(fd, &block, block.count)
    if n == 0 { return try JSONDecoder().decode(Receipt.self, from: packet) }
    guard n > 0 else { throw Failure("读取失败") }
    packet.append(contentsOf: block.prefix(n))
  }
  throw Failure("画面超出限制")
}

func wait(_ seconds: Double) {
  let deadline = Date(timeIntervalSinceNow: seconds)
  while Date() < deadline {
    if let event = NSApp.nextEvent(matching: .any, until: deadline, inMode: .default, dequeue: true)
    {
      NSApp.sendEvent(event)
    }
  }
}

func send(_ receipt: Receipt, to path: String, host: uid_t) throws {
  let fd = try endpoint(path, listen: false)
  let file = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
  defer { try? file.close() }
  guard try peerUser(fd) == host else { throw Failure("观察端身份不符") }
  try file.write(contentsOf: JSONEncoder().encode(receipt))
}

func worker(path: String, host: uid_t, test: Bool) throws {
  guard (getuid() == host) == test else { throw Failure("请在第二个账户中打开测试程序") }
  let view = TestView(frame: size)
  let window = panel(for: view)
  defer { window.orderOut(nil) }
  window.alphaValue = 0
  window.orderBack(nil)
  if !test {
    let note = NSTextField(
      wrappingLabelWithString: "Echo 已就绪。请保留当前登录，使用快速用户切换回主账户。\n实验只运行 5 轮，10 分钟内未切回将自动结束。")
    note.frame = NSRect(x: 20, y: 20, width: 360, height: 60)
    let box = NSView(frame: NSRect(x: 0, y: 0, width: 400, height: 92))
    box.addSubview(note)
    let prompt = panel(for: box)
    prompt.orderFrontRegardless()
    defer { prompt.orderOut(nil) }
    let deadline = Date(timeIntervalSinceNow: 600)
    while true {
      if let s = try? Session.current(), s.graphical && !s.onConsole && s.console == host { break }
      guard Date() < deadline else { throw Failure("等待切换用户超时") }
      wait(0.5)
    }
    wait(2)
  }
  for n in 1...5 {
    let before = try Session.current()
    guard before.graphical, before.console == host, before.onConsole == test else {
      throw Failure("已切换会话")
    }
    let receipt = try view.exercise(round: n, session: before)
    let after = try Session.current()
    guard after.console == host, after.onConsole == test, after.id == before.id else {
      throw Failure("执行中会话已切换")
    }
    try send(receipt, to: path, host: host)
    wait(test ? 0.3 : 1)
  }
}

func observe(path: String, expected: uid_t, test: Bool) throws {
  let initial = try Session.current()
  guard initial.onConsole, initial.graphical, initial.user == initial.console,
    (initial.user == expected) == test
  else { throw Failure("观察端需要主账户在前台，双用户实验需要不同身份") }
  let fd = try endpoint(path, listen: true)
  defer {
    close(fd)
    unlink(path)
  }
  let child = Process()
  if test {
    child.executableURL = Bundle.main.executableURL
    child.arguments = ["--local-worker", path]
    try child.run()
  } else {
    print("等待第二个账户运行测试程序，请在 10 分钟内切回当前账户。")
  }
  defer { if test && child.isRunning { child.terminate() } }
  let preview = NSImageView(frame: size)
  let window = panel(for: preview)
  window.ignoresMouseEvents = true
  defer { window.orderOut(nil) }
  let deadline = Date(timeIntervalSinceNow: test ? 15 : 620)
  var count = 0
  var frames = Set<Data>()
  var workerSession: SecuritySessionId?
  var cursor = NSEvent.mouseLocation
  var front = NSWorkspace.shared.frontmostApplication?.processIdentifier
  var moved = false
  var changed = false
  var wasAway = false
  var returnedAt: TimeInterval?
  while count < 5 {
    wait(0.04)
    guard Date() < deadline else { throw Failure("未收到足够的有效回执") }
    guard let here = try? Session.current(), here.graphical, here.onConsole,
      here.console == initial.user, here.id == initial.id
    else {
      if count > 0 { throw Failure("主账户已离开前台") }
      wasAway = true
      returnedAt = nil
      cursor = NSEvent.mouseLocation
      front = NSWorkspace.shared.frontmostApplication?.processIdentifier
      continue
    }
    let position = NSEvent.mouseLocation
    let app = NSWorkspace.shared.frontmostApplication?.processIdentifier
    let now = ProcessInfo.processInfo.systemUptime
    if wasAway && returnedAt == nil { returnedAt = now }
    if test || count > 0 || (wasAway && now - (returnedAt ?? now) > 1) {
      moved = moved || cursor != position
      changed = changed || front == nil || app != front
    }
    cursor = position
    front = app
    var item = pollfd(fd: fd, events: Int16(POLLIN), revents: 0)
    if poll(&item, 1, 0) <= 0 { continue }
    let client = accept(fd, nil, nil)
    guard client >= 0 else { continue }
    defer { close(client) }
    guard let uid = try? peerUser(client), uid == expected else { continue }
    let r = try receive(client)
    let elapsed = ProcessInfo.processInfo.systemUptime - r.timestamp
    guard (0...3).contains(elapsed) else { throw Failure("回传超时或时间戳无效") }
    let dual = here.accepts(r.session, peer: uid)
    guard test ? (!dual && r.session.id == here.id && r.session.user == uid) : dual,
      workerSession == nil || workerSession == r.session.id
    else { throw Failure("身份或会话不匹配") }
    workerSession = r.session.id
    let n = count + 1
    guard r.round == n, r.clicks == n, r.text == String(repeating: "a", count: n),
      frames.insert(r.frame).inserted, let image = NSImage(data: r.frame), image.isValid
    else { throw Failure("输入回执或画面无效") }
    count = n
    print("第 \(count) 轮通过，按键 \(r.text.count) 次，点击 \(r.clicks) 次，收到新画面")
    if !test {
      preview.image = image
      window.orderFrontRegardless()
    }
  }
  if !test { wait(1) }
  print("观察期间光标位置变化 \(moved)，前台应用变化或未知 \(changed)")
  print(test ? "PASS 单账户双进程。已拒绝将本轮认作双用户实验。" : "PASS 双会话测试窗口回传。第三方应用及全局输入隔离尚未验证。")
}

func run() throws {
  let args = CommandLine.arguments
  if args.count == 2 && args[1] == "--check" {
    let s = try Session.current()
    print("当前 UID \(s.user)，图形权限 \(s.graphical)，当前会话位于控制台 \(s.onConsole)，控制台 UID \(s.console)")
    return
  }
  let _ = NSApplication.shared
  NSApp.setActivationPolicy(.accessory)
  signal(SIGPIPE, SIG_IGN)
  let activity = ProcessInfo.processInfo.beginActivity(
    options: [.userInitiatedAllowingIdleSystemSleep], reason: "Echo session verification")
  defer { ProcessInfo.processInfo.endActivity(activity) }
  if args.count == 3 && args[1] == "--local-worker" {
    try worker(path: args[2], host: getuid(), test: true)
    return
  }
  if args.count == 3 && args[1] == "--self-test" {
    try observe(path: args[2], expected: getuid(), test: true)
    return
  }
  if args.count == 4 && args[1] == "--observe", let uid = uid_t(args[3]) {
    try observe(path: args[2], expected: uid, test: false)
    return
  }
  guard let host = Bundle.main.object(forInfoDictionaryKey: "EchoHost") as? NSNumber,
    let agent = Bundle.main.object(forInfoDictionaryKey: "EchoAgent") as? NSNumber,
    getuid() == agent.uint32Value
  else { throw Failure("请通过实验启动脚本运行") }
  let path = Bundle.main.bundleURL.deletingLastPathComponent().appendingPathComponent(
    "session.sock"
  ).path
  try worker(path: path, host: host.uint32Value, test: false)
}

setbuf(stdout, nil)
do { try run() } catch {
  print("FAIL \(error)")
  exit(1)
}
