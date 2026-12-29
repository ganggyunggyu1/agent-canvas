import SwiftUI
import Carbon

@main @MainActor
final class App: NSObject, NSApplicationDelegate {
    static let delegate = App()
    static func main() {
        let app = NSApplication.shared
        app.setActivationPolicy(.accessory)
        app.delegate = delegate
        app.run()
    }
    let model = Model()
    let pop = NSPopover()
    let events = Events()
    let work = Events(unix:false)
    var activity = Activity()
    let alerts = Alerts()
    let services = Service.configured()
    var hasDesk: Bool { services.contains { $0.name == "deskd" } }
    lazy var canvas = Canvas()
    var item: NSStatusItem?
    lazy var badge: NSButton = item?.button ?? NSButton()
    var key: EventHotKeyRef?
    var connected = false
    var snapshotting = false
    var signalSource: DispatchSourceSignal?
    var tick = 0

    func applicationDidFinishLaunching(_ notification: Notification) {
        if let font = Bundle.main.url(forResource:"PretendardVariable",withExtension:"woff2") {
            CTFontManagerRegisterFontsForURL(font as CFURL,.process,nil)
        }
        if !headless {
            // 새 아이콘은 메뉴 막대 왼쪽 끝에 놓여 앞 앱의 메뉴 글자에 가려진다. 처음 한 번만 시계 쪽에 앉힌다. 사용자가 ⌘로 끌어 옮기면 그 자리가 남는다
            let spot = "NSStatusItem Preferred Position canvas"
            if UserDefaults.standard.object(forKey:spot) == nil { UserDefaults.standard.set(400,forKey:spot) }
            item = NSStatusBar.system.statusItem(withLength:NSStatusItem.variableLength)
            item?.autosaveName = "canvas"
            item?.button?.image = NSImage(systemSymbolName:"cursorarrow",accessibilityDescription:"작업 화면")
            item?.button?.imagePosition = .imageLeading
            item?.button?.target = self
            item?.button?.action = #selector(menu)
            if !testing { key = registerShortcut() }
        }
        model.open = { [unowned self] ask in pop.close(); alerts.open(ask) }
        model.show = { [unowned self] in pop.close(); canvas.show() }
        pop.behavior = .transient
        pop.contentViewController = NSHostingController(rootView:Panel(model:model))
        signal(SIGTERM,SIG_IGN)
        signalSource = DispatchSource.makeSignalSource(signal:SIGTERM,queue:.main)
        signalSource?.setEventHandler { NSApp.terminate(nil) }
        signalSource?.resume()
        refresh()
        if hasDesk {
            events.listen { [self] _, data in receive(data.flatMap { try? JSONDecoder().decode(State.self,from:$0) }) }
        }
        work.listen { [self] event,data in model.work = activity.apply(event,data) }
        Timer.scheduledTimer(withTimeInterval:1,repeats:true) { [self] _ in Task { @MainActor in refresh() } }
        if !testing && UserDefaults.standard.bool(forKey:"open") { canvas.restore() }
    }
    @objc func menu() {
        guard let button = item?.button else { return }
        if pop.isShown { pop.close(); return }
        pop.show(relativeTo:button.bounds,of:button,preferredEdge:.minY)
    }
    func toggle() {
        if canvas.window.isKeyWindow { canvas.hide() } else { canvas.show() }
    }
    func receive(_ state: State?) {
        connected = state != nil
        updateReason()
        if let state {
            let count = state.asks.count
            if count > model.asks.count, let button = item?.button {
                for i in 0..<4 {
                    DispatchQueue.main.asyncAfter(deadline:.now()+Double(i)*0.16) {
                        button.alphaValue = i%2 == 0 ? 0.22 : 1
                    }
                }
            }
            badge.title = count == 0 ? "" : " \(count)"
            model.asks = state.asks
            model.rooms = state.rooms.count
        }
        if testing { dumpState() }
    }
    func updateReason() {
        model.reason = services.map(\.reason).first { !$0.isEmpty } ?? (hasDesk && !connected ? "연결하는 중" : "")
    }
    func refresh() {
        tick += 1
        services.forEach { $0.tick() }
        model.now = Date()
        updateReason()
        if testing { dumpState() }
        else if tick%2 == 0 && connected { alerts.scan(model.asks) }
    }
    func applicationWillTerminate(_ notification: Notification) {
        events.stop()
        work.stop()
        for service in services {
            if let p = service.child, p.isRunning { p.terminate() }
        }
        if let key { UnregisterEventHotKey(key) }
    }
}
