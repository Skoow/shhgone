#!/bin/bash
# Construit le moteur là où l'app le prend : moteur.sh android | ios | simulateur
# Android : ANDROID_NDK_HOME désigne le NDK. iPhone : sur un Mac, avec Xcode.
set -euo pipefail
racine=$(cd "$(dirname "$0")/../.." && pwd)

construit() {
	(cd "$racine/engine" && rustup target add "$1" && cargo build --release --locked -p shhdrop-pont --lib --target "$1")
}

case ${1-} in
android)
	outils=$(echo "${ANDROID_NDK_HOME:?}"/toolchains/llvm/prebuilt/*/bin)
	while read -r cible abi clang; do
		export "CARGO_TARGET_$(tr a-z- A-Z_ <<<"$cible")_LINKER=$outils/${clang}24-clang"
		construit "$cible"
		mkdir -p "$racine/app/android/app/src/main/jniLibs/$abi"
		cp "$racine/engine/target/$cible/release/libshhdrop_pont.so" "$racine/app/android/app/src/main/jniLibs/$abi/"
	done <<-FIN
		aarch64-linux-android arm64-v8a aarch64-linux-android
		armv7-linux-androideabi armeabi-v7a armv7a-linux-androideabi
		x86_64-linux-android x86_64 x86_64-linux-android
	FIN
	;;
ios) IPHONEOS_DEPLOYMENT_TARGET=15.0 construit aarch64-apple-ios ;;
simulateur) IPHONEOS_DEPLOYMENT_TARGET=15.0 construit aarch64-apple-ios-sim ;;
*)
	echo "moteur.sh android | ios | simulateur" >&2
	exit 2
	;;
esac
