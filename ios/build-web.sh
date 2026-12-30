#!/bin/bash
# Copie l'app web dans l'app iPhone, avec Leaflet inclus pour fonctionner sans réseau.
set -euo pipefail
cd "$(dirname "$0")"; rm -rf web; mkdir web
cp ../index.html ../app.js ../style.css ../splash.jpg ../icon-192.png ../manifest.webmanifest web/
get() { curl -sSfL --retry 5 --retry-all-errors "$1" -o "web/$2"; echo "$3  web/$2" > /tmp/sum; [ "$(openssl dgst -sha256 -binary "web/$2" | base64)" = "$3" ] || { echo "somme invalide: $2"; exit 1; }; }
get https://unpkg.com/leaflet@1.9.4/dist/leaflet.css leaflet.css "p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY="
get https://unpkg.com/leaflet@1.9.4/dist/leaflet.js leaflet.js "20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo="
get https://unpkg.com/leaflet-rotate@0.6.2/dist/leaflet-rotate.js leaflet-rotate.js "aUKERQ0H2PFF94aqTaMhn7Br4nl9Jjq9jzlHz3mPMSs="
mkdir web/images; for f in layers.png layers-2x.png; do curl -sSfL --retry 5 --retry-all-errors "https://unpkg.com/leaflet@1.9.4/dist/images/$f" -o "web/images/$f"; done
perl -pi -e 's#https://unpkg\.com/leaflet(?:-rotate)?\@[\d.]+/dist/##; s# integrity="[^"]*"##; s# crossorigin="anonymous"##; $_="" if /apple-touch-/' web/index.html
! grep -n "unpkg" web/index.html
