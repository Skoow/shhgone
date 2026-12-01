# Licence du code et marque Shhgone : document de décision

Rédigé le 1er décembre 2026. **Ce document n'est pas un avis juridique.** Il prépare une décision et la relecture par un avocat (section 7).

## 1. Le besoin et l'état du dépôt

Besoin : chacun peut lire, auditer et reconstruire le code (page « Vérifier cette version », empreintes signées par Sigstore). Personne ne peut relancer le site entier (moteur et interface) sous un autre nom.

État relevé dans le dépôt :

| Point | Constat |
|---|---|
| Licence | AGPL-3.0 (`LICENSE`, `engine/Cargo.toml` `AGPL-3.0-only`, `web/package.json`, `README.md`, `THIRD_PARTY_LICENSES.md`, conditions et mentions légales dans `web/src/routes/pages/content.ts`) |
| Auteurs (`git log --format='%an %ae'`) | 975 commits de Skoow (adresse anonyme GitHub), 21 commits de fusion signés « Claude » ; aucun autre contributeur |
| Publication | Dépôt public depuis le 4 novembre 2026, 0 fork visible, aucune Release ni étiquette `web-v*` ; dernier commit `f9a3858` |
| En-têtes de fichiers | Aucun en-tête `SPDX-License-Identifier` |

## 2. Les licences « source disponible »

Aucune n'est « open source » au sens de l'OSI. Lire le code ne demande aucune licence ; le reconstruire (copie) en demande une.

| Licence | Lire, reconstruire, vérifier | Usage personnel | Usage commercial | Service concurrent | Modifier et republier | Passage à une licence libre |
|---|---|---|---|---|---|---|
| PolyForm Strict 1.0.0 | Oui (usage non commercial) | Oui | Non | Non | Non | Non |
| PolyForm Noncommercial 1.0.0 | Oui (usage non commercial) | Oui | Non | Non | Oui, non commercial | Non |
| PolyForm Shield 1.0.0 | Oui | Oui | Oui, sauf concurrence | Non, même gratuit | Oui | Non |
| Business Source License 1.1 | Oui | Oui (hors production, sauf « Additional Use Grant ») | Selon l'« Additional Use Grant » rédigé par nous | Selon cette clause | Oui | Oui, à la « Change Date » (4 ans au plus), vers une licence compatible GPL |
| Functional Source License 1.1 (FSL) | Oui | Oui | Oui, sauf « Competing Use » | Non, s'il est commercial | Oui | Oui, automatiquement 2 ans après chaque version, vers Apache-2.0 (FSL-1.1-ALv2) ou MIT |
| Elastic License 2.0 | Oui | Oui | Oui | Non s'il s'agit d'un service hébergé du logiciel | Oui | Non |
| Commons Clause | Ajout à une licence libre : interdit de « vendre » le logiciel | Oui | Flou | Flou | Selon la licence de base | Non |

Remarques :

- **PolyForm Strict et Noncommercial** bloquent aussi les auditeurs payés et les entreprises ; Strict interdit de publier un correctif. Trop fermé.
- **Commons Clause** : rédaction floue ; ajoutée à l'AGPL, son article 7 permet de la retirer. À écarter.
- **BSL 1.1** : l'« Additional Use Grant » est à rédiger nous-mêmes, source d'incertitude.
- **Shield** est la seule qui interdit aussi un concurrent **gratuit**, sans passage au libre.

### Recommandation : FSL-1.1-ALv2

Raisons :

1. Elle vise exactement le besoin : « Competing Use » = mettre le logiciel à disposition d'autrui dans un produit ou service commercial qui le remplace, remplace un de nos produits existants qui l'utilise, ou offre des fonctions identiques ou très proches.
2. Elle autorise nommément l'usage interne, l'enseignement et la recherche non commerciaux, et les prestations de service (un auditeur payé peut travailler). Reconstruire et vérifier reste permis.
3. Texte standard, rien à rédiger.
4. Chaque version passe en Apache-2.0 deux ans après sa publication : si le projet s'arrête, le code devient libre. Une copie de deux ans de retard pèse peu face au service à jour.
5. Elle n'accorde aucun droit sur la marque.

