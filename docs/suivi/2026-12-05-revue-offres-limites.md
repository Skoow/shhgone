# Revue des offres et des limites (5 décembre 2026)

**Décidé le 5 décembre 2026 (D42-104 du registre de la spécification ; annoncée sous le numéro D42-101).** Retenu : 4 Go gratuits par jour et par connexion au lieu de 3 partages (12 Go par réseau /48) ; part gratuite du stockage de 50 % (`SHH_GRATUIT_PART`, 503 `gratuit_sature` au-delà) ; comparatif à 5 lignes plus le prix (taille, durée, volume, salons ouverts à la fois, appels) et une phrase « Pour tous » (chiffrement, ouvertures, éléments, places et durée des salons) ; une seule durée de capture pour toutes les offres (vidéo 5 min, vocal 30 min). Restent ouverts : §4 (nom de l'offre gratuite) et le compteur de la page « Nouveau salon » (§5, point 5). Places : 20 pour toutes les offres (D42-102). Ce qui suit est la base de travail d'avant la décision.

Base de travail pour la revue avec le propriétaire. Chaque ligne était une proposition à valider ou refuser. Valeurs lues dans `web/src/limits.ts` et le serveur (les deux sont comparés par `limits.test.ts`).

## 1. Toutes les limites aujourd'hui

| Limite | Gratuit | Plus | Pro | Utile pour l'offre ? | Utile pour le serveur ? | Proposition |
|---|---|---|---|---|---|---|
| Taille par partage | 2 Go | 10 Go | 20 Go | Oui, c'est l'avantage le plus parlant | Oui (disque) | Garder, en texte |
| Durée d'un partage | 24 h | 3 jours | 7 jours | Oui | Oui (temps d'occupation du disque) | Garder, en texte |
| Quantité | 3 partages par jour | 100 Go par mois | 300 Go par mois | Oui | Oui (disque, bande passante, abus) | Garder ; **seule limite qui se consomme côté partages** : compteur |
| Ouvertures au plus | 10 | 10 | 10 | Non : identique partout depuis D42-90 | Faible | **Retirer du comparatif** ; reste un réglage du partage |
| Éléments par partage | 200 | 200 | 200 | Non : identique partout | Faible | Ne pas afficher comme avantage |
| Envois en préparation à la fois | 2 | 2 | 2 | Non | Oui (anti-abus) | Jamais affiché, sauf message quand on l'atteint |
| Mots de passe faux | 5 | 5 | 5 | Non (sécurité) | Oui | Page Sécurité seulement |
| Plafond réseau (gratuit) | 10 partages par jour et par réseau | — | — | Non | Oui (anti-abus) | Jamais affiché, sauf refus |
| Salons ouverts à la fois | 1 | 5 | 10 | Oui | Moyen (mémoire, sauvegarde chiffrée) | Garder ; **se consomme** : compteur |
| Places par salon | 4 | 10 | 10 | Oui pour Gratuit ↔ payant | Moyen | **Plus = Pro** : Pro n'apporte rien ici. Soit Plus 6 et Pro 10, soit accepter l'égalité et ne plus l'écrire comme différence |
| Durée d'un salon | 24 h | 24 h + nouvelle durée | 24 h + nouvelle durée | Oui (la nouvelle durée) | Faible | Garder, en texte |
| Appels | 2 min, puis 30 min d'attente | Sans limite | Sans limite | Oui | Seulement les appels relayés (voir §3) | Garder, en texte |
| Capture vidéo et vocal | 5 min et 30 min (pour tous aujourd'hui) | (15 min et 2 h prévus) | (30 min et 2 h prévus) | Faible : limite de l'appareil (mémoire), pas du serveur | Non | **Une seule limite pour tous**, ne pas en faire un avantage |
| Chiffrement | Identique | Identique | Identique | Rassurant, pas un avantage | — | Une phrase sous le comparatif plutôt qu'une ligne du tableau |

## 2. Affichage uniforme (proposition)

Deux familles, et une seule façon de montrer chacune :

1. **Ce qui se consomme**, toujours en **compteur** (cadran), et seulement **au moment de créer** : page d'envoi (partages du jour ou Go du mois) et page « Nouveau salon » (salons ouverts). Et dans Paramètres → Mes capacités, qui les regroupe. Plus de compteur sur les listes Partages et Salons (Partages : fait le 5 décembre ; Salons : à valider).
2. **Ce que permet l'offre** (taille, durée, places, appels), toujours **en texte** (pastilles ou lignes), jamais en compteur.

Une limite qui ne change pas d'une offre à l'autre ne s'affiche pas comme une différence.

## 3. Ce que coûtent les appels au serveur

- Appel direct entre appareils (le cas courant) : rien ne passe par le serveur, à part la mise en relation.
- Appel relayé par TURN (quand les réseaux bloquent le direct, souvent 10 à 20 % des cas) : le média passe par le serveur, chiffré de bout en bout. Environ 50 kbit/s par personne en audio, 0,5 à 2,5 Mbit/s en vidéo.
- Garde-fou déjà en place : 60 relais à la fois, 2,5 Mbit/s chacun, soit 150 Mbit/s au plus.
- Les appels gratuits limités à 2 min suffisent à protéger le serveur ; la limite des offres payantes n'est pas un besoin du serveur.

## 4. Nom de l'offre gratuite

Aujourd'hui, la carte s'appelle « Gratuit », avec « 0 € » dessous. Proposition : un nom comme Plus et Pro, avec « Gratuit » en ligne de prix. Pistes : **Essentiel** (recommandé : dit « l'indispensable », sans laisser entendre « moins bien »), Libre, Découverte.

## 5. Simplifications proposées, par ordre d'effet

1. Retirer « Ouvertures au plus » et « Éléments » du comparatif (identiques partout).
2. Remplacer la ligne « Chiffrement : identique » par une phrase.
3. Décider des places Plus et Pro (différencier ou ne plus en parler).
4. Une seule limite de capture pour tous.
5. Compteurs seulement au moment de créer (Salons : retirer le compteur de la liste, l'ajouter à « Nouveau salon »).
6. Nommer l'offre gratuite.
