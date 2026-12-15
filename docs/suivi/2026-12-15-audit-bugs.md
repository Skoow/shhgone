# Audit des bugs et de la cohérence — 15 décembre 2026

Audit en lecture seule, fait pendant qu'une autre session modifiait `web/src/messagerie`, `web/e2e` et
`engine/salon`. Les numéros de ligne sont ceux de l'arbre de travail au moment de l'audit (dont des
modifications non validées de `conversations.ts`) ; ils peuvent bouger un peu.

Recoupement : l'audit de sécurité du même jour (`docs/suivi/2026-12-15-audit-securite.md`, commit
`fea382b`) relève déjà le retour sans fin (son B7) et l'époque du point (son B1). Ici, M2 ajoute ce que ce
retour bloque (file de la boîte, mémoire, promesses), et B3 ne garde que ce qui manque là-bas.

Champ : messagerie étapes 1 et 2 (boîtes Go, moteur Rust, transport et conversations TypeScript),
vecteurs communs, CI. Chaque point a été vérifié en lisant le code.

## Tests lancés

- `cd server && go test ./...` : tout passe. `go test -race -count=3` sur `boites` et `annuaire` : tout passe.
- `cargo test -p shhdrop-salon --locked` (cible hors du dépôt) : tout passe.
- `npx vitest run src scripts` (Node 22.23.5) : 254 fichiers, 2 907 tests, tout passe. `src/messagerie` et
  `src/contacts` relancés 3 fois : 136 tests, toujours verts (aucun test instable vu).
- `go mod tidy -diff` : rien à changer.

## Ce qui a été vérifié et qui est cohérent

- Codes du protocole des boîtes (0x01 à 0x04, 0x81 à 0x86, refus 1 à 4), tailles (trame 4 140, abonnement
  56 octets, lots de 64, 1 024 abonnements, dépôt de 1 à 16 trames, `LimiteLecture` 66 300), ordre des champs :
  identiques dans `server/internal/boites/protocole.go`, `web/src/messagerie/transport.ts` et le faux serveur.
- Lecture de l'en-tête SHC4 : `t[4] > 1` (Rust `trame4.rs`) et `t[4]&^1 != 0` (Go `trame4.go`) refusent les
  mêmes octets ; le vecteur `shc4-v1.json` (couche « en-tete ») est rejoué en Go, en Rust et en TypeScript.
- `transport-v1.json` : étiquettes `shhgone/v1/boite/...` identiques en Rust, Go et dans le faux serveur ;
  rejoué des trois côtés.
- Point de reprise : 65 536 octets en Rust, Go et TypeScript ; codes `perime` et `not_found` identiques.
- Limites : 10 dépôts/s (rafale 30), 20 acquittements/s (rafale 600) côté Go et côté client.
- Codes de fermeture : 1000, 1001, 1011, 4003, 4006 identiques à ceux du salon ; 4007 propre aux boîtes.
- Noms d'erreurs du moteur utilisés par `conversations.ts` (`etat_illisible`, `entree_perdue`,
  `commit_en_cours`, `point_invalide`…) : tous présents dans `engine/salon/src/error.rs`.

## Constats

### Critique

Aucun.

### Haute

Aucun.

### Moyenne

**M1. Une purge pendant le rattrapage fait sauter des trames sans aucun signal `0x86`.**
- Endroit : `server/internal/boites/connexion.go` l. 320-358 (`abonner`, seul endroit qui compare le curseur
  au `trou`) et l. 458 (`rattraper`) ; `server/internal/boites/purge.go` (`Purger`).
- Problème : le `trou` n'est comparé qu'une fois, à l'abonnement. Si la purge de minuit efface des trames
  pendant qu'un abonnement est en rattrapage (lots de 8 lus l'un après l'autre), `Lire(a.boite, a.curseur, 8)`
  saute simplement les rangs effacés. Le client reçoit les rangs suivants, les traite et les acquitte. Son
  curseur passe alors au-dessus du `trou`, et la connexion suivante n'envoie plus jamais `0x86`. Si un Commit
  a été sauté, la conversation est cassée sans retour par le point : les messages suivants sont refusés par le
  moteur et `conversations.ts` n'avance que le curseur (`curseurSeul`). Rare (il faut une trame d'environ
  30 jours rattrapée à minuit UTC), mais la perte est silencieuse et définitive.
- Correction : dans `rattraper`, si la première trame lue n'a pas le rang `a.curseur + 1` (les rangs sont
  consécutifs, et seule la purge peut faire un trou au-dessus du curseur du lecteur), envoyer `0x86` avant le
  lot. Ou relire `b.trou` sous le verrou de la tranche et comparer. Ajouter un test Go : purge entre deux lots
  d'un rattrapage, `0x86` attendu.

