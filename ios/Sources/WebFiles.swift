import WebKit

/// Sert les fichiers de l'app et garde les images de carte déjà vues, pour marcher sans réseau.
final class WebFiles: NSObject, WKURLSchemeHandler {
    private var active = Set<ObjectIdentifier>()
    private let root = Bundle.main.resourceURL!.appendingPathComponent("web")
    private let cache: URL = {
        var u = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("tuiles")
        try? FileManager.default.createDirectory(at: u, withIntermediateDirectories: true)
        var v = URLResourceValues(); v.isExcludedFromBackup = true
        try? u.setResourceValues(v)
        return u
    }()
    private let types = ["html": "text/html; charset=utf-8", "js": "text/javascript; charset=utf-8", "css": "text/css; charset=utf-8",
                         "png": "image/png", "jpg": "image/jpeg", "webmanifest": "application/manifest+json"]

    func webView(_ w: WKWebView, start task: WKURLSchemeTask) {
        active.insert(ObjectIdentifier(task))
        let path = task.request.url?.path ?? "/"
        if path.hasPrefix("/tile/") { return tile(path, task) }
        let file = root.appendingPathComponent(path == "/" ? "index.html" : path).standardizedFileURL
        guard file.path.hasPrefix(root.standardizedFileURL.path + "/"), let d = try? Data(contentsOf: file) else { return send(task, nil, "text/plain") }
        send(task, d, types[file.pathExtension] ?? "application/octet-stream")
    }

    func webView(_ w: WKWebView, stop task: WKURLSchemeTask) { active.remove(ObjectIdentifier(task)) }

    private func tile(_ path: String, _ task: WKURLSchemeTask) {
        let p = path.split(separator: "/").map(String.init) // tile, sat|plan, a, b, c
        guard p.count == 5, p[2...].allSatisfy({ Int($0) != nil }) else { return send(task, nil, "text/plain") }
        let sat = p[1] == "sat", mime = sat ? "image/jpeg" : "image/png"
        let file = cache.appendingPathComponent(p[1...].joined(separator: "-"))
        if let d = try? Data(contentsOf: file) { return send(task, d, mime) }
        let base = sat ? "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/" : "https://tile.openstreetmap.org/"
        var r = URLRequest(url: URL(string: base + p[2...].joined(separator: "/") + (sat ? "" : ".png"))!, timeoutInterval: 20)
        r.setValue("BoiseMercier/1.0 (iOS; usage personnel)", forHTTPHeaderField: "User-Agent")
        URLSession.shared.dataTask(with: r) { d, resp, _ in
            let good = (resp as? HTTPURLResponse)?.statusCode == 200 ? d : nil
            if let good { try? good.write(to: file, options: .atomic) }
            DispatchQueue.main.async { self.send(task, good, mime) }
        }.resume()
    }

    private func send(_ task: WKURLSchemeTask, _ data: Data?, _ mime: String) {
        guard active.remove(ObjectIdentifier(task)) != nil else { return }
        let d = data ?? Data()
        task.didReceive(HTTPURLResponse(url: task.request.url!, statusCode: data == nil ? 404 : 200, httpVersion: "HTTP/1.1",
                                        headerFields: ["Content-Type": mime, "Content-Length": "\(d.count)", "Access-Control-Allow-Origin": "*"])!)
        task.didReceive(d)
        task.didFinish()
    }
}
