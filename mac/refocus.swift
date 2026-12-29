// 명령 하나를 돌리고, 그 사이 다른 앱이 앞으로 나오면 원래 쓰던 앱과 창을 되돌린다. 크롬은 새 창을 열 때 스스로 앞으로 나온다.
// 쓰는 법: refocus [--idle <초> --wait <초>] <명령> [인자…]   사람 손이 쉴 때까지 기다렸다가 연다(기다림이 끝나면 그냥 연다)
import AppKit
var args = Array(CommandLine.arguments.dropFirst()); var idle = 0.0, limit = 0.0
while let a = args.first, a == "--idle" || a == "--wait" { let v = Double(args[1]) ?? 0; if a == "--idle" { idle = v } else { limit = v }; args.removeFirst(2) }
guard let tool = args.first else { exit(64) }
func hand() -> Double { CGEventSource.secondsSinceLastEventType(.hidSystemState, eventType: CGEventType(rawValue: ~0)!) }
let begun = Date(); while hand() < idle && Date().timeIntervalSince(begun) < limit { usleep(500_000) }
func top() -> (pid: Int32, id: Int, name: String)? {
  let l = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
  guard let w = l.first(where: { ($0["kCGWindowLayer"] as? Int) == 0 }) else { return nil }
  return (w["kCGWindowOwnerPID"] as? Int32 ?? 0, w["kCGWindowNumber"] as? Int ?? 0, w["kCGWindowOwnerName"] as? String ?? "")
}
func osa(_ s: String) -> String { let p = Process(), o = Pipe(); p.executableURL = URL(fileURLWithPath: "/usr/bin/osascript"); p.arguments = ["-e", s]; p.standardOutput = o; p.standardError = FileHandle.nullDevice; try? p.run(); let d = o.fileHandleForReading.readDataToEndOfFile(); p.waitUntilExit(); return String(decoding: d, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines) }
// 크롬 제어 허락을 이미 받은 때에만 AppleScript 를 쓴다. 물어보는 창을 새로 띄우지 않는다
func allowed() -> Bool {
  let target = NSAppleEventDescriptor(bundleIdentifier: "com.google.Chrome")
  return AEDeterminePermissionToAutomateTarget(target.aeDesc, typeWildCard, typeWildCard, false) == noErr
}
let app = NSWorkspace.shared.frontmostApplication, was = top()
let chrome = app?.bundleIdentifier == "com.google.Chrome" && allowed() ? osa("tell application \"Google Chrome\" to id of front window") : ""
let p = Process(); p.executableURL = URL(fileURLWithPath: tool); p.arguments = Array(args.dropFirst()); try p.run(); p.waitUntilExit()
let until = Date().addingTimeInterval(2.5); var fixed = 0
while Date() < until {
  usleep(20_000); RunLoop.main.run(until: Date())
  guard let now = top(), now.id != was?.id else { continue }
  if !chrome.isEmpty { _ = osa("tell application \"Google Chrome\" to set index of window id \(chrome) to 1") }
  app?.activate(options: []); fixed += 1; usleep(120_000)
}
print("되돌림 \(fixed)"); exit(p.terminationStatus)