Limite : un clone **non commercial** n'est pas une « Competing Use ». Pour fermer aussi ce cas, sans jamais de passage au libre, choisir **PolyForm Shield 1.0.0**.

### Texte à mettre dans le dépôt

`LICENSE.md` : le texte officiel complet de FSL-1.1-ALv2 (fsl.software ou SPDX), sans changement, avec la seule partie à remplir :

```
# Functional Source License, Version 1.1, ALv2 Future License

## Abbreviation

FSL-1.1-ALv2

## Notice

Copyright 2026 <nom du concédant>
```

En-tête de chaque fichier source (Rust, Go, TypeScript, Svelte, scripts) :

```
// SPDX-License-Identifier: FSL-1.1-ALv2
// Copyright 2026 <nom du concédant>
```

À adapter :

- **Nom du concédant** : « Skoow », le nom civil ou une future société. Un pseudonyme est admis, mais il faudra prouver qu'on est Skoow pour agir. Avocat.
- **Pas de « Change Date »** : la FSL la fixe à deux ans après chaque version.
- `license = "FSL-1.1-ALv2"` dans `engine/Cargo.toml` (5 crates en héritent) et `web/package.json`.
- Si Shield : texte officiel, ligne `Required Notice: Copyright 2026 <nom>`, en-tête `SPDX-License-Identifier: PolyForm-Shield-1.0.0`.

## 3. Ce que le changement ne peut pas faire

| Point | Conséquence |
|---|---|
| Versions déjà publiées | Tout commit jusqu'au dernier sous AGPL (aujourd'hui `f9a3858`) reste sous AGPL pour qui l'a obtenu. Une licence libre accordée ne se reprend pas. |
| Ce qu'un tiers peut faire avec ces versions | Les copier, modifier, et lancer un service concurrent, à condition de publier son code sous AGPL et de respecter les mentions. La marque reste interdite (section 4). |
| Réécrire l'historique, rendre le dépôt privé | Ne retire aucun droit, casse la vérification des versions passées. À ne pas faire. |
| Exposition réelle | 0 fork, aucune Release ; nombre de clones inconnu. Faible, pas nulle. |
| Conditions de GitHub | Tout utilisateur peut voir et forker un dépôt public sur GitHub, sans droit de déployer. |
| Idées, format | Non protégés : une réécriture indépendante reste possible. |

**Où appliquer** : au premier commit qui change `LICENSE`, juste après `f9a3858` (ou le dernier commit avant ce changement), avant toute Release. La version `web-v1.0.0` sera la première publiée sous FSL. Écrire la date et le commit de bascule dans le `README.md`.

**Droit de changer** : le propriétaire est seul auteur humain ; il peut changer la licence sans accord de tiers. Avant toute contribution extérieure, exiger un accord de contribution (CLA).

**Risque moyen, code écrit avec un assistant** : une grande part du code a été produite avec Claude (committer de 990 commits). En droit européen, seule une « création intellectuelle propre » humaine est protégée ; la licence pourrait être moins opposable sur les parties sans apport humain suffisant. Avocat. La marque n'est pas concernée.

### Dépendances tierces

Elles gardent leur licence. Relevé du 1er décembre 2026 :

| Famille | Fichier | Licences trouvées | Obstacle à une licence non libre ? |
|---|---|---|---|
| Rust (moteur, wasm) | `engine/Cargo.lock` (242 paquets, `cargo metadata`) | MIT, Apache-2.0, BSD-2/3, ISC, Zlib, Unlicense, Unicode-3.0 ; MPL-2.0 (`hpke-rs`, `hpke-rs-crypto`, `hpke-rs-rust-crypto`, `hpke-rs-libcrux`) ; `r-efi` « MIT OR Apache-2.0 OR LGPL-2.1-or-later » | Non. MPL-2.0 : copyleft par fichier, fichiers non modifiés, source à indiquer (déjà fait). `r-efi` : choisir MIT. Les seuls paquets AGPL sont les nôtres (`shhdrop-*`). |
| Go (serveur) | `server/go.mod` | BSD-3 (Go, `modernc.org/*`, `circl`, `go-webauthn`, `x/*`, `uuid`), MIT, ISC, Apache-2.0 (`go-tpm`) | Non. Aucune GPL ni AGPL. |
| Go (outil de déploiement) | `deploy/shhcheck/go.mod` | MIT (`pion/*`), BSD-3 | Non. |
| npm | `web/package-lock.json`, `web/tools/svelte-check/package-lock.json` | MIT, Apache-2.0, ISC, BSD, OFL-1.1 (polices) ; MPL-2.0 seulement en développement (`lightningcss`, `axe-core`) | Non. Aucune GPL. |

