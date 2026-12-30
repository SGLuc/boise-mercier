import Foundation

/// Contours à surveiller : liste de polygones, chacun fait d'anneaux [longitude, latitude].
struct GeoFence {
    let polygons: [[[[Double]]]]

    private func inside(_ lat: Double, _ lng: Double, _ ring: [[Double]]) -> Bool {
        var hit = false
        var j = ring.count - 1
        for i in 0..<ring.count {
            let a = ring[i], b = ring[j]
            if (a[1] > lat) != (b[1] > lat), lng < (b[0] - a[0]) * (lat - a[1]) / (b[1] - a[1]) + a[0] { hit.toggle() }
            j = i
        }
        return hit
    }

    func contains(lat: Double, lng: Double) -> Bool {
        polygons.contains { rings in
            guard let outer = rings.first, inside(lat, lng, outer) else { return false }
            return !rings.dropFirst().contains { inside(lat, lng, $0) }
        }
    }

    /// Distance en mètres jusqu'à la limite la plus proche.
    func edgeDistance(lat: Double, lng: Double) -> Double {
        let kx = cos(lat * .pi / 180) * 111_320, ky = 111_195.0
        var best = Double.infinity
        for ring in polygons.joined() where ring.count > 1 {
            for i in 1..<ring.count {
                let ax = (ring[i - 1][0] - lng) * kx, ay = (ring[i - 1][1] - lat) * ky
                let dx = (ring[i][0] - lng) * kx - ax, dy = (ring[i][1] - lat) * ky - ay
                let len = dx * dx + dy * dy
                let t = len == 0 ? 0 : max(0, min(1, -(ax * dx + ay * dy) / len))
                best = min(best, hypot(ax + t * dx, ay + t * dy))
            }
        }
        return best
    }
}

/// Mêmes règles que dans la page web : être entré d'abord, puis deux positions nettement dehors.
struct ExitDetector {
    static let maxAccuracy = 35.0, minDistance = 10.0, reminder = 60.0, maxAlerts = 3
    var fence: GeoFence
    private var wasIn = false, isOut = false, outFixes = 0, alerts = 0, lastAlert = 0.0

    init(fence: GeoFence) { self.fence = fence }

    /// Renvoie la distance à annoncer s'il faut alerter maintenant.
    mutating func update(lat: Double, lng: Double, accuracy: Double, time: Double) -> Double? {
        guard !fence.polygons.isEmpty, accuracy >= 0, accuracy <= Self.maxAccuracy else { return nil }
        if fence.contains(lat: lat, lng: lng) {
            wasIn = true; isOut = false; outFixes = 0; alerts = 0
            return nil
        }
        guard wasIn else { return nil }
        let d = fence.edgeDistance(lat: lat, lng: lng)
        if !isOut {
            outFixes = d > max(Self.minDistance, accuracy) ? outFixes + 1 : 0
            guard outFixes >= 2 else { return nil }
            isOut = true
        } else if alerts >= Self.maxAlerts || time - lastAlert < Self.reminder {
            return nil
        }
        alerts += 1; lastAlert = time
        return d
    }
}
