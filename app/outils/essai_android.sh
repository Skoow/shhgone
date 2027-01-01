#!/bin/bash
# Démarre l'app sur ce téléphone ou cet émulateur, répond au système à la place de la personne, et attend ce qu'en dit
# outils/demarre.dart.
set -Eeuo pipefail
trap 'echo "raté, ligne $LINENO : $BASH_COMMAND"' ERR
cd "$(dirname "$0")/.."
adb=("${ANDROID_HOME:?}/platform-tools/adb" -s "$1")
# Seul root voit un fichier en cours d'écriture, depuis Android 11.
"${adb[@]}" root
"${adb[@]}" wait-for-device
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
dumpsys=$("${adb[@]}" shell dumpsys window windows | tr -d '\r' | grep -A12 'Window{.*com.shhgone.app/' | grep -oE 'fl=.*' | head -1)
echo "fenêtre : $dumpsys"
api=$("${adb[@]}" shell getprop ro.build.version.sdk | tr -d '\r')
# Captures permises à partir d'Android 13 (D42-169) ; avant, FLAG_SECURE (0x2000) partout.
if [ "$api" -ge 33 ]; then
	[ -n "$dumpsys" ] && ! grep -q SECURE <<<"$dumpsys"
else
	x=$(grep -oE '[0-9a-f]{6,}' <<<"$dumpsys" | head -1)
	[ $((16#$x & 0x2000)) != 0 ]
fi
# Tuée au milieu d'un document, l'app balaie ce qu'il en reste au démarrage suivant.
restes() { "${adb[@]}" shell 'ls -a /data/media/0/Download' | tr -d '\r' | grep -E '^\.pending|\.part$' || true; }
restes
[ -n "$(restes)" ]
"${adb[@]}" shell am force-stop com.shhgone.app
"${adb[@]}" shell am start -n com.shhgone.app/.MainActivity
for ((i = 0; i < 60; i++)); do
	[ -n "$(restes)" ] || break
	sleep 1
done
[ -z "$(restes)" ]
"${adb[@]}" shell 'ls -l /sdcard/Download'
# Deux documents entiers, sans écraser le premier ; rien de celui qui a été jeté.
[ "$("${adb[@]}" shell 'ls /sdcard/Download' | grep -c '^Essai.*\.pdf')" = 2 ]
[ "$("${adb[@]}" shell 'ls /sdcard/Download' | wc -l)" = 2 ]
# Comparée sur le téléphone, sans passer par adb.
attendu=$(python3 -c 'import hashlib; print(hashlib.md5(bytes(i * 7 & 255 for i in range(1 << 20)) * 2).hexdigest())')
for f in 'Essai.pdf' "$("${adb[@]}" shell 'ls /sdcard/Download' | tr -d '\r' | grep '(')"; do
	recu=$("${adb[@]}" shell "md5sum '/sdcard/Download/$f'")
	echo "$f : $recu"
	[ "${recu%% *}" = "$attendu" ]
done
grep -q 'ESSAI : premier écran' "$sortie"