Obligations : garder mentions et textes de licence (`NOTICE` d'Apache, OFL). `THIRD_PARTY_LICENSES.md` le fait ; corriger son introduction (AGPL) et deux versions périmées (`modernc.org/sqlite` v1.62.0 noté contre v1.64.0 dans `go.mod`, `golang.org/x/crypto` v0.57.0 contre v0.59.0).

## 4. Marque

La marque protège le **signe** (« Shhgone », le logo) pour les produits et services désignés, sur le territoire choisi, contre un signe identique ou proche source de confusion. Elle ne protège **pas** le code ni l'interface, et n'empêche pas un clone sous un autre nom.

**Classes de Nice proposées** :

| Classe | Exemples de libellés |
|---|---|
| 9 | Logiciels et applications mobiles téléchargeables de messagerie et de partage de fichiers chiffrés |
| 38 | Messagerie électronique, transmission de fichiers, appels, salons de discussion en ligne |
| 42 | Logiciel en ligne non téléchargeable (SaaS), hébergement de données chiffrées, services de chiffrement |

**Coûts officiels (hors conseil)** :

| Office | 1 classe | Classes en plus | 3 classes (9, 38, 42) | Durée |
|---|---|---|---|---|
| INPI (France), en ligne | 190 € | 40 € chacune | **270 €** | 10 ans, renouvelable (290 € pour 1 classe) |
| EUIPO (Union européenne), en ligne | 850 € | 50 € la 2e, 150 € à partir de la 3e | **1 050 €** | 10 ans, renouvelable |

Le logo est un second dépôt (marque figurative), au même prix. Une marque de l'Union couvre déjà la France : déposer aux deux offices est inutile pour commencer.

**Délais (ordre de grandeur, à vérifier)** : INPI, publication au BOPI vers six semaines après le dépôt, puis deux mois d'opposition, soit environ cinq à six mois sans opposition. EUIPO, trois mois d'opposition après publication, environ quatre à six mois sans opposition.

**Recherche d'antériorité** : gratuite pour l'identique sur data.inpi.fr, TMview et eSearch de l'EUIPO ; chercher aussi les signes proches (« Shh… », « …gone ») ; l'INPI vend une recherche de similarités.

**Points à signaler** :

- **Moyen, nom** : code et spécification disent encore « Shhdrop » (binaire, crates, module Go). Déposer « Shhgone » et décider du sort de « Shhdrop ».
- **Moyen, vie privée** : nom et adresse du déposant sont publiés. Passer par un mandataire ou une société.
- **Faible, logo** : vérifier qu'il est une création du propriétaire.
- Marque non exploitée cinq ans : déchéance possible. « ® » après enregistrement seulement.

## 5. Ce que fait Signal

| Point | Signal |
|---|---|
| Licence du code | AGPL-3.0 pour les applications et `Signal-Server` |
| Ce qui empêche un clone | Rien dans la licence : un fork peut être relancé s'il publie son code |
| Marque | Nom, logo et icône protégés ; interdits dans le nom d'un autre produit, d'une société ou d'un domaine |
| Service | Les conditions d'utilisation encadrent l'accès aux serveurs ; en 2016 Signal a demandé au fork LibreSignal de ne pas utiliser son nom ni ses serveurs |

Signal protège sa **marque** et son **service**, pas son code. C'est l'autre option : AGPL plus marque, en acceptant un concurrent qui publie son code.

## 6. Plan d'action pour la version 1.0.0

1. Choisir : FSL-1.1-ALv2 (recommandé), PolyForm Shield, ou garder l'AGPL comme Signal.
2. Choisir le nom du concédant (pseudonyme, nom civil ou société). Avocat.
3. Lancer la recherche d'antériorité « Shhgone » (identique, puis similaire) en classes 9, 38, 42.
4. Déposer la marque verbale « Shhgone » à l'EUIPO (1 050 €) ou, à budget serré, à l'INPI (270 €). Logo ensuite si besoin.
5. Dans un seul commit, sans rien d'autre :
   - remplacer `LICENSE` par `LICENSE.md` (FSL) ;
   - mettre à jour `engine/Cargo.toml`, `web/package.json`, `README.md` (licence, date et commit de bascule, « versions jusqu'à `<commit>` : AGPL-3.0 ») ;
   - corriger `THIRD_PARTY_LICENSES.md` (introduction, deux versions) ;
   - ajouter les en-têtes SPDX, et un test qui échoue si un fichier source n'en a pas ;
   - corriger les textes devenus faux : « Open source sur GitHub » (clé `foot.source`, `web/src/i18n/fr.ts` et `en.ts`) devient « Code source sur GitHub » ; mentions AGPL de `content.ts` (4 endroits) ; promesse « code ouvert AGPL-3.0 » de la spécification d'interface. Dire « open source » d'un code sous FSL serait trompeur.
6. Ajouter `TRADEMARKS.md` : citer le nom est permis ; nommer un fork, un service ou un domaine ne l'est pas.
7. Ajouter un CLA avant toute contribution extérieure (`CONTRIBUTING.md`).
8. Faire relire les points de la section 7, puis publier `web-v1.0.0`.

## 7. À faire relire par un avocat

Ce document n'est pas un avis juridique. Relecture nécessaire avant la version 1.0.0 :

- validité et opposabilité de la FSL (texte anglais, droit américain présumé) en France, face à un concurrent européen ;
- titularité sous pseudonyme, et apport de droits à une future société ;
- protection du code produit avec un assistant d'IA ;
- libellés des classes et stratégie INPI ou EUIPO, recherche de similarités ;
- conditions d'utilisation du service : interdire l'usage des serveurs par des clients non officiels, si on le souhaite ;
- formulation « code source disponible » dans les pages publiques.

## Sources

- FSL-1.1-ALv2, SPDX : https://spdx.org/licenses/FSL-1.1-ALv2.html ; site : https://fsl.software/ ; Sentry : https://blog.sentry.io/introducing-the-functional-source-license-freedom-without-free-riding
- BSL 1.1, SPDX : https://spdx.org/licenses/BUSL-1.1.html ; FAQ MariaDB : https://mariadb.com/bsl-faq-adopting/
- PolyForm Shield 1.0.0 : https://scancode-licensedb.aboutcode.org/polyform-shield-1.0.0.html ; PolyForm Noncommercial : https://spdx.org/licenses/PolyForm-Noncommercial-1.0.0.html ; projet PolyForm : https://polyformproject.org/about
- Elastic License 2.0 : https://www.elastic.co/blog/elastic-license-v2 ; comparatif : https://github.blog/open-source/whats-up-with-these-new-not-open-source-licenses
- Tarifs INPI : https://www.inpi.fr/tarifs ; grille : https://www.inpi.fr/inpi-block/download-document?id=20516 ; opposition : https://www.inpi.fr/realiser-demarches/propriete-intellectuelle/sopposer-lenregistrement-dune-marque
- Tarifs EUIPO : https://www.tramatm.com/trademark-questions-and-answers/cost-of-trademark-registration/what-is-the-price-for-2-or-more-trademark-classes-in-the-eu ; règlement (UE) 2017/1001, annexe I : https://www.ippt.eu/legal-texts/eu-trade-mark-regulation-2017/annex-i
- Signal : https://raw.githubusercontent.com/signalapp/Signal-Server/main/README.md ; https://signal.org/brand/trademarks/ ; https://signal.org/brand ; conditions : https://signal.org/legal/

Limite : les sites de l'INPI, de l'EUIPO et fsl.software n'étaient pas joignables depuis la session de rédaction. Les montants viennent de recherches web recoupées (décembre 2026) ; les vérifier sur les grilles officielles avant de payer.
