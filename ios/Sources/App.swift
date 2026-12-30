import SwiftUI
import WebKit

@main
struct BoiseApp: App {
    var body: some Scene {
        WindowGroup { WebScreen().ignoresSafeArea().background(Color(red: 0.14, green: 0.345, blue: 0.227)) }
    }
}

struct WebScreen: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> WebController { WebController() }
    func updateUIViewController(_ c: WebController, context: Context) {}
}

final class WebController: UIViewController, WKScriptMessageHandlerWithReply, WKNavigationDelegate, WKUIDelegate {
    private let tracker = Tracker()
    private var web: WKWebView!
    private var ready = false, sending = false
    private let backup = Tracker.folder.appendingPathComponent("copie-de-securite.json")

    override func viewDidLoad() {
        super.viewDidLoad()
        let c = WKWebViewConfiguration()
        c.setURLSchemeHandler(WebFiles(), forURLScheme: "app")
        c.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "native")
        web = WKWebView(frame: view.bounds, configuration: c)
        web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.scrollView.isScrollEnabled = false
        web.isOpaque = false
        web.backgroundColor = UIColor(red: 0.14, green: 0.345, blue: 0.227, alpha: 1)
        web.navigationDelegate = self
        web.uiDelegate = self
        view.addSubview(web)
        load()

        tracker.deliver = { [weak self] in self?.receive($0) }
        tracker.denied = { [weak self] in self?.web.evaluateJavaScript("nativeGpsDenied()") }
        let nc = NotificationCenter.default
        nc.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { [weak self] _ in
            Debug.log("arriere-plan"); self?.tracker.enteredBackground()
        }
        nc.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: .main) { [weak self] _ in
            Debug.log("retour, en attente=\(self?.tracker.pending.count ?? 0)"); self?.tracker.enteredForeground(); self?.flush()
        }
    }

    private func load() { ready = false; sending = false; web.load(URLRequest(url: URL(string: "app://boise/")!)) }

    /// Les positions passent toujours par la file, pour rester dans l'ordre et ne rien perdre.
    private func receive(_ fixes: [Fix]) {
        if ready && !sending && tracker.pending.isEmpty { return send(fixes, queued: false) }
        if tracker.recording { fixes.forEach(tracker.store) }
        flush()
    }

    private func flush() {
        guard ready, !sending, !tracker.pending.isEmpty else { return }
        send(tracker.pending, queued: true)
    }

    private func send(_ fixes: [Fix], queued: Bool) {
        guard let d = try? JSONEncoder().encode(fixes), let s = String(data: d, encoding: .utf8) else { return }
        sending = true
        web.evaluateJavaScript("nativeFixes(\(s))") { [weak self] _, error in
            guard let self else { return }
            self.sending = false
            if error == nil { if queued { self.tracker.acknowledge(fixes.count) } }
            else if !queued, self.tracker.recording { fixes.forEach(self.tracker.store) }
            if error == nil { self.flush() }
        }
    }

    func userContentController(_ u: WKUserContentController, didReceive m: WKScriptMessage, replyHandler reply: @escaping (Any?, String?) -> Void) {
        let b = m.body as? [String: Any] ?? [:]
        var answer: Any? = nil
        switch b["cmd"] as? String {
        case "ready": ready = true; flush(); if Debug.testing { runTest() }
        case "gps": tracker.locate()
        case "fresh": tracker.clearPending()
        case "start": tracker.start(zones: b["zones"] as? [[[[Double]]]] ?? [], label: b["label"] as? String ?? "tes lots")
        case "stop": tracker.stop()
        case "backup": try? (b["text"] as? String)?.write(to: backup, atomically: true, encoding: .utf8)
        case "restore": answer = try? String(contentsOf: backup, encoding: .utf8)
        case "share": share(b["text"] as? String ?? "", (b["name"] as? String ?? "boise.json").replacingOccurrences(of: "/", with: "-"))
        default: break
        }
        reply(answer, nil)
    }

    private func share(_ text: String, _ name: String) {
        let u = FileManager.default.temporaryDirectory.appendingPathComponent(name)
        guard (try? text.write(to: u, atomically: true, encoding: .utf8)) != nil else { return }
        present(UIActivityViewController(activityItems: [u], applicationActivities: nil), animated: true)
    }

    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let u = a.request.url, u.scheme != "app", u.scheme != "about" else { return decisionHandler(.allow) }
        if a.navigationType == .linkActivated { UIApplication.shared.open(u) }
        decisionHandler(.cancel)
    }

    // iOS peut fermer la page pour libérer la mémoire ; la marche est relue du téléphone.
    func webViewWebContentProcessDidTerminate(_ w: WKWebView) { load() }

    private func runTest() {
        #if DEBUG
        guard let u = Bundle.main.url(forResource: "autotest", withExtension: "js"), let s = try? String(contentsOf: u, encoding: .utf8) else { return }
        web.callAsyncJavaScript(s, in: nil, in: .page) { r in Debug.log("test: \(r)") }
        Timer.scheduledTimer(withTimeInterval: 3, repeats: true) { [weak self] _ in
            guard UIApplication.shared.applicationState == .active else { return }
            self?.web.evaluateJavaScript("rec ? JSON.stringify({pts:rec.segs.map(s=>s.length),m:Math.round(length(rec.segs)),lots:lots.size,exit:!$('exit').hidden,tuiles:document.querySelectorAll('.leaflet-tile-loaded').length}) : 'pas de marche'") { v, e in Debug.log("etat: \(v.map { "\($0)" } ?? String(describing: e))") }
        }
        #endif
    }
}
