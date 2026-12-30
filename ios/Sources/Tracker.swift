import CoreLocation
import UserNotifications

struct Fix: Codable {
    let lat, lng, acc: Double
    let alt: Double?
    let t: Double
}

/// Suit la position pendant une marche, même écran verrouillé, et envoie l'alerte de sortie.
final class Tracker: NSObject, CLLocationManagerDelegate, UNUserNotificationCenterDelegate {
    private let manager = CLLocationManager()
    private var detector: ExitDetector?
    private var label = "tes lots"
    private var last: CLLocation?
    private(set) var recording = false
    private(set) var pending: [Fix] = []
    var visible = true
    var deliver: (([Fix]) -> Void)?
    var denied: (() -> Void)?

    static let folder: URL = {
        let u = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        try? FileManager.default.createDirectory(at: u, withIntermediateDirectories: true)
        return u
    }()
    private let file = Tracker.folder.appendingPathComponent("marche-en-cours.jsonl")

    override init() {
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyBest
        manager.activityType = .fitness
        manager.pausesLocationUpdatesAutomatically = false
        UNUserNotificationCenter.current().delegate = self
        if let text = try? String(contentsOf: file, encoding: .utf8) {
            pending = text.split(separator: "\n").compactMap { try? JSONDecoder().decode(Fix.self, from: Data($0.utf8)) }
        }
    }

    func locate() {
        switch manager.authorizationStatus {
        case .notDetermined: manager.requestWhenInUseAuthorization()
        case .denied, .restricted: denied?()
        default: manager.startUpdatingLocation()
        }
    }

    func start(zones: [[[[Double]]]], label: String) {
        self.label = label
        if detector == nil || detector!.fence.polygons != zones { detector = ExitDetector(fence: GeoFence(polygons: zones)) }
        if !recording {
            recording = true
            if !Debug.testing {
                UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { _, _ in }
            }
        }
        enableBackground()
        locate()
    }

    func stop() {
        recording = false; detector = nil
        manager.allowsBackgroundLocationUpdates = false
        clearPending()
    }

    func clearPending() { pending = []; try? FileManager.default.removeItem(at: file) }

    /// Retire les positions que la page a bien reçues.
    func acknowledge(_ count: Int) {
        pending.removeFirst(min(count, pending.count))
        if pending.isEmpty { try? FileManager.default.removeItem(at: file) }
    }

    func enteredBackground() { visible = false; if !recording { manager.stopUpdatingLocation() } }
    func enteredForeground() { visible = true; locate() }

    private func enableBackground() {
        let s = manager.authorizationStatus
        guard recording, s == .authorizedWhenInUse || s == .authorizedAlways else { return }
        manager.allowsBackgroundLocationUpdates = true
        manager.showsBackgroundLocationIndicator = true
    }

    func locationManagerDidChangeAuthorization(_ m: CLLocationManager) {
        switch m.authorizationStatus {
        case .authorizedAlways, .authorizedWhenInUse: enableBackground(); m.startUpdatingLocation()
        case .denied, .restricted: denied?()
        default: break
        }
    }

    func locationManager(_ m: CLLocationManager, didFailWithError error: Error) { Debug.log("erreur GPS \(error)") }

    func locationManager(_ m: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        for l in locations where l.horizontalAccuracy >= 0 && abs(l.timestamp.timeIntervalSinceNow) < 30 {
            let c = l.coordinate
            if recording, let d = detector?.update(lat: c.latitude, lng: c.longitude, accuracy: l.horizontalAccuracy, time: l.timestamp.timeIntervalSince1970) { notify(d) }
            let fix = Fix(lat: c.latitude, lng: c.longitude, acc: l.horizontalAccuracy,
                          alt: l.verticalAccuracy > 0 ? l.altitude : nil, t: (l.timestamp.timeIntervalSince1970 * 1000).rounded())
            if visible { deliver?([fix]); continue }
            // En veille : une position aux 3 m, ou aux 10 s sur place, suffit au tracé.
            guard recording else { continue }
            if let p = last, l.distance(from: p) < 3, l.timestamp.timeIntervalSince(p.timestamp) < 10 { continue }
            last = l
            store(fix)
        }
    }

    func store(_ fix: Fix) {
        pending.append(fix)
        guard let d = try? JSONEncoder().encode(fix) else { return }
        let line = d + Data("\n".utf8)
        if let h = try? FileHandle(forWritingTo: file) {
            _ = try? h.seekToEnd(); try? h.write(contentsOf: line); try? h.close()
        } else {
            // Accessible écran verrouillé, sinon l'écriture échouerait dans la poche.
            try? line.write(to: file, options: .completeFileProtectionUntilFirstUserAuthentication)
        }
    }

    private func notify(_ distance: Double) {
        Debug.log("ALERTE sortie \(Int(distance)) m visible=\(visible)")
        let n = UNMutableNotificationContent()
        n.title = "Tu es sorti de \(label)"
        n.body = "Tu es à \(Int(distance.rounded())) m de la limite."
        n.sound = .default
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: UUID().uuidString, content: n, trigger: nil))
    }

    func userNotificationCenter(_ c: UNUserNotificationCenter, willPresent n: UNNotification,
                                withCompletionHandler done: @escaping (UNNotificationPresentationOptions) -> Void) {
        done([.sound, .banner])
    }
}

enum Debug {
    #if DEBUG
    static let testing = ProcessInfo.processInfo.environment["BOISE_TEST"] == "1"
    static func log(_ s: String) {
        let u = Tracker.folder.appendingPathComponent("test.log"), d = Data("\(Date()) \(s)\n".utf8)
        if let h = try? FileHandle(forWritingTo: u) { _ = try? h.seekToEnd(); try? h.write(contentsOf: d); try? h.close() } else { try? d.write(to: u) }
    }
    #else
    static let testing = false
    static func log(_ s: String) {}
    #endif
}
