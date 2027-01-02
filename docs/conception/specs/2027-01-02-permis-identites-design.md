# Permis d'identité : le serveur borne les identités sans les relier

Complète `2026-12-25-identites-design.md` §4. Un compte tient au plus, en plus de sa première identité, **une fixe et une jetable**
(D42-181). Ici, comment le serveur le fait respecter sans savoir quelles identités vont ensemble.

## 1. Règle

- **Exercice** : 28 jours, comptés en jours UTC depuis 1970, les mêmes pour tous. L'heure est celle du serveur : ni le fuseau ni
  l'horloge du téléphone ne comptent.
- **Permis** : jeton anonyme (Privacy Pass type 2, bibliothèque déjà en place), propre à un exercice et à une sorte (fixe, jetable). Le
  serveur en signe **un de chaque par compte et par exercice**, sans voir lesquels il signe.
- **Vivre** : une identité ajoutée vit pendant un exercice si elle l'a payé. Créer paie l'exercice en cours ; ensuite l'app paie le
  suivant, dès 7 jours avant son début.
- **S'endormir** : exercice non payé, l'identité est introuvable, ne reçoit plus de demande et ne s'écrit plus. Elle se réveille en
  payant **chaque exercice manqué**, dans l'ordre. Elle s'efface 430 jours après son dernier renouvellement de clé, comme avant.
- **Rendre** : une identité supprimée ou finie rend ses permis encore valables, contre des neufs, sans session. La place sert donc
  aussitôt à une autre.

**Pourquoi ça tient.** À tout instant, permis libres de l'exercice + identités vivantes ≤ 1 par sorte. Laisser dormir une identité
pour en créer une autre la condamne : le permis qui la réveillerait est celui que l'autre a pris.

« Une création par jour » (D42-140) reste : le jeton du jour est demandé en plus du permis.

## 2. Ce que les laissez-passer bornaient déjà

Six jetons par demi-heure : six connexions à la fois au plus pour un compte, et aucune une heure après un bannissement. Une identité
d'un compte banni ne reçoit donc plus rien en une heure. Mais rien ne bornait le nombre d'entrées dans l'annuaire, ni leur durée.

## 3. Routes

| Route | Corps | Réponse |
|---|---|---|
| `GET /api/identities/permits/keys?exercice=N` | sans session ; `N` absent : celui en cours | `{ v, exercice, courant, fixe, jetable }`, chacun `{ jour, spki, sig }` ; 400 hors des exercices payables |
| `POST /api/identities/permits` | session de l'app, attestée ; `{ exercice, fixe, jetable }` (deux `TokenRequest`) | `{ fixe, jetable }` (signatures) ; 409 `permis_pris` |
| `POST /api/identities` | `permis` en plus de `jeton` | comme avant |
| `POST /api/identities/renew` | sans session ; `{ s_boite, exercice, permis }` | `{ exercice }` : le dernier payé |
| `POST /api/identities/refund` | sans session ; `{ s_boite, exercice, demande }` | `{ signature }` ; 404 rien à rendre ; 409 `permis_pris` |

- `sig` : signature de la clé de l'annuaire, comme les autres jetons, sortes 7 (fixe) et 8 (jetable), `jour` : premier jour de
  l'exercice. L'app la vérifie avant de s'en servir.
- Exercices payables : les 16 passés, celui en cours, et le suivant pendant les 7 derniers jours.
- Identité endormie : 409 `endormie` sur l'écriture, les KeyPackages et la prolongation. Ce n'est **pas** 404 : elle n'est pas perdue.
- **Réponse perdue** : les mêmes demandes sont signées de nouveau, pour les deux derniers exercices demandés ; d'autres demandes, jamais.

## 4. Ce que fait l'app

1. Ranger les deux demandes et leurs états dans le **coffre privé avant** de les envoyer. Sans elles, l'exercice est perdu : un autre
   téléphone du compte doit pouvoir redemander les mêmes.
2. Demander les permis de chaque exercice, que la personne ait des identités ou non : la demande ne dit rien d'elles. Au retour d'une
   longue absence, demander tous les exercices manqués, dans l'ordre.
3. Payer pour chaque identité à un moment tiré au hasard, sur sa propre connexion, jamais juste après la demande du compte.
4. Après un réveil, réécrire l'entrée : les suggestions l'ont oubliée.
5. À la fin d'une jetable ou à une suppression : `delete`, puis `refund` pour l'exercice en cours, et le suivant s'il est payé.

## 5. Ce que le serveur garde et apprend

| Donnée | Où | Ce qu'elle dit |
|---|---|---|
| Dernier exercice demandé, empreintes des deux dernières demandes en blanc | ligne du compte | que l'app a été ouverte pendant cet exercice ; le mois du dernier usage le dit déjà. Rien des identités |
| Dernier exercice payé | ligne de l'identité | qu'elle a été tenue à jour pendant cet exercice |
| Permis à rendre : boîte, exercice, sorte | `permis_rendus` | qu'une identité a fini ; effacé avec l'exercice |
| Empreinte d'un permis dépensé | `annuaire_depenses` | rien ; effacée après 17 exercices |

Aucune valeur commune entre la ligne du compte et celle d'une identité. Le serveur en marche peut toujours rapprocher par l'heure et
l'adresse IP (§12 de la conception des identités) : ni mieux, ni pire.

**Sauvegarde** : ni les clés des permis, ni ce que les comptes ont demandé, ni les permis à rendre n'y sont. Une base rétablie signe donc de
nouveaux permis : pendant l'exercice en cours, un compte peut avoir une identité de chaque sorte en trop.

## 6. App modifiée : ce qu'elle peut encore

| Elle essaie | Ce qui l'arrête |
|---|---|
| Créer une identité par jour | pas de permis : refus |
| Supprimer, se faire rendre le permis, recréer | une création par jour, et une seule vivante : la règle normale |
| Se faire rendre deux fois, ou rendre sans supprimer | une signature par identité et par exercice ; rien tant qu'elle vit |
| Laisser dormir des identités et en changer | réveil impossible sans les permis manqués, déjà dépensés |
| Supprimer une identité bloquée pour repartir à neuf | permis non rendu tant que le blocage dure |
| Redemander des permis par un autre téléphone | mêmes demandes seulement |
| Garder réservés des pseudos d'identités endormies | **non empêché** : une par exercice et par sorte, inutilisables, 430 jours au plus |
| Garder une jetable au-delà de 14 jours | inchangé : le serveur compte |
| Ouvrir plusieurs comptes | **non empêché** ici : attestation de l'app et inscription |
| Dépasser ce que l'offre gratuite permet | **non empêché** : le serveur ne connaît pas encore l'abonnement |

**Compte banni** : plus de connexion en une heure ; plus de permis ; ses identités ajoutées s'endorment à la fin de l'exercice payé, 35
jours au plus, puis s'effacent. Un compte **supprimé** : pareil, si l'app ne les a pas supprimées elle-même.

**Téléphone éteint** : au plus tôt au changement d'exercice, l'identité devient introuvable ; ses discussions restent. Elle revient à
l'ouverture de l'app, jusqu'à 430 jours.

## 7. Voie écartée

Écrire le compte sur chaque identité serait plus court à coder et éteindrait tout à la seconde du bannissement. Mais la base, une
sauvegarde ou une saisie dirait alors que deux identités sont la même personne.

## 8. Essais

Une app modifiée pendant cent jours, qui prend et rejoue tout ce qu'elle peut (`TestJamaisPlusQuePermis`) ; réponses perdues ; téléphone
éteint un an ; permis de l'autre sorte ; double retour ; identité finie et effacée avant le retour ; blocage ; bannissement.
