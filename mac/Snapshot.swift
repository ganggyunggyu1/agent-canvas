import SwiftUI
import WebKit

extension App {
    func save(_ image:NSBitmapImageRep,_ name:String) {
        try? image.representation(using:.png,properties:[:])?.write(
            to:URL(fileURLWithPath:home+"/"+name+".png"),options:.atomic)
    }
    func dumpState() {
        var info:[String:Any] = ["badge":badge.title,"connected":connected]
        if canvas.loaded { info["title"] = canvas.web.title; info["url"] = canvas.web.url?.absoluteString }
        for service in services { info[service.name] = service.child?.processIdentifier ?? 0 }
        try? JSONSerialization.data(withJSONObject:info).write(
            to:URL(fileURLWithPath:home+"/dump.json"),options:.atomic)
        guard connected, !model.asks.isEmpty, !snapshotting else { return }
        guard canvas.loaded else { return }
        snapshotting = true
        let view = NSHostingView(rootView:Panel(model:model))
        view.setFrameSize(view.fittingSize)
        view.layoutSubtreeIfNeeded()
        if let bitmap = view.bitmapImageRepForCachingDisplay(in:view.bounds) {
            view.cacheDisplay(in:view.bounds,to:bitmap)
            save(bitmap,"panel")
        }
    }
}