**M2. Un retour par le point qui ne trouve jamais de point bloque la boîte pour toujours, sans rien dire.**
(Boucle sans fin déjà notée par l'audit de sécurité, B7 ; ce qui suit ajoute ses effets.)
- Endroit : `web/src/messagerie/conversations.ts` l. 313-340 (`retour` : boucle sans fin, attente doublée
  jusqu'à 1 h, `lirePoint(...).catch(() => null)`) ; l. 457-466 (`signaler`, cas `trou`, attendu dans `seq`) ;
  `web/src/messagerie/transport.ts` l. 194, 202 et 249 (`pomper` attend `d.signaler` ; `recu` continue de
  remplir `b.file`).
- Problème : la boucle ne s'arrête que si la messagerie se ferme. Elle ne finit jamais si le point manque
  pour toujours : boîte effacée (395 jours sans dépôt ; `messagerie.db` n'est jamais sauvegardée, donc une
  perte du disque efface toutes les boîtes), point refusé par le moteur sans Commit plus récent de l'autre,
  ou point bloqué par une époque énorme (voir B3). Pendant ce temps :
  - toute opération de cette conversation (`ecrire`, `aJour`, `recevoir`) attend dans `seq` : la promesse
    d'`ecrire` ne se résout jamais ;
  - pour un `trou`, le transport attend `signaler` : les trames de cette boîte s'empilent en mémoire sans
    limite dans `b.file` ;
  - une requête `/api/boxes/point/read` part chaque heure, pour toujours.
- Correction : borner le retour (par exemple 24 h ou un nombre d'essais), puis écrire un état « conversation
  perdue » visible (remise `refuse_boite` ou statut propre), libérer `seq` et vider `b.file`. Distinguer
  « boîte inconnue » (404 de `lirePoint` et `0x84`) de « pas encore de point ». Ajouter un test : point absent
  pour toujours, `ecrire` doit finir par une erreur nommée.

**M3. Le site est testé en local sous Node 22 et dans la CI sous Node 26.**
- Endroit : `web/.node-version` (26.13.1, lu par tous les jobs de `.github/workflows/ci.yml`) ;
  `web/package.json` (`"engines": { "node": ">=22.2.0" }`, `@types/node` 26.6.10) ; Node local : 22.23.5.
- Problème : les deux versions ne voient pas le même environnement (par exemple `navigator.locks` existe sous
  Node 26 et pas sous Node 22). Le commit `5f1ad42` a déjà dû corriger un test de `messagerie/etat.test.ts`
  qui dépendait de la version. Un test peut donc passer en local et échouer dans la CI, ou l'inverse. Aucune
  des deux versions n'est testée aux deux endroits. `engines` annonce 22.2 sans que rien ne le vérifie.
- Correction : installer Node 26.13.1 sur la machine de développement (même fichier `.node-version`), et
  monter `engines` à `>=26`. Sinon, ajouter au job `web` une matrice Node 22 et 26 pour `npm test`.

### Basse

**B1. Un acquittement au-delà du dernier rang ferme la connexion en 4003, et le client reboucle sans fin.**
- Endroit : `server/internal/boites/boites.go` l. 310 (`rang > dernier` → `ErrRequete`), `connexion.go`
  (`traiter`, `DemLu` → 4003) ; `web/src/messagerie/transport.ts` l. 144 (`onclose` ignore le code) et le
  cas `A_JOUR` (acquitte `b.curseur`, le curseur gardé).
- Problème : si le curseur gardé dépasse le dernier rang du serveur (boîte effacée puis recréée, cas que
  `connexion.go` prévoit : « rangs repartis de 1 »), le client acquitte ce curseur après `0x85`, le serveur
  ferme en 4003, et le client se reconnecte, réabonne et renvoie le même acquittement, une fois par minute,
  pour toujours. Aujourd'hui le client ne recrée jamais une boîte du même `S_conv` (`retour` crée sans jeton),
  donc le cas est théorique ; mais aucune fermeture n'est jamais signalée.
- Correction : côté serveur, traiter un acquittement au-delà du dernier rang comme un acquittement du dernier
  rang (ou l'ignorer) plutôt que fermer ; côté client, signaler une fermeture 4003 ou 4007 au lieu de la
  traiter comme une coupure.

**B2. `insister` rappelle la requête une fois de plus après la fermeture de la messagerie.**
- Endroit : `web/src/messagerie/conversations.ts` l. 210-219.
- Problème : `statut` est lu dans le `catch`, avant `dormir`. `arreter` réveille `dormir` tout de suite ; la
  boucle rappelle alors `f()` sans relire `statut`. Pour `creer`, cela dépense un jeton `demande` et fait une
  requête après « Se déconnecter ».
- Correction : après `await dormir(attente)`, `if (statut !== "ouverte") throw new Error(statut);`.

**B3. Époque du point : la phrase du plan est fausse.** (Le reste est déjà dans l'audit de sécurité, B1.)
- Endroit : `docs/superpowers/plans/2026-12-15-messagerie-etape2-transport.md` l. 84-86.
- Problème : le plan dit qu'une époque 2^64 − 1 posée par un membre est « sans effet à deux (seul l'autre le
  pourrait, contre lui-même) ». C'est faux : le point bloqué empêche aussi **notre** retour (`lirePoint`
  refuse l'époque au-delà de 2^53, `retour` boucle : M2). L'autre membre peut donc rendre notre retour
  impossible.
- Correction : corriger la phrase avec la correction de l'audit de sécurité (B1 : époque lue dans le point).

**B4. Une conversation ajoutée après `fermer()` n'est jamais libérée (secret resté en mémoire wasm).**
- Endroit : `web/src/messagerie/conversations.ts` l. 375 (`retour`), l. 553 (`creer`), l. 567 (`rejoindre`) ;
  `fermer()` vide `convs` une seule fois.
- Problème : ces fonctions font `convs.set(boite, c)` après un `await`. Si `fermer()` passe pendant cet
  `await`, `c` est rangée dans une table déjà vidée et n'est jamais libérée : son état MLS (avec `S_conv`)
  reste dans la mémoire du module jusqu'au déchargement de la page, contre la règle « `free()` efface
  l'état ».
- Correction : après l'`await`, si `statut !== "ouverte"`, `c.free()` et sortir au lieu de la ranger.

**B5. Le faux serveur des tests est plus permissif que le vrai.**
- Endroit : `web/src/messagerie/faux-boites.test-helper.ts` l. 199-203 (`0x03`) et le dépôt (`depots` gardés
  pour toujours).
- Problème : il accepte un acquittement au-delà du dernier rang (le vrai ferme en 4003, B1), n'efface jamais
  les trames lues par tous les lecteurs, et reconnaît un dépôt rejoué pour toujours (le vrai seulement tant
  que sa dernière trame est gardée). Les tests de `transport.test.ts` et `conversations.test.ts` ne peuvent
  donc pas voir B1 ni un dépôt rejoué après effacement.
- Correction : reproduire les trois règles de `boites.go` (`Acquitter`, `effacerLus`, idempotence liée à la
  dernière trame) dans le faux serveur.

**B6. Test vide : « abonner deux fois la même boîte ».**
- Endroit : `web/src/messagerie/transport.test.ts` l. 462-468 ; `transport.ts` (`abonner`, `abonnerSur`).
- Problème : le test rappelle `abonner` avec la même lecture et le même `depuis` ; `abonner` sort tout de
  suite sur l'égalité. Le test passerait sans le filtre `b.abonnee !== gen` d'`abonnerSur`, qu'aucun chemin
  n'atteint d'ailleurs (un changement de lecture ou de `depuis` ouvre une connexion neuve).
- Correction : retirer le filtre s'il ne sert à rien, ou écrire le test qui l'atteint (abonner pendant
  l'ouverture, puis `onopen`).

**B7. Code mort.**
- `web/src/messagerie/transport.ts` l. 341 : `Transport.lu` n'est appelé nulle part (ni code ni tests) ;
  l'acquittement se fait dans `traiter`.
- `server/internal/boites/boites.go` l. 257 : `Service.Abonner` (exporté) n'est appelé que par les tests ; la
  connexion utilise `abonner`.
- `web/src/contacts/moteur.ts` l. 158 et `engine/salon-wasm/src/lib.rs` (`Conversation.recevoir`) : non
  utilisés en production. C'est aussi une entrée qui évite `controle` (la cohérence entre l'en-tête SHC4 et le
  contenu), faite seulement par `recevoirTrame`.
- Correction : les retirer (ou garder `Service.Abonner` en fonction de test non exportée).

**B8. La conception dit autre chose que le code sur la boîte (§7).**
- Endroit : `docs/conception/specs/2026-12-14-messagerie-design.md` §7 l. 139 et 145-148 : la boîte est dite
  « tirée du groupe MLS (exporteur MLS) » et le serveur ne tiendrait « que le nombre de lecteurs, pas leur
  identité », posé par une requête signée à chaque Commit. Le code tire la boîte de `S_conv` (HKDF, comme le
  dit le §5 de la même spécification) et garde une empreinte et un curseur par lecteur, remplacés d'un bloc
  par `POST /api/boxes`. Correction : aligner le §7 sur le plan de l'étape 2 (décisions 3 et 4).

## Compte

Critique : 0 — Haute : 0 — Moyenne : 3 — Basse : 8.
