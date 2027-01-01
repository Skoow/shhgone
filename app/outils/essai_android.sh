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
# Comparée sur le téléphone, sans passer par adb.
attendu=$(python3 -c 'import hashlib; print(hashlib.md5(bytes(i * 7 & 255 for i in range(1 << 20)) * 2).hexdigest())')
for f in 'Essai.pdf' "$("${adb[@]}" shell 'ls /sdcard/Download' | tr -d '\r' | grep '(')"; do
	recu=$("${adb[@]}" shell "md5sum '/sdcard/Download/$f'")
	echo "$f : $recu"
	for _ in 1 2 3 4 5; do "${adb[@]}" exec-out "cat '/sdcard/Download/$f'" | python3 -c '
import sys
a, b = sys.stdin.buffer.read(), bytes(i * 7 & 255 for i in range(1 << 20)) * 2
d = next((i for i, (x, y) in enumerate(zip(a, b)) if x != y), None)
print(len(a), d, d is not None and (a[d - 8:d + 80], b[d - 8:d + 24]))'; done
	[ "${recu%% *}" = "$attendu" ]
done
grep -q 'ESSAI : premier écran' "$sortie"
