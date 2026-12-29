import Foundation

struct Ask: Codable, Identifiable, Equatable {
    let id, kind, title: String
    let press, who: String?
    let until: Double?
}
struct State: Decodable {
    struct Room: Decodable { let status: String }
    var rooms: [Room] = []
    var asks: [Ask] = []
}

@MainActor final class Events {
    var stream: Process?
    var stopped = false
    let unix: Bool
    init(unix: Bool = true) { self.unix = unix }

    func listen(_ receive: @escaping (String,Data?) -> Void) {
        guard !stopped else { return }
        let p = curl(["-N",(unix ? "http://localhost" : base)+"/events"],unix:unix)
        let pipe = Pipe()
        p.standardOutput = pipe
        stream = p
        do { try p.run() } catch { reconnect(receive); return }
        DispatchQueue.global(qos:.utility).async {
            let handle = pipe.fileHandleForReading
            var buffer = Data()
            var event = ""
            while true {
                let chunk = handle.availableData
                if chunk.isEmpty { break }
                buffer.append(chunk)
                while let end = buffer.firstIndex(of:10) {
                    let line = buffer[..<end]
                    if line.starts(with:"event:".utf8) {
                        event = String(decoding:line.dropFirst(6),as:UTF8.self).trimmingCharacters(in:.whitespacesAndNewlines)
                    } else if line.starts(with:"data:".utf8) {
                        let payload = Data(line.dropFirst(5))
                        let kind = event
                        DispatchQueue.main.async { receive(kind,payload) }
                        event = ""
                    }
                    buffer.removeSubrange(...end)
                }
            }
            DispatchQueue.main.async { self.reconnect(receive) }
        }
    }

    func reconnect(_ receive: @escaping (String,Data?) -> Void) {
        receive("",nil)
        DispatchQueue.main.asyncAfter(deadline:.now()+2) { self.listen(receive) }
    }

    func stop() {
        stopped = true
        if let p = stream, p.isRunning { p.terminate() }
    }
}

struct Activity {
    struct Update: Decodable {
        struct Agent: Decodable {
            let id, status: String
            let back: Int?
        }
        let agents: [Agent]
    }
    var busy = Set<String>()
    mutating func apply(_ event:String, _ data:Data?) -> Int {
        guard let data else { busy.removeAll(); return 0 }
        if event == "all" { busy.removeAll() }
        if event == "gone", let gone = try? JSONDecoder().decode([String].self,from:data) {
            busy.subtract(gone)
        } else if let update = try? JSONDecoder().decode(Update.self,from:data) {
            for agent in update.agents {
                if ["work","think"].contains(agent.status) || (agent.back ?? 0)>0 { busy.insert(agent.id) }
                else { busy.remove(agent.id) }
            }
        }
        return busy.count
    }
}
