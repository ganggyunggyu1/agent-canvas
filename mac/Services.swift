import Foundation

let env = ProcessInfo.processInfo.environment
let testing = CommandLine.arguments.contains("--dump") || CommandLine.arguments.contains("--test-ui")
let headless = CommandLine.arguments.contains("--dump")
let home = env["DESK_HOME"] ?? NSHomeDirectory() + "/.desk"
let socket = home + "/desk.sock"
let port = Int(env["PORT"] ?? "") ?? 5660
let base = "http://127.0.0.1:\(port)"
let root = try! String(contentsOf: Bundle.main.url(forResource:"root",withExtension:"txt")!, encoding:.utf8)

func tool(_ path: String, _ args: [String]) -> Process {
    let p = Process()
    p.executableURL = URL(fileURLWithPath:path)
    p.arguments = args
    p.standardOutput = FileHandle.nullDevice
    p.standardError = FileHandle.nullDevice
    return p
}

func curl(_ args: [String], unix: Bool = true) -> Process {
    tool("/usr/bin/curl", ["-q","-fsS","--noproxy","*"] + (unix ? ["--unix-socket",socket] : []) + args)
}

func post(_ path: String, _ body: [String:Any] = [:], then: @escaping (String?) -> Void = {_ in}) {
    DispatchQueue.global().async {
        let data = try? JSONSerialization.data(withJSONObject:body)
        let p = curl(["-m","3","-H","Content-Type: application/json","-d",
                      String(decoding:data ?? Data(),as:UTF8.self),"http://localhost"+path])
        let pipe = Pipe()
        p.standardOutput = pipe
        var result: String?
        if (try? p.run()) != nil {
            let output = pipe.fileHandleForReading.readDataToEndOfFile()
            p.waitUntilExit()
            if p.terminationStatus == 0 {
                result = (try? JSONSerialization.jsonObject(with:output) as? [String:Any])?["id"] as? String ?? ""
            }
        }
        let id = result
        DispatchQueue.main.async { then(id) }
    }
}

final class Service {
    static func configured() -> [Service] {
        let server = Service("server")
        let desk = Service("deskd")
        let url = URL(fileURLWithPath:desk.file)
        guard (try? url.resourceValues(forKeys:[.isRegularFileKey]).isRegularFile) == true else {
            return [server]
        }
        return [server,desk]
    }

    var file: String {
        if name == "server" { return root+"/server.mjs" }
        return testing ? "./mock.mjs" : root+"/desk/deskd.mjs"
    }

    let name: String
    var child: Process?
    var failures = 0
    var retry = Date.distantPast
    var reason = ""
    var started = Date()
    init(_ name: String) { self.name = name }

    func tick() {
        if let p = child {
            if p.isRunning { return }
            child = nil
            if Date().timeIntervalSince(started) > 60 { failures = 0 }
            failed("종료 코드 \(p.terminationStatus)")
            return
        }
        guard Date() >= retry else { return }
        reason = ""
        let web = name == "server"
        let check = web ? curl(["-m","1","-o","/dev/null",base+"/"],unix:false)
                        : curl(["-m","1","-o","/dev/null","http://localhost/state"])
        if (try? check.run()) != nil {
            check.waitUntilExit()
            if check.terminationStatus == 0 { retry = Date().addingTimeInterval(3); return }
        }
        let process = tool("/opt/homebrew/bin/node",[file])
        do {
            try process.run()
            started = Date()
            child = process
        } catch { failed(error.localizedDescription) }
    }

    func failed(_ why: String) {
        failures += 1
        let pause = failures >= 5
        reason = "\(name) · \(why) · " + (pause ? "1분 후 다시 시작" : "다시 시작 중")
        retry = Date().addingTimeInterval(pause ? 60 : 1)
        if pause { failures = 0 }
    }
}
