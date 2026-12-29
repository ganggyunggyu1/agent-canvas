import Cocoa

final class Alerts {
    let owners = Set(["UserNotificationCenter","SecurityAgent","CoreServicesUIAgent","universalAccessAuthWarn"])
    var ids = [Int:String]()
    var pending = Set<Int>()
    var apps = [Int:pid_t]()

    func scan(_ asks: [Ask]) {
        guard let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly,.excludeDesktopElements],0)
                as? [[String:Any]] else { return }
        apps.removeAll()
        for row in list {
            guard let owner = row["kCGWindowOwnerName"] as? String, owners.contains(owner),
                  let number = row["kCGWindowNumber"] as? Int, let pid = row["kCGWindowOwnerPID"] as? Int32
            else { continue }
            // 가상 화면에 뜬 창은 사용자가 볼 수도 누를 수도 없다. 주 화면에 있는 것만 알린다
            if let box = row["kCGWindowBounds"] as? NSDictionary, let frame = CGRect(dictionaryRepresentation:box),
               !CGDisplayBounds(CGMainDisplayID()).intersects(frame) { continue }
            apps[number] = pid
            let key = "mac-\(number)"
            if let ask = asks.first(where: { $0.kind == "mac" && $0.who == key }) {
                ids[number] = ask.id
            } else if pending.insert(number).inserted {
                post("/ask",["kind":"mac","title":"맥 확인 창이 기다려요","press":owner == "SecurityAgent" ? "화면에 뜬 암호 확인 창을 읽고 골라 주세요" : "화면 가운데 뜬 맥 확인 창을 읽고 허용할지 골라 주세요",
                             "who":key,"url":"mac-window://"+key,"minutes":60]) { id in
                    self.pending.remove(number)
                    if let id { self.ids[number] = id }
                }
            }
        }
        for ask in asks where ask.kind == "mac" && ask.who?.hasPrefix("mac-") == true {
            if let number = Int((ask.who ?? "").dropFirst(4)), apps[number] == nil {
                post("/ask/"+ask.id+"/done")
                ids.removeValue(forKey:number)
            }
        }
    }

    func open(_ ask: Ask) {
        if ask.kind == "mac", let key = ids.first(where: { $0.value == ask.id })?.key,
           let pid = apps[key] {
            NSRunningApplication(processIdentifier:pid)?.activate(options:[])
        } else if ask.kind != "mac" { post("/ask/"+ask.id+"/open") }
    }
}
