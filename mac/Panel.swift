import SwiftUI

final class Model: ObservableObject {
    @Published var asks = [Ask]()
    @Published var work = 0
    @Published var rooms = 0
    @Published var reason = ""
    @Published var now = Date()
    var open: (Ask) -> Void = {_ in}
    var show: () -> Void = {}
}

struct Panel: View {
    @ObservedObject var model: Model
    let accent = Color(red:1,green:115/255,blue:80/255)
    let muted = Color(red:143/255,green:147/255,blue:156/255)
    let dark = Color(red:19/255,green:20/255,blue:23/255)
    let line = Color(red:37/255,green:39/255,blue:44/255)
    static let family = NSFontManager.shared.availableFontFamilies.first { $0.contains("Pretendard") }
    func font(_ size: CGFloat) -> Font {
        if let name = Self.family { return .custom(name,size:size) }
        return .system(size:size)
    }
    func detail(_ ask: Ask) -> String {
        var text = ask.kind == "mac" ? "macOS" : (ask.who ?? "")
        if let end = ask.until, end > 0 {
            let left = max(0, Int(ceil(end/1000-max(model.now.timeIntervalSince1970,Date().timeIntervalSince1970))))
            text += left >= 60 ? " · \(Int(ceil(Double(left)/60)))분 남음" : " · \(left)초 남음"
        }
        return text
    }

    var cards: some View {
        VStack(spacing:10) {
            ForEach(model.asks) { ask in
                VStack(alignment:.leading,spacing:8) {
                    Text(ask.title).font(font(17)).bold()
                    Text(ask.press ?? "").fixedSize(horizontal:false,vertical:true)
                    Text(detail(ask)).foregroundColor(muted).font(font(12))
                    Button { model.open(ask) } label: {
                        Text("열기").bold().frame(maxWidth:.infinity,minHeight:34)
                            .foregroundColor(dark).background(accent).cornerRadius(7)
                    }.buttonStyle(.plain)
                }.padding(12).overlay(RoundedRectangle(cornerRadius:9).stroke(line))
            }
        }
    }

    var body: some View {
        VStack(alignment:.leading,spacing:14) {
            Text(model.asks.isEmpty ? "지금 누를 것이 없어요" : "지금 누를 것").bold()
            if !model.asks.isEmpty {
                ViewThatFits(in:.vertical) {
                    cards.fixedSize(horizontal:false,vertical:true)
                    ScrollView { cards }.frame(height:350)
                }.frame(maxHeight:380)
            }
            if !model.reason.isEmpty { Text(model.reason).foregroundColor(accent).lineLimit(1) }
            Text("일하는 중 \(model.work) · 크롬 \(model.rooms)").foregroundColor(muted)
            Button(action:model.show) {
                Text("작업 화면 열기").frame(maxWidth:.infinity,minHeight:32)
                    .background(line).cornerRadius(7)
            }.buttonStyle(.plain)
        }.font(font(14)).foregroundColor(Color(red:236/255,green:238/255,blue:242/255))
         .padding(16).frame(width:340).background(dark).fixedSize()
    }
}
