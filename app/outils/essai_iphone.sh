#!/bin/bash
# Démarre l'app sur ce simulateur ; ios/Essai répond au système à la place de la personne. Le journal est celui
# d'outils/demarre.dart.
set -euo pipefail
cd "$(dirname "$0")/.."
xcrun simctl addmedia "$1" outils/essai.jpg
flutter build ios --simulator --debug --no-pub -t outils/demarre.dart
xcrun simctl install "$1" build/ios/iphonesimulator/Runner.app
ok=0
journal=$(mktemp)
xcodebuild test -project ios/Essai/Essai.xcodeproj -scheme Essai -destination "id=$1" \
	-derivedDataPath "$(mktemp -d)" >"$journal" 2>&1 || ok=$?
grep 'ESSAI :' "$journal" || true
[ "$ok" = 0 ] || sed -n '/Test Case/,$p' "$journal" | grep . | grep -vE 't = .*(Check|Capturing)' | head -400
d=$(xcrun simctl get_app_container "$1" com.shhgone.app data)
cat "$d/Library/Application Support/essai"
find "$HOME/Library/Developer/CoreSimulator/Devices/$1/data/Containers" -name 'Essai*.pdf' -exec shasum -a 256 {} + || true
grep -q 'ESSAI : premier écran' "$d/Library/Application Support/essai"
[ "$ok" = 0 ] || exit "$ok"
# Supprimée puis remise, l'app ne retrouve rien de ce que le trousseau gardait.
puce() { grep -m1 'ESSAI : puce ' "$d/Library/Application Support/essai" 2>/dev/null || true; }
avant=$(puce)
xcrun simctl uninstall "$1" com.shhgone.app
xcrun simctl install "$1" build/ios/iphonesimulator/Runner.app
xcrun simctl launch "$1" com.shhgone.app
d=$(xcrun simctl get_app_container "$1" com.shhgone.app data)
for ((i = 0; i < 60; i++)); do
	[ -z "$(puce)" ] || break
	sleep 1
done
apres=$(puce)
echo "réinstallée : $(head -2 "$d/Library/Application Support/essai")"
[ -n "$avant" ] && [ -n "$apres" ] && [ "$avant" != "$apres" ]
