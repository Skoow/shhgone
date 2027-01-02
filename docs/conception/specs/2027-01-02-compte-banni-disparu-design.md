# Compte banni ou disparu : ce que l'app reçoit

## 1. Banni

Le bannissement ferme la session aussitôt. L'app l'apprend à la connexion suivante, après sa preuve (passkey ou clé de récupération).

| Champ | App | Site | Panneau |
|---|---|---|---|
| `banni`, motif (1 à 10) | oui | oui | oui |
| Numéro `B-…` | non | oui | oui |
| Nom du compte (coffre de profil) | non | non | recherche par nom exact seulement |
| Jour de l'effacement | oui, jamais affiché | oui | oui |
| Jeton pour marquer le téléphone (D42-208) | oui, jamais affiché | non | non |

Le jour de l'effacement ne sert qu'à une chose : tant que le bannissement peut être levé, l'app ne propose pas de tout effacer. Sans lui,
un bannissement levé au 5e jour aurait déjà coûté ses messages à la personne.

**App modifiée** : elle peut cacher la page, rien de plus. Le serveur ne lui donne ni session, ni laissez-passer, ni permis.

## 2. « Ce compte n'existe plus » : deux preuves, pas une de plus

Le serveur le dit au téléphone qui présente son ancien jeton de session, et seulement si une ligne `a_effacer` le prouve.

| Réponse à une route de session | Quand | Ce que fait l'app |
|---|---|---|
| 401 `supprime` | la personne a supprimé son compte, de l'app ou du site, ou l'échéance demandée est passée | efface tout, ici et chez les contacts |
| 401 `disparu` | compte effacé après 13 mois sans connexion | affiche « Ce compte n'existe plus » ; n'efface rien d'elle-même |

La ligne est écrite dans la transaction qui efface le compte : ni avant, ni sans elle. Elle ne garde que l'empreinte du jeton, et part quand
l'app acquitte (`signout`).

**Ce qui n'y mène jamais** :

| Cas | Réponse | Sens |
|---|---|---|
| Pas de réseau, délai dépassé | aucune | réessayer |
| Panne, base occupée, maintenance | 500, 503 | réessayer |
| Trop de demandes | 429 | attendre |
| Jeton périmé ou inconnu, session fermée | 401 `session` | se reconnecter |
| Téléphone remplacé ou déconnecté à distance | 401 `effacer` | tout effacer ici ; le compte existe |
| Connexion refusée à l'ancien téléphone | 401 `refus` | se reconnecter |
| Compte banni, puis effacé | 403 `banni` à la connexion | page « Compte banni » |
| Passkey retirée, signature fausse, compteur recopié, clé de récupération changée | 403 `identifiants` | connexion refusée, rien d'autre |
| Base rétablie d'une copie d'avant le compte, ou d'avant la passkey | 401 `session`, puis 403 `identifiants` | connexion refusée |
| Base rétablie d'une copie d'avant l'effacement | le compte est effacé de nouveau (README de `deploy/`, §12.5) : 403 `identifiants` | connexion refusée |
| Base perdue ou remplacée par une base vide | 401 `session`, puis 403 `identifiants` | connexion refusée |

Dans les trois derniers cas, le serveur ne sait pas : il ne l'affirme donc pas. **Défaut corrigé** : l'app lisait `identifiants` comme « ce
compte n'existe plus ». Une passkey retirée depuis un autre appareil suffisait.

Limite : un serveur piraté peut répondre `supprime` ou `disparu` à tort. Rien ne l'empêche ; `disparu` n'efface rien.

## 3. Textes qui contredisent « pas de contestation dans l'app »

À trancher par le propriétaire ; aucun n'est changé.

| Endroit | Ce qu'il dit |
|---|---|
| `web/src/i18n/fr.ts` et `en.ts`, `account.err.banni` et `account.err.banni.efface` | contester par e-mail avec le numéro (site, pas l'app) |
| `web/src/routes/pages/content.ts`, conditions, « Compte » | le banni « lit le motif, le numéro du bannissement et la date » ; contester par la page Contact ; 7 jours pour rendre le compte |
| `web/src/routes/pages/content.ts`, conditions, « Signalement et modération » | toute décision peut être contestée à l'adresse de la page Contact |
| `docs/juridique/app-conditions-projet.md` §9 | « en te connectant, tu lis le motif, le numéro […] et la date » ; contester à l'adresse e-mail |
| `docs/juridique/app-conditions-projet.md`, questions à l'avocat | « 7 jours pour contester avant l'effacement » |
| `web/src/routes/pages/content.test.ts` | vérifie que les conditions disent « contestable » |

Les textes du site restent vrais : le site donne encore numéro et date. Ceux de l'app ne le sont plus.

## 4. Règlement sur les services numériques (UE 2022/2065)

Le texte officiel n'était pas joignable d'ici : ce qui suit est à relire par l'avocat sur EUR-Lex. Le règlement vise ici ce qui est
**hébergé et public** (Moments publics, profil), pas les messages privés.

| Article | Petite entreprise | Ce qu'il demande | Effet ici |
|---|---|---|---|
| 12, point de contact | concernée | un moyen électronique, direct et rapide, pas seulement automatique, publié et facile à trouver | « Nous contacter » dans l'app ne suffit pas à un banni, qui n'a plus de session : **l'adresse reste sur le site** |
| 14, conditions | concernée | dire les restrictions possibles, comment elles se décident, et la procédure de réclamation s'il y en a une | les conditions gardent leurs paragraphes sur le bannissement |
| 17, motifs | concernée | pour un compte suspendu ou fermé à cause d'un contenu, si l'on a un moyen électronique de joindre la personne : nature et durée de la mesure, faits, règle enfreinte, usage ou non d'un automate, **voies de recours** | le motif seul ne suffit pas |
| 20, réclamation interne | **exemptée** (art. 19 : moins de 50 personnes et 10 M€ au plus) | six mois pour réclamer, réponse d'une personne | pas de contestation obligatoire dans l'app |

**Proposition** : la page de l'app garde « Compte banni » et le motif, plus un seul lien « Conditions ». La page du site dit ce que l'article 17
demande : durée, règle, décision prise par une personne, recours (nous écrire, le juge). Rien à contester dans l'app, et rien ne manque.
