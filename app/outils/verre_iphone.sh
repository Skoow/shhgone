#!/bin/bash
# Le verre du système : outils/verre.dart sur ce simulateur, ses mesures, et ses captures en base64 dans le journal.
set -euo pipefail
cd "$(dirname "$0")/.."
flutter build ios --simulator --debug --no-pub -t outils/verre.dart
xcrun simctl install "$1" build/ios/iphonesimulator/Runner.app
xcrun simctl launch "$1" com.shhgone.app
d=$(xcrun simctl get_app_container "$1" com.shhgone.app data)
j="$d/Library/Application Support/verre" vues=0
ici=$(mktemp -d)
for ((i = 0; i < 900; i++)); do
	while read -r nom; do
		xcrun simctl io "$1" screenshot "$ici/$nom.png"
		vues=$((vues + 1))
	done < <(grep '^CAPTURE' "$j" 2>/dev/null | tail -n +$((vues + 1)) | cut -d' ' -f2)
	grep -qE '^(FINI|RATÉ)' "$j" 2>/dev/null && break
	sleep 0.3
done
cat "$j"
for f in "$ici"/*.png; do
	sips -Z 1400 -s format jpeg -s formatOptions 75 "$f" --out "${f%.png}.jpg" >/dev/null
	echo "--- $(basename "${f%.png}")"
	base64 -b 180 -i "${f%.png}.jpg"
done
echo "--- fin"
grep -q '^FINI' "$j"
