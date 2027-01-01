#!/bin/bash
# Démarre l'app sur ce téléphone ou cet émulateur, répond au système à la place de la personne, et attend ce qu'en dit
# outils/demarre.dart.
set -euo pipefail
cd "$(dirname "$0")/.."
adb=("${ANDROID_HOME:?}/platform-tools/adb" -s "$1")
# Le stockage se monte après le démarrage.
timeout 120 "${adb[@]}" shell 'until ls -d /sdcard/Pictures >/dev/null 2>&1; do sleep 1; done'
"${adb[@]}" shell rm -f '/sdcard/Download/Essai*'
"${adb[@]}" push outils/essai.jpg /sdcard/Pictures/essai.jpg
"${adb[@]}" shell am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d file:///sdcard/Pictures/essai.jpg
"${adb[@]}" shell content call --uri content://media --method scan_file --arg /storage/emulated/0/Pictures/essai.jpg || true
sortie=$(mktemp)
flutter run --no-pub -d "$1" -t outils/demarre.dart >"$sortie" 2>&1 &
app=$!
python3 outils/touche.py "${adb[@]}" &
doigt=$!
trap 'kill "$app" "$doigt" 2>/dev/null || true' EXIT
for ((i = 0; i < 900; i++)); do
	if grep -qE 'ESSAI : (premier|raté)' "$sortie" || ! kill -0 "$app" 2>/dev/null; then break; fi
	sleep 1
done
cat "$sortie"
"${adb[@]}" shell 'ls -l /sdcard/Download'
# Deux documents entiers, sans écraser le premier ; rien de celui qui a été jeté.
[ "$("${adb[@]}" shell 'ls /sdcard/Download' | grep -c '^Essai.*\.pdf')" = 2 ]
[ "$("${adb[@]}" shell 'ls /sdcard/Download' | wc -l)" = 2 ]
attendu=$(python3 -c 'import hashlib; print(hashlib.sha256(bytes(i * 7 & 255 for i in range(1 << 20)) * 2).hexdigest())')
"${adb[@]}" shell 'cd /sdcard/Download; for f in *; do cat "$f" | wc -c; done; md5sum *'
for f in 'Essai.pdf' "$("${adb[@]}" shell 'ls /sdcard/Download' | tr -d '\r' | grep '(')"; do
	"${adb[@]}" exec-out "cat '/sdcard/Download/$f'" | sha256sum | tee /dev/stderr | grep -q "$attendu"
done
grep -q 'ESSAI : premier écran' "$sortie"
