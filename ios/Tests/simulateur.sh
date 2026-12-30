#!/bin/bash
set -uo pipefail
cd "$(dirname "$0")/.."; T=build/test; mkdir -p $T; ID=ca.boisemercier.app
UDID=$(xcrun simctl list devices available -j | python3 -c 'import json,sys;d=json.load(sys.stdin)["devices"];print([x["udid"] for k in sorted(d) if "iOS" in k for x in d[k] if x["name"].startswith("iPhone")][-1])')
(xcrun simctl boot "$UDID"; xcrun simctl bootstatus "$UDID" -b >/dev/null) &
xcodebuild -project BoiseMercier.xcodeproj -scheme BoiseMercier -configuration Debug -sdk iphonesimulator -destination "id=$UDID" -derivedDataPath build/sim CODE_SIGNING_ALLOWED=NO -quiet || exit 1
wait
xcrun simctl install "$UDID" build/sim/Build/Products/Debug-iphonesimulator/BoiseMercier.app || exit 1
xcrun simctl privacy "$UDID" grant location "$ID"
xcrun simctl location "$UDID" set 45.5010,-73.5880
SIMCTL_CHILD_BOISE_TEST=1 xcrun simctl launch "$UDID" "$ID"
sleep 25; xcrun simctl io "$UDID" screenshot $T/1-depart.png
# L'app passe derrière Safari, puis la marche sort du lot fictif.
xcrun simctl launch "$UDID" com.apple.mobilesafari; sleep 4
xcrun simctl location "$UDID" start --speed=8 --interval=1 45.5010,-73.5880 45.5045,-73.5880
sleep 60; xcrun simctl io "$UDID" screenshot $T/2-arriere-plan.png
xcrun simctl launch "$UDID" "$ID"; sleep 9; xcrun simctl io "$UDID" screenshot $T/3-retour.png
cp "$(xcrun simctl get_app_container "$UDID" "$ID" data)/Documents/test.log" $T/ ; cat $T/test.log
python3 - <<'P'
import re,json,sys
s=open('build/test/test.log').read()
alert='visible=false' in s and 'ALERTE' in s
wait=[int(x) for x in re.findall(r'en attente=(\d+)',s)]
st=[json.loads(x) for x in re.findall(r'etat: (\{.*\})',s)]
print('alerte en arriere-plan:',alert,'| positions gardees:',wait,'| etat final:',st[-1] if st else None)
sys.exit(0 if alert and wait and max(wait)>20 and st and 330<st[-1]['m']<480 and st[-1]['exit'] else 1)
P
