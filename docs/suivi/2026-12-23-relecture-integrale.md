# Relecture intégrale du 23 décembre 2026

Demande du propriétaire : relire tout le code à jour, ligne par ligne, même les fichiers déjà relus ; tester chaque
fonction du début à la fin ; retirer le code mort ; mettre à jour ce qui doit l'être ; rendre un compte rendu résumé
mais détaillé. Code relu : commit e788266. Les constats de sécurité ne sont pas décrits ici avant d'être corrigés (dépôt public).

Hors relecture ligne à ligne : données et vecteurs de test générés, polices, licences, fichiers de verrouillage, documentation.

Ordre : S08 à S19, puis S20 à S32, S01 à S07, T01 à T23 ; ensuite essai de chaque fonction, corrections, mises à jour.

| Lot | Fichiers | Lignes | De | À | État |
|---|---|---|---|---|---|
| S01 | 15 | 2116 | `.dockerignore` | `deploy/Dockerfile` | lu en entier |
| S02 | 2 | 1575 | `deploy/README.md` | `deploy/admin-jeton.sh` | lu en entier |
| S03 | 13 | 4275 | `deploy/alerte.sh` | `deploy/construire-image.sh` | lu en entier |
| S04 | 30 | 6124 | `deploy/courriel.sh` | `deploy/shhcheck/joindre.go` | lu en entier |
| S05 | 30 | 5367 | `deploy/shhcheck/main.go` | `deploy/test-maintenance.sh` | lu en entier |
| S06 | 8 | 3467 | `deploy/test-outils.sh` | `deploy/test-ssh-connexion.sh` | lu en entier |
| S07 | 6 | 5470 | `deploy/test-urgence.sh` | `engine/.cargo/audit.toml` | lu en entier |
| S08 | 25 | 5856 | `engine/Cargo.toml` | `engine/salon-wasm/Cargo.toml` | lu en entier |
| S09 | 11 | 5697 | `engine/salon-wasm/src/lib.rs` | `engine/salon/src/error.rs` | lu en entier |
| S10 | 6 | 6687 | `engine/salon/src/groupe.rs` | `engine/salon/src/politique.rs` | lu en entier |
| S11 | 21 | 7586 | `engine/salon/src/stockage.rs` | `server/cmd/shhdrop/paiement.go` | lu en entier |
| S12 | 20 | 6215 | `server/cmd/shhdrop/static.go` | `server/internal/annuaire/signature.go` | lu en entier |
| S13 | 30 | 8399 | `server/internal/api/api.go` | `server/internal/boites/boites.go` | lu en entier |
| S14 | 35 | 7981 | `server/internal/boites/connexion.go` | `server/internal/config/paiement.go` | lu en entier |
| S15 | 27 | 8034 | `server/internal/historique/historique.go` | `server/internal/salon/entete.go` | lu en entier |
| S16 | 19 | 7787 | `server/internal/salon/entree.go` | `server/internal/share/createur.go` | lu en entier |
| S17 | 43 | 7002 | `server/internal/share/detached.go` | `web/scripts/check-dist.d.mts` | lu en entier |
| S18 | 39 | 4583 | `web/scripts/check-dist.mjs` | `web/src/account/reparation.ts` | lu en entier |
| S19 | 39 | 6501 | `web/src/account/session.svelte.ts` | `web/src/contacts/contacts.ts` | lu en entier |
| S20 | 36 | 6352 | `web/src/contacts/faux-serveur.test-helper.ts` | `web/src/flows/read-meter.ts` | lu en entier |
| S21 | 11 | 3699 | `web/src/flows/receive.svelte.ts` | `web/src/i18n/format.ts` | lu en entier |
| S22 | 30 | 5423 | `web/src/i18n/fr.ts` | `web/src/media/pdf.ts` | lu en entier |
| S23 | 41 | 6210 | `web/src/media/png.ts` | `web/src/routes/Achat.svelte` | lu en entier |
| S24 | 17 | 7507 | `web/src/routes/Compose.svelte` | `web/src/routes/Ready.svelte` | lu en entier |
| S25 | 30 | 5560 | `web/src/routes/Sealing.svelte` | `web/src/routes/compte/sections/Section.svelte` | lu en entier |
| S26 | 13 | 6598 | `web/src/routes/pages/content.ts` | `web/src/routes/salon/Emojis.svelte` | lu en entier |
| S27 | 34 | 7833 | `web/src/routes/salon/Explication.svelte` | `web/src/salon/appel-media.ts` | lu en entier |
| S28 | 19 | 6667 | `web/src/salon/appel-offre.ts` | `web/src/salon/micro.ts` | lu en entier |
| S29 | 25 | 6647 | `web/src/salon/onde-vocal.ts` | `web/src/storage/partages.ts` | lu en entier |
| S30 | 30 | 7852 | `web/src/storage/returns.ts` | `web/src/ui/DestroyReceipt.svelte` | lu en entier |
| S31 | 44 | 8782 | `web/src/ui/DestroyedArt.svelte` | `web/src/ui/TopNav.svelte` | lu en entier |
| S32 | 140 | 6449 | `web/src/ui/Trame.svelte` | `web/vitest.config.ts` | lu en entier |
| T01 | 24 | 9050 | `deploy/essais/Dockerfile` | `engine/core/tests/titre.rs` | lu en entier |
| T02 | 10 | 8836 | `engine/core/tests/vectors.rs` | `engine/salon/tests/reprise_conversation.rs` | lu en entier |
| T03 | 29 | 8902 | `engine/salon/tests/robustesse.rs` | `server/internal/adminui/adminui_test.go` | lu en entier |
| T04 | 29 | 8264 | `server/internal/adminui/comptes_test.go` | `server/internal/api/gros_corps_test.go` | lu en entier |
| T05 | 36 | 7651 | `server/internal/api/handlers_watch_test.go` | `server/internal/api/salon_test.go` | lu en entier |
| T06 | 40 | 9533 | `server/internal/api/salon_ws_test.go` | `server/internal/compte/vecteurs_v3_test.go` | lu en entier |
| T07 | 42 | 9371 | `server/internal/compte/webauthn_test.go` | `server/internal/salon/audit_test.go` | lu en entier |
| T08 | 21 | 9816 | `server/internal/salon/budget_compte_test.go` | `server/internal/salon/pieces_reprise_test.go` | lu en entier |
| T09 | 41 | 9668 | `server/internal/salon/pieces_test.go` | `server/internal/share/report_test.go` | lu en entier |
| T10 | 29 | 7365 | `server/internal/share/reprise_test.go` | `web/e2e/old-share.test.ts` | lu en entier |
| T11 | 27 | 6084 | `web/e2e/salon-client.ts` | `web/scripts/verify-site.test.ts` | lu en entier |
| T12 | 39 | 5876 | `web/src/account/api.test.ts` | `web/src/captcha/search.test.ts` | lu en entier |
| T13 | 30 | 6427 | `web/src/contacts/contacts.test.ts` | `web/src/flows/kinds.test.ts` | lu en entier |
| T14 | 33 | 6518 | `web/src/flows/options.test.ts` | `web/src/messagerie/conversations.test.ts` | lu en entier |
| T15 | 27 | 6026 | `web/src/messagerie/etat.test.ts` | `web/src/routes/pages/content-version.test.ts` | lu en entier |
| T16 | 27 | 5883 | `web/src/routes/pages/content.test.ts` | `web/src/salon/engine.test.ts` | lu en entier |
| T17 | 35 | 5913 | `web/src/salon/entree-libre.test.ts` | `web/src/transfer/budget.test.ts` | lu en entier |
| T18 | 35 | 6563 | `web/src/transfer/client.test.ts` | `web/src/ui/limits-copy-changed.test.ts` | lu en entier |
| T19 | 42 | 5664 | `web/src/ui/limits-copy.test.ts` | `web/ui-e2e/close.spec.ts` | lu en entier |
| T20 | 30 | 5602 | `web/ui-e2e/compose.spec.ts` | `web/ui-e2e/icons-demo.spec.ts` | lu en entier |
| T21 | 34 | 5393 | `web/ui-e2e/inscription-helpers.ts` | `web/ui-e2e/salon-micro.spec.ts` | lu en entier |
| T22 | 28 | 5188 | `web/ui-e2e/salon-moteur.spec.ts` | `web/ui-e2e/verifier.spec.ts` | lu en entier |
| T23 | 3 | 318 | `web/ui-e2e/verrou.spec.ts` | `web/ui-e2e/voice.spec.ts` | lu en entier |

