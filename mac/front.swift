// 맨 앞 앱, 맨 위 창, 마우스 자리, 사람 손이 멈춘 시간을 한 줄로 찍는다. 뒤에서 일하는 도구가 사람 화면을 건드렸는지 전후로 견줄 때 쓴다.
import Cocoa
let l = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
if CommandLine.arguments.contains("--positions") {
    let rows = l.compactMap { row -> String? in
        guard row["kCGWindowLayer"] as? Int == 0, let id = row["kCGWindowNumber"] as? Int,
              let rect = row["kCGWindowBounds"] as? [String:Any] else { return nil }
        return "\(id) " + ["X","Y","Width","Height"].map { String(describing:rect[$0]!) }.joined(separator:",")
    }
    print(rows.sorted().joined(separator:"\n"))
    exit(0)
}
let w = l.first { ($0["kCGWindowLayer"] as? Int) == 0 } ?? [:]
let m = CGEvent(source: nil)!.location
let idle = CGEventSource.secondsSinceLastEventType(.hidSystemState, eventType: CGEventType(rawValue: ~0)!)
print("앞앱=\(NSWorkspace.shared.frontmostApplication?.localizedName ?? "?") 위창=\(w["kCGWindowOwnerName"] ?? "")#\(w["kCGWindowNumber"] ?? "") 마우스=\(Int(m.x)),\(Int(m.y)) 손쉼=\(Int(idle))초")
var n: UInt32 = 0; CGGetActiveDisplayList(0, nil, &n); var ids = [CGDirectDisplayID](repeating: 0, count: Int(n)); CGGetActiveDisplayList(n, &ids, &n)
print("화면", ids.map { d in let b = CGDisplayBounds(d); return "\(d):\(Int(b.minX)),\(Int(b.minY)) \(Int(b.width))x\(Int(b.height))" }.joined(separator: " | "))
