import AppKit
import Security

struct Session: Codable {
  let user: uid_t
  let id: SecuritySessionId
  let graphical: Bool
  let onConsole: Bool
  let console: uid_t

  static func current() throws -> Session {
    var id: SecuritySessionId = 0
    var flags: SessionAttributeBits = []
    var info = stat()
    guard SessionGetInfo(callerSecuritySession, &id, &flags) == errSecSuccess,
      let state = CGSessionCopyCurrentDictionary() as? [String: Any],
      let active = state[kCGSessionOnConsoleKey as String] as? Bool,
      state[kCGSessionLoginDoneKey as String] as? Bool == true,
      state[kCGSessionUserIDKey as String] as? uid_t == getuid(),
      stat("/dev/console", &info) == 0
    else { throw Failure("图形会话信息不可用") }
    return Session(
      user: getuid(), id: id, graphical: flags.contains(.sessionHasGraphicAccess),
      onConsole: active, console: info.st_uid)
  }

  func accepts(_ other: Session, peer: uid_t) -> Bool {
    graphical && onConsole && console == user && other.graphical && !other.onConsole
      && other.console == user && other.id != id && peer == other.user && peer != user
  }
}

struct Failure: Error, CustomStringConvertible {
  let description: String
  init(_ message: String) { description = message }
}

struct Receipt: Codable {
  let session: Session
  let round: Int
  let text: String
  let clicks: Int
  let frame: Data
  let timestamp: TimeInterval
}

// Deliberately exercise only this view. NSWindow.sendEvent never posts input to the system.
final class TestView: NSView {
  var typed = ""
  var clicks = 0
  let hit = NSRect(x: 268, y: 38, width: 110, height: 44)
  override var acceptsFirstResponder: Bool { true }
  override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
  override func keyDown(with event: NSEvent) {
    if event.characters == "a" { typed.append("a") }
  }
  override func mouseDown(with event: NSEvent) {
    if hit.contains(convert(event.locationInWindow, from: nil)) { clicks += 1 }
  }
  override func draw(_ dirtyRect: NSRect) {
    NSColor.white.setFill()
    bounds.fill()
    func label(_ s: String, _ x: CGFloat, _ y: CGFloat, _ size: CGFloat, _ color: NSColor) {
      (s as NSString).draw(
        at: NSPoint(x: x, y: y),
        withAttributes: [
          .font: NSFont.systemFont(ofSize: size, weight: .medium), .foregroundColor: color,
        ])
    }
    label("Echo   /   会话测试", 22, 113, 16, .black)
    NSColor(white: 0.94, alpha: 1).setFill()
    NSBezierPath(roundedRect: NSRect(x: 22, y: 38, width: 230, height: 44), xRadius: 9, yRadius: 9)
      .fill()
    label(typed, 35, 49, 17, .black)
    NSColor(red: 0.02, green: 0.47, blue: 0.38, alpha: 1).setFill()
    NSBezierPath(roundedRect: hit, xRadius: 9, yRadius: 9).fill()
    label("点击   \(clicks) / 5", 282, 50, 14, .white)
    label("仅测试本窗口   ·   不采集桌面", 22, 10, 12, .darkGray)
  }

  func exercise(round: Int, session: Session) throws -> Receipt {
    guard let panel = window, panel.makeFirstResponder(self) else { throw Failure("无法设置测试控件") }
    let point = convert(NSPoint(x: hit.midX, y: hit.midY), to: nil)
    let now = ProcessInfo.processInfo.systemUptime
    guard
      let key = NSEvent.keyEvent(
        with: .keyDown, location: .zero, modifierFlags: [], timestamp: now,
        windowNumber: panel.windowNumber, context: nil, characters: "a",
        charactersIgnoringModifiers: "a",
        isARepeat: false, keyCode: 0),
      let click = NSEvent.mouseEvent(
        with: .leftMouseDown, location: point, modifierFlags: [], timestamp: now,
        windowNumber: panel.windowNumber, context: nil, eventNumber: round, clickCount: 1,
        pressure: 1)
    else { throw Failure("事件构造失败") }
    guard
      let keyUp = NSEvent.keyEvent(
        with: .keyUp, location: .zero, modifierFlags: [], timestamp: now,
        windowNumber: panel.windowNumber, context: nil, characters: "a",
        charactersIgnoringModifiers: "a",
        isARepeat: false, keyCode: 0),
      let mouseUp = NSEvent.mouseEvent(
        with: .leftMouseUp, location: point, modifierFlags: [], timestamp: now,
        windowNumber: panel.windowNumber, context: nil, eventNumber: round, clickCount: 1,
        pressure: 0)
    else { throw Failure("事件构造失败") }
    for event in [key, keyUp, click, mouseUp] { panel.sendEvent(event) }
    guard typed == String(repeating: "a", count: round), clicks == round else {
      throw Failure("窗口没有收到预期事件，按键 \(typed.count) 次，点击 \(clicks) 次")
    }
    needsDisplay = true
    guard let bitmap = bitmapImageRepForCachingDisplay(in: bounds) else { throw Failure("无法创建位图") }
    cacheDisplay(in: bounds, to: bitmap)
    guard let data = bitmap.representation(using: .png, properties: [:]) else {
      throw Failure("画面生成失败")
    }
    return Receipt(
      session: session, round: round, text: typed, clicks: clicks, frame: data,
      timestamp: ProcessInfo.processInfo.systemUptime)
  }
}

func panel(for view: NSView) -> NSPanel {
  let window = NSPanel(
    contentRect: view.frame, styleMask: [.nonactivatingPanel, .borderless],
    backing: .buffered, defer: false)
  window.contentView = view
  window.isReleasedWhenClosed = false
  window.level = .floating
  window.ignoresMouseEvents = false
  window.hidesOnDeactivate = false
  window.center()
  return window
}

let size = NSRect(x: 0, y: 0, width: 400, height: 156)
