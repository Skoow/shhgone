# Salon à entrée libre — plan de réalisation (9 décembre 2026)

Conception : `docs/conception/specs/2026-12-08-salon-entree-libre-design.md` (validée le 9 décembre :
Q1, Q2, Q3 oui). Ordre de la migration de la conception (§11). Chaque tâche : test d'abord, puis code,
puis tests verts, puis commit signé.

## 0. Mesures (§11 point 1) — faites

- Description à 20 membres : GroupInfo de 53 700 o au pire (20 renouvellements), carnet ≤ 3,3 Ko,
  place utile 65 492 o : tient.
- Module du salon : 467 877 o → 479 743 o (brotli) avec le seul chemin d'external commit et HPKE.
  Plafond retiré par le propriétaire (D42-112, commit à part).

## 1. Moteur (`engine/salon`)

1. Clés : `K_desc` = HKDF(`K_salon`, « shhdrop/v4/salon/description ») dans `ClesSalon`.
2. `description.rs` : scellement et ouverture de la description (65 536 o, XChaCha20-Poly1305, AD =
   étiquette ‖ `tag_salon` ‖ `R_d`), carnet binaire ; clé de retour (graine → `derive_hpke_keypair`,
   X-Wing) et son énoncé signé ; colis (HPKE base vers la clé de retour, signé par la clé de rôle,
   1 236 o) ; ouverture du colis (signature de rôle, `n`).
3. Groupe v4 : `0xF5A2` dans `RequiredCapabilities` et dans les capacités de chaque feuille ;
   formes du contexte (nom ou non, v3 ou v4), renommage qui garde v4.
4. `Salon::description` (GroupInfo + arbre + `ExternalPub`, carnet filtré, `R_d` = dernier rang vu ;
   refusée si une rotation annoncée n'est pas encore adoptée).
5. Entrée par external commit (`entrer_par_description`) : contrôles du Welcome repris (identifiant,
   créateur, annonces, clé de rôle), groupe provisoire jusqu'à l'écho ; premier Commit de l'époque
   gagne ; `EntreePerdue` sinon ; politique revérifiée à l'écho ; file rejouée.
6. Réception d'un external commit par un membre (`PublicMessage` seulement s'il est un Commit de
   `NewMemberCommit` dans un groupe v4, AD = drapeaux) ; politique `verifier_externe` (§7.5).
7. Retour et rotation : `cle_retour_signee`, `colis` (créateur), `adopter_rotation` (membre :
   colis ouvert, nouvelles clés, salon neuf en attente d'entrer, même identité).
8. Tests : `groupe.rs`, `redteam.rs`, `croise.rs` (liste §10 de la conception).

## 2. Vecteurs communs

Sections `description`, `retour`, `colis` dans `engine/vectors/salon-v3.json`, rejouées par
`engine/salon/tests/vecteurs.rs` et `web/src/salon/engine.test.ts`.

## 3. Liaison wasm (`engine/salon-wasm`) et `web/src/salon/engine.ts`

## 4. Serveur (`server/`)

Routes `PUT/GET /api/rooms/description`, `PUT /api/rooms/return-key`, `GET /api/rooms/return-keys`,
`GET /api/rooms/parcel`, `exclude` étendu (description et colis, tout ou rien) ; enregistrement
`0x12` ; plancher des trames d'un jeton neuf = max(`R_d`, départ, rang de la dernière rotation) ;
règle du plus grand `R_d` (et au-delà du dernier `0x09`) ; stockage chiffré, effacé à la fin ;
persistance (reprise). `go test ./... -race`.

## 5. Site (`web/`)

Client : création (dépôt puis « Salon prêt »), entrée par la description, dépôt après chaque Commit
gagnant, clé de retour publiée, rotation par colis (trames retenues de `0x09` au colis), `0x12`,
renouvellement sans refondation. Coffre : `graineRetour` dans le retour, `mdp` dans l'entrée
`salon` ; « Salons » : mot de passe masqué, Afficher, Copier, mis à jour après exclusion. Textes FR
et EN. vitest, `npm run check`.

## 6. Essais navigateur (Playwright, `pw-rapide.config.ts`)

Test bloquant « le serveur ne voit rien » étendu (`web/e2e/salon-sees-nothing.test.ts`) ;
`web/ui-e2e/salon-entree-libre.spec.ts` : invité qui entre créateur hors ligne ; page fermée puis
retour (invité sans compte avec le lien et le mot de passe, créatrice depuis « Salons »), même
place, personne d'autre en ligne (demande du coordinateur, 9 décembre) ; exclusion, l'exclu refusé
avec l'ancien lien et l'ancien mot de passe, un membre restant hors ligne pendant l'exclusion qui
continue sans rien faire, nouveau mot de passe masqué dans « Salons ».

Trouvé par ces essais et corrigé (9 décembre) : (a) le pseudonyme donné à l'entrée (créatrice au
clic « Entrer », invité après sa place prise) n'entrait jamais dans la description, faute d'une
nouvelle époque : le serveur remplace maintenant une description de même `R_d`, redéposée quand
notre profil signé est accepté (à faire confirmer, change « à égalité, le premier » de §7.3) ;
(b) un membre revenu sans état après une rotation attendait sans fin une description illisible :
il reçoit « L'invitation de ce salon a changé ».

## 7. Registre et conceptions

Ligne D42-113 au registre ; conception salon v3 annotée là où elle est remplacée (§14.7,
exigence 22, §18.2) ; conception de l'entrée libre annotée (§7.3, §7.6).

## 7 bis. Lot suivant : effacement après lecture côté expéditeur (demande du coordinateur, 9 décembre)

Après la mise sur `main` de l'entrée libre. Compte à rebours de l'expéditeur seulement quand tous
les lecteurs attendus (présents à l'envoi) ont vu le message, à partir de l'heure locale de
réception du dernier « vu » ; plafond 24 h ; un lecteur parti ou exclu n'est plus attendu ; tous
les genres de message ; rechargement : jamais d'échéance prolongée. Tests, vecteurs si le contrat
de `etatEffacement` change, v3 §5 et documentation des apps.

## 8. Revue de sécurité du travail
