import WebKit
import Carbon

final class Canvas: NSObject, WKNavigationDelegate, NSWindowDelegate {
    let window = NSWindow(contentRect:NSRect(x:0,y:0,width:1120,height:720),
        styleMask:[.titled,.closable,.miniaturizable,.resizable,.fullSizeContentView],
        backing:.buffered,defer:true)
    let web = WKWebView(frame:NSRect(x:0,y:0,width:1120,height:720))
    let pin = NSButton(checkboxWithTitle:"항상 위",target:nil,action:nil)
    var loaded = false

    override init() {
        super.init()
        window.delegate = self
        window.isReleasedWhenClosed = false
        window.title = "작업 화면"
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        window.appearance = NSAppearance(named:.darkAqua)
        window.contentView = web
        if !testing {
            window.center()
            window.setFrameAutosaveName("AgentCanvas")
        }
        pin.target = self
        pin.action = #selector(togglePin)
        pin.sizeToFit()
        let item = NSTitlebarAccessoryViewController()
        item.layoutAttribute = .right
        item.view = pin
        window.addTitlebarAccessoryViewController(item)
        web.navigationDelegate = self
        load()
        watchMemory()
        NotificationCenter.default.addObserver(forName:NSApplication.didChangeScreenParametersNotification,object:nil,queue:.main) { _ in
            if self.window.isVisible { self.comeHome() }
        }
    }
    // 작업용 가상 화면은 눈에 안 보인다. 창이 거기나 화면 밖에 있으면 마우스가 있는 진짜 화면으로 데려온다
    func comeHome() {
        let real = NSScreen.screens.filter { $0.localizedName != "Agent Desk" }
        guard let screen = real.first(where:{ $0.frame.contains(NSEvent.mouseLocation) }) ?? real.first,
              let frame = homeFrame(window.frame,real.map(\.visibleFrame),screen.visibleFrame) else { return }
        window.setFrame(frame,display:true)
    }
    // 웹 프로세스가 커지면 아무도 손대지 않는 틈에 화면을 새로 읽는다
    var touched = Date.distantPast
    func watchMemory() {
        NSEvent.addLocalMonitorForEvents(matching:[.leftMouseDown,.scrollWheel,.keyDown,.mouseMoved]) { self.touched = Date(); return $0 }
        Timer.scheduledTimer(withTimeInterval:60,repeats:true) { _ in
            guard self.web.responds(to:NSSelectorFromString("_webProcessIdentifier")),
                  let pid = self.web.value(forKey:"_webProcessIdentifier") as? Int32,
                  footprint(pid) > 900_000_000, Date().timeIntervalSince(self.touched) > 60 else { return }
            self.web.reload()
        }
    }
    func load() { web.load(URLRequest(url:URL(string:base+"/?app=1")!)) }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        DispatchQueue.main.asyncAfter(deadline:.now()+2) { if !self.loaded { self.load() } }
    }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { loaded = true }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { loaded = false; load() }
    func windowShouldClose(_ sender: NSWindow) -> Bool { hide(); return false }
    func hide() { window.orderOut(nil); remember(false) }
    // 앱이 다시 켜져도 보던 창은 남는다. 앞으로 나오지는 않는다
    func remember(_ open: Bool) { if !testing { UserDefaults.standard.set(open,forKey:"open") } }
    func restore() { if !testing && UserDefaults.standard.bool(forKey:"open") { comeHome(); window.orderBack(nil) } }
    @objc func togglePin() { window.level = pin.state == .on ? .floating : .normal }
    func show() {
        remember(true)
        if window.isMiniaturized { window.deminiaturize(nil) }
        comeHome()
        NSApp.activate(ignoringOtherApps:true)
        window.makeKeyAndOrderFront(nil)
    }
}

// 창이 진짜 화면에 절반 넘게 보이면 nil, 아니면 home 가운데에 맞춘 자리
func homeFrame(_ frame: NSRect, _ real: [NSRect], _ home: NSRect) -> NSRect? {
    let seen = real.reduce(CGFloat(0)) { let r = $1.intersection(frame); return $0 + r.width*r.height }
    if seen*2 > frame.width*frame.height { return nil }
    let size = NSSize(width:min(frame.width,home.width),height:min(frame.height,home.height))
    return NSRect(x:home.midX-size.width/2,y:home.midY-size.height/2,width:size.width,height:size.height)
}

func footprint(_ pid: pid_t) -> UInt64 {
    var info = rusage_info_v4()
    let result = withUnsafeMutablePointer(to:&info) {
        $0.withMemoryRebound(to:rusage_info_t?.self,capacity:1) { proc_pid_rusage(pid,RUSAGE_INFO_V4,$0) }
    }
    return result == 0 ? info.ri_phys_footprint : 0
}

func registerShortcut() -> EventHotKeyRef? {
    var event = EventTypeSpec(eventClass:OSType(kEventClassKeyboard),eventKind:UInt32(kEventHotKeyPressed))
    InstallEventHandler(GetApplicationEventTarget(),{ _,_,_ in
        DispatchQueue.main.async { (NSApp.delegate as? App)?.toggle() }
        return noErr
    },1,&event,nil,nil)
    var key: EventHotKeyRef?
    RegisterEventHotKey(UInt32(kVK_ANSI_W),UInt32(controlKey | optionKey),
        EventHotKeyID(signature:0x4445534b,id:1),GetApplicationEventTarget(),0,&key)
    return key
}
