.PHONY: test test-engine test-moteur-serveur test-hotes banc-app test-go test-web test-e2e test-ui test-repro lint-deploy test-proxy test-sortie test-restauration

test: test-engine test-go test-web test-e2e

# Moteur Rust : format, clippy sans avertissement (hôte, puis la liaison WebAssembly en wasm32), tests.
# --locked : Cargo.lock fait foi. cargo audit (réseau) tourne dans la CI (job engine).
test-engine:
	cd engine && cargo fmt --all --check
	cd engine && cargo clippy --workspace --all-targets --locked -- -D warnings
	cd engine && cargo clippy -p shhdrop-wasm --target wasm32-unknown-unknown --all-targets --locked -- -D warnings
	cd engine && cargo test --workspace --locked

# Moteur Rust des apps face au vrai serveur et au vrai relais des appels, lancés en local avec des données jetables ;
# `test-engine` le saute sans SHH_SERVEUR ni SHH_RELAIS (la CI les donne, job engine).
test-moteur-serveur:
	cd server && go build -o ../engine/target/serveur-essai/ ./cmd/shhdrop
	cd deploy/shhcheck && go build -o ../../engine/target/serveur-essai/ .
	cd engine && SHH_SERVEUR="$(CURDIR)/engine/target/serveur-essai/shhdrop" SHH_RELAIS="$(CURDIR)/engine/target/serveur-essai/shhcheck" cargo test --locked -p shhdrop-messagerie --test vrai_serveur -- --nocapture

# Deux hôtes Dart (pont, réseau, stockage de l'app) conversent par le vrai serveur, sur Linux ; la fouille cherche
# leurs mots sur le réseau, chez le serveur et sur leur disque. `flutter test` le saute sans ces trois variables.
test-hotes:
	cd server && go build -o ../engine/target/serveur-essai/ ./cmd/shhdrop
	cd engine && cargo build --locked -p shhdrop-pont --lib --examples
	cd app && SHH_SERVEUR="$(CURDIR)/engine/target/serveur-essai/shhdrop" SHH_PONT="$(CURDIR)/engine/target/debug/libshhdrop_pont.so" SHH_TELEPHONE="$(CURDIR)/engine/target/debug/examples/telephone" flutter test --no-pub test/hote

# Ce que coûte une grosse base locale (ouverture, message reçu et envoyé, disque), moteur en version optimisée.
banc-app:
	cd server && go build -o ../engine/target/serveur-essai/ ./cmd/shhdrop
	cd engine && cargo build --locked --release -p shhdrop-pont --lib --examples
	cd app && SHH_SERVEUR="$(CURDIR)/engine/target/serveur-essai/shhdrop" SHH_PONT="$(CURDIR)/engine/target/release/libshhdrop_pont.so" SHH_TELEPHONE="$(CURDIR)/engine/target/release/examples/telephone" flutter test --no-pub --timeout none outils/banc_test.dart

test-go:
	cd server && go vet ./... && go test -race ./... && GOARCH=386 go build ./... && GOOS=windows go build -o /dev/null ./cmd/shhlire && GOOS=darwin go build -o /dev/null ./cmd/shhlire

test-web:
	cd web && npm test
	cd web && npm run build && node scripts/check-dist.mjs

test-e2e:
	cd server && go build -o . ./cmd/shhdrop ./cmd/shhlire
	cd web && npm run test:e2e

test-ui:
	cd web && npm run test:ui

# Build reproductible (spec §28.1) : deux builds dans deux dossiers, mêmes empreintes.
test-repro:
	web/scripts/repro.sh

# Scripts de déploiement et de build : syntaxe, ShellCheck (0.12.0 en CI, job deploy-lint),
# bancs des e-mails (deploy/test-courriel.sh), de l'alerte, de l'état d'entretien et des failles des dépendances (deploy/test-dependances.sh : fausse API OSV, sans réseau), des boutons d'action du tableau de bord (deploy/test-entretien-action.sh : sans root ni réseau), de l'intégrité (AIDE exigé), de l'alerte SSH et de la provenance (deploy/test-alerte.sh, deploy/test-integrite.sh, deploy/test-ssh-connexion.sh, deploy/test-provenance.sh : sans réseau, Node exigé),
# de la copie des bases et du retour arrière (deploy/test-bases.sh, sqlite3 exigé) et de la maintenance programmée (deploy/test-maintenance.sh), go vet et tests unitaires de deploy/shhcheck (module à part, hors de test-go : relais TURN,
# contrôle « joindre » ; les essais de banc, sans leurs variables, sont sautés).
lint-deploy:
	for f in deploy/*.sh deploy/essais/*.sh web/scripts/*.sh; do bash -n "$$f" || exit 1; done
	shellcheck deploy/*.sh deploy/essais/*.sh web/scripts/*.sh app/outils/*.sh
	deploy/test-courriel.sh
	deploy/test-alerte.sh
	deploy/test-dependances.sh
	deploy/test-entretien-action.sh
	deploy/test-integrite.sh
	deploy/test-ssh-connexion.sh
	deploy/test-analyse.sh
	deploy/test-journaux.sh
	deploy/test-provenance.sh
	deploy/test-verrous.sh
	deploy/test-outils.sh
	deploy/test-bases.sh
	deploy/test-maintenance.sh
	deploy/test-urgence.sh
	deploy/test-pieges.sh
	deploy/test-audit.sh
	cd deploy/shhcheck && go vet ./... && go test -race -count=1 ./...

# Test du proxy (deploy/test-proxy.sh) : Caddy 2.10 ou plus dans le PATH (ou CADDY=…), site
# construit. La CI le lance avec l'image complète et son Caddy (/caddy ; job repro-docker).
test-proxy:
	cd web && npm run build
	deploy/test-proxy.sh

# Sorties des conteneurs (deploy/test-sortie.sh) : configuration résolue de compose.yaml (docker compose
# config) ; puis, avec un démon Docker et SHH_IMAGE (image de cet arbre), le réseau réel. Code 3 :
# partie réseau non faite (aucun démon). La CI fait la partie réseau (job repro-docker).
test-sortie:
	deploy/test-sortie.sh

# Sauvegarde et restauration de comptes.db (deploy/test-restauration.sh) : en root (montage
# tmpfs, serveur sous le compte 65532), age, sqlite3, Go. Aussi à chaque changement de schéma
# de comptes.db (conception du compte §21.13). Puis la remise à zéro depuis la 1.0.7
# (deploy/test-depart-107.sh, à ôter à la version suivante : étiquette web-v1.0.7 dans le dépôt).
test-restauration:
	deploy/test-restauration.sh
	deploy/test-depart-107.sh
