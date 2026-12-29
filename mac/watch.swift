// 맨 앞 앱이나 맨 위 창이 바뀔 때마다 한 줄: 시각(ms), 앱, 창 번호. 쓰는 법: watch <초>
import AppKit
setbuf(stdout, nil)
let begin = Date(), end = begin.addingTimeInterval(Double(CommandLine.arguments.dropFirst().first ?? "60")!)
var last = ""
while Date() < end {
  RunLoop.main.run(until: Date())
  let l = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
  let w = l.first { ($0["kCGWindowLayer"] as? Int) == 0 }
  let k = "\(NSWorkspace.shared.frontmostApplication?.localizedName ?? "") · \(w?["kCGWindowOwnerName"] ?? "")#\(w?["kCGWindowNumber"] ?? "")"
  if k != last { print("\(Int(Date().timeIntervalSince(begin) * 1000))ms\t\(k)"); last = k }
  usleep(15_000)
}
