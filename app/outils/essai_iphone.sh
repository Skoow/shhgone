#!/bin/bash
# Démarre l'app sur ce simulateur ; ios/Essai répond au système à la place de la personne. Le journal est celui
# d'outils/demarre.dart.
set -euo pipefail
cd "$(dirname "$0")/.."
xcrun simctl addmedia "$1" outils/essai.jpg
flutter build ios --simulator --debug --no-pub -t outils/demarre.dart
xcrun simctl install "$1" build/ios/iphonesimulator/Runner.app
ok=0
xcodebuild test -quiet -project ios/Essai/Essai.xcodeproj -scheme Essai -destination "id=$1" \
	-derivedDataPath "$(mktemp -d)" || ok=$?
d=$(xcrun simctl get_app_container "$1" com.shhgone.app data)
cat "$d/Library/Application Support/essai"
find "$d/Documents" "$d/../../Shared/AppGroup" -name 'Essai*' -exec ls -l {} + || true
grep -q 'ESSAI : premier écran' "$d/Library/Application Support/essai"
exit "$ok"
