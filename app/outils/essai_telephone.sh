#!/bin/bash
# Démarre l'app sur ce téléphone ou cet émulateur, et attend ce qu'en dit outils/demarre.dart.
set -euo pipefail
cd "$(dirname "$0")/.."
sortie=$(mktemp)
flutter run --no-pub -d "$1" -t outils/demarre.dart >"$sortie" 2>&1 &
app=$!
trap 'kill "$app" 2>/dev/null || true' EXIT
for ((i = 0; i < 900; i++)); do
	if grep -qE 'ESSAI : (premier|raté)' "$sortie" || ! kill -0 "$app" 2>/dev/null; then break; fi
	sleep 1
done
cat "$sortie"
grep -q 'ESSAI : premier écran' "$sortie"
