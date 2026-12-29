import Cocoa

let args = CommandLine.arguments
let back = args.contains("--back")
let minimize = args.contains("--minimize")
let dry = args.contains("--dry")
// 크기는 그대로 두고 자리만 가상 화면으로 옮긴다. 창 크기를 보고 누르는 예전 도구가 그대로 일한다
let stack = args.contains("--stack")
func ig(_ title: String) -> Bool {
    title.range(of:#" - (?:Google )?Chrome - IG - [A-Za-z0-9._]+$"#,options:.regularExpression) != nil
}
func grid(_ n: Int, _ area: CGRect) -> [CGRect] {
    guard n > 0 else { return [] }
    var columns = min(n,max(1,Int(area.width/850)))
    while columns < n && area.height / ceil(Double(n)/Double(columns)) < 700 &&
          area.width / Double(columns+1) >= 600 { columns += 1 }
    let rows = ceil(Double(n)/Double(columns))
    let w = min(900,floor(area.width/Double(columns)))
    let h = min(1000,floor(area.height/rows))
    return (0..<n).map { i in
        CGRect(x:area.minX+Double(i%columns)*w,y:area.minY+Double(i/columns)*h,width:w,height:h)
    }
}
if args.contains("--self-test") {
    precondition(ig("인스타 - Chrome - IG - sample.account"))
    precondition(!ig("IG - foo - Chrome - gang") && !ig("사이트 - Chrome - IG - foo - gang"))
    let area = CGRect(x:1440,y:900,width:2560,height:1440)
    for n in 1...18 {
        let frames = grid(n,area)
        precondition(frames.count == n && frames.allSatisfy(area.contains))
        for (i,a) in frames.enumerated() {
            precondition(!frames.prefix(i).contains { $0.intersection(a).width > 0 && $0.intersection(a).height > 0 })
        }
    }
    print("PASS IG 제목과 1~18개 창 배치")
    exit(0)
}
func script(_ body: String) -> NSAppleEventDescriptor {
    var err: NSDictionary?
    let command = "tell application \"System Events\"\nif not (exists process \"Google Chrome\") then return {}\ntell process \"Google Chrome\"\n"+body+"\nend tell\nend tell"
    let result = NSAppleScript(source:command)!.executeAndReturnError(&err)
    if let err { fputs("System Events 오류 \(err[NSAppleScript.errorNumber] ?? "?")\n",stderr); exit(2) }
    return result
}
let main = CGMainDisplayID()
guard let id = NSScreen.screens.map({ ($0.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as! NSNumber).uint32Value })
    .first(where:{ CGDisplayVendorNumber($0)==0x3456 && CGDisplayModelNumber($0)==0x1229 && $0 != main })
else { fputs("Agent Desk 화면이 없어요\n",stderr); exit(1) }
let desk = CGDisplayBounds(id)
let target = back ? CGDisplayBounds(main).insetBy(dx:0,dy:35) : desk
let windows = script("return {name of every window, position of every window, size of every window}")
let names = windows.atIndex(1)
let indices = (0..<(names?.numberOfItems ?? 0)).map { $0+1 }.filter { i in
    guard ig(names?.atIndex(i)?.stringValue ?? "") else { return false }
    guard back || minimize || stack else { return true }
    guard let p = windows.atIndex(2)?.atIndex(i), let s = windows.atIndex(3)?.atIndex(i) else { return false }
    let x = Double(p.atIndex(1)!.int32Value)+Double(s.atIndex(1)!.int32Value)/2
    let y = Double(p.atIndex(2)!.int32Value)+Double(s.atIndex(2)!.int32Value)/2
    // --stack 은 아직 가상 화면에 없는 창만 옮긴다
    return desk.contains(CGPoint(x:x,y:y)) != (stack && !back && !minimize)
}
for (i,rect) in zip(indices,grid(indices.count,target)).reversed() {
    let title = names!.atIndex(i)!.stringValue!
    // 창 번호는 하나를 옮길 때마다 바뀌므로 이름 끝의 ' - IG - 아이디'로 그때그때 다시 찾는다
    let tail = " - IG - "+title.components(separatedBy:" - IG - ").last!
    let pos = "{\(Int(rect.minX)),\(Int(rect.minY))}"
    let size = "{\(Int(rect.width)),\(Int(rect.height))}"
    if stack && !back && !minimize {
        let s = windows.atIndex(3)!.atIndex(i)!
        let w = Double(s.atIndex(1)!.int32Value), h = Double(s.atIndex(2)!.int32Value)
        let spot = "{\(Int(desk.minX+max(0,min(40,desk.width-w)))),\(Int(desk.minY+max(30,min(60,desk.height-h))))}"
        print(title.components(separatedBy:" - IG - ").last!,spot,"\(Int(w))x\(Int(h))")
        if !dry { _ = script("repeat with w in (every window whose name ends with \"\(tail)\")\nset position of w to \(spot)\nend repeat") }
        continue
    }
    let action = minimize ? "set value of attribute \"AXMinimized\" of w to true" :
        "set position of w to \(pos)\nset size of w to \(size)\nset position of w to \(pos)"
    print(title.components(separatedBy:" - IG - ").last!,minimize ? "최소화" : pos+" "+size)
    if !dry {
        _ = script("repeat with w in (every window whose name ends with \"\(tail)\")\n\(action)\nend repeat")
    }
}
