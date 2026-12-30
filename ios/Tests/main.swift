import Foundation
var failures = 0
func check(_ ok: Bool, _ name: String) { print(ok ? "ok   " : "ECHEC", name); if !ok { failures += 1 } }
let a = [[-73.590, 45.500], [-73.586, 45.500], [-73.586, 45.503], [-73.590, 45.503], [-73.590, 45.500]]
let b = [[-73.586, 45.500], [-73.582, 45.500], [-73.582, 45.503], [-73.586, 45.503], [-73.586, 45.500]]
let hole = [[-73.589, 45.501], [-73.588, 45.501], [-73.588, 45.502], [-73.589, 45.502], [-73.589, 45.501]]
let f = GeoFence(polygons: [[a]])
check(f.contains(lat: 45.5015, lng: -73.588), "dedans")
check(!f.contains(lat: 45.5015, lng: -73.584), "dehors")
check(!GeoFence(polygons: [[a, hole]]).contains(lat: 45.5015, lng: -73.5885), "trou")
check(abs(f.edgeDistance(lat: 45.5040, lng: -73.588) - 111.2) < 1, "distance 111 m")
var d = ExitDetector(fence: f)
check(d.update(lat: 45.51, lng: -73.588, accuracy: 5, time: 0) == nil && d.update(lat: 45.51, lng: -73.588, accuracy: 5, time: 1) == nil, "pas d'alerte avant d'etre entre")
_ = d.update(lat: 45.5015, lng: -73.588, accuracy: 5, time: 2)
check(d.update(lat: 45.50304, lng: -73.588, accuracy: 5, time: 3) == nil && d.update(lat: 45.50304, lng: -73.588, accuracy: 5, time: 4) == nil, "4 m dehors : pas d'alerte")
check(d.update(lat: 45.504, lng: -73.588, accuracy: 60, time: 5) == nil && d.update(lat: 45.504, lng: -73.588, accuracy: 60, time: 6) == nil, "GPS flou ignore")
check(d.update(lat: 45.504, lng: -73.588, accuracy: 5, time: 7) == nil, "un seul point dehors")
check(d.update(lat: 45.504, lng: -73.588, accuracy: 5, time: 8) != nil, "alerte au 2e point")
check(d.update(lat: 45.504, lng: -73.588, accuracy: 5, time: 30) == nil, "pas de rappel trop tot")
check(d.update(lat: 45.504, lng: -73.588, accuracy: 5, time: 69) != nil, "rappel apres 60 s")
check(d.update(lat: 45.504, lng: -73.588, accuracy: 5, time: 130) != nil, "2e rappel")
check(d.update(lat: 45.504, lng: -73.588, accuracy: 5, time: 300) == nil, "3 alertes maximum")
_ = d.update(lat: 45.5015, lng: -73.588, accuracy: 5, time: 301)
_ = d.update(lat: 45.504, lng: -73.588, accuracy: 5, time: 302)
check(d.update(lat: 45.504, lng: -73.588, accuracy: 5, time: 303) != nil, "nouvelle sortie, nouvelle alerte")
var e = ExitDetector(fence: GeoFence(polygons: [[a], [b]]))
_ = e.update(lat: 45.5015, lng: -73.588, accuracy: 5, time: 0)
check(e.update(lat: 45.5015, lng: -73.584, accuracy: 5, time: 1) == nil && e.update(lat: 45.5015, lng: -73.584, accuracy: 5, time: 2) == nil, "vert vers bleu : pas d'alerte")
exit(failures == 0 ? 0 : 1)