Les 55 lots sont lus en entier : aucun défaut critique. Les corrections sont faites par part (serveur, déploiement, moteur,
compte et stockage, écrans), chacune avec ses tests, puis réunies ici.

## Corrigé pendant la relecture

- Salon : à partir de 17 personnes, plus personne ne pouvait entrer ni être exclu (borne à 16 dans le pont du moteur).

## Mises à jour disponibles, à faire après relecture des notes de version

- Site, fait le 24 décembre : Svelte 5.61.1, svelte-check 4.8.1, Vite 8.4.4, Playwright 1.66.0, types Node 26.6.12, polices
  JetBrains Mono et Mona Sans 5.3.1 (fichiers servis inchangés).
- Site, reste à faire : Svelte 5.63.0, Vite 8.4.5 et 8.4.6, module Svelte de Vite 7.4.0 (moins de 7 jours
  le 25 décembre, délai de `.github/dependabot.yml` ; Playwright 1.66.1 fait le 25) ; TypeScript 7.1.2 (notre code passe `tsc --noEmit`, notes de version
  pas encore lues).
- Serveur : websocket 1.8.17, x/sys 0.51.0, sqlite 1.64.0.
- Moteur Rust : vu le 25 décembre (`docs/suivi/2026-12-25-tri-dependabot.md`), rien de monté sans revue.
