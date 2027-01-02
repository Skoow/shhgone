# « Nous contacter » : écrire à l'équipe depuis l'app

Remplace l'adresse e-mail dans l'app. Le serveur transporte, ne lit rien.

## 1. Le dossier

- Une personne connectée envoie **un message** ; le suivant attend **notre réponse**. Un seul dossier ouvert par compte.
- Le numéro (`D-XXXX-XXXX`, 40 bits au hasard) se crée au premier message et suit tous les autres. Fermé, le message suivant ouvre un
  dossier neuf.
- L'app affiche : « En général 2 semaines à 1 mois, sans engagement ».
- Effacé 90 jours après notre dernière réponse ou la fermeture, 180 jours sans réponse, avec le compte, et jamais sauvegardé. Fermé, il s'efface
  aussi quand la personne en ouvre un autre. Le journal et la capture partent avec lui.

## 2. Ce que la personne envoie

Scellé sur son téléphone vers la clé de lecture du propriétaire, comme un signalement (HPKE, `MLKEM768X25519`, HKDF-SHA-384,
AES-256-GCM), contexte `shhgone/v1/texte/dossier`. Toujours 16 384 octets, quel que soit le contenu. Clair (15 248) :

| Octets | Contenu |
|---|---|
| 1 | version, 1 |
| 1 | motif : 1 un problème dans l'app, 2 mon compte, 3 mon abonnement, 4 mes données, 5 une idée, 6 autre |
| 1 216 | clé publique de réponse de la personne |
| 1 + n | nom de compte (n sur un octet, 64 au plus) |
| 2 + n | texte, UTF-8, 1 à 6 000 octets |
| 2 + n | journal (§3), 6 144 octets au plus ; 0 : pas joint |
| 1 | capture : 0 ou 1 |
| 36 | si capture : graine (32) et taille (4) du fichier, comme une photo de signalement |
| reste | zéros |

**Ce qui vient du compte, et rien d'autre** : le nom de compte, scellé. Il n'est pas vérifié : une app modifiée peut en écrire un autre.
Jamais la clé d'identité, les contacts, l'adresse IP ni l'e-mail.

**Clé de réponse** : tirée de la clé du compte par HKDF-SHA-256, contexte `shhgone/v1/dossier`, graine de 32 octets. Rien à garder : chaque
téléphone du compte la retrouve. Elle ne quitte le téléphone que scellée : le serveur ne peut donc pas fabriquer une réponse.

## 3. Le journal : liste fermée

Joint seulement si la personne l'allume, et montré en entier avant l'envoi. JSON, **ces champs et aucun autre**, dans cet
ordre, sans espace (une seule écriture est acceptée) :

| Champ | Forme |
|---|---|
| `v` | 1 |
| `app` | version de l'app, `1.4.0+123` : chiffres, points, `+` ; 24 caractères |
| `systeme` | `ios` ou `android` |
| `version` | version du système : chiffres et points ; 16 caractères |
| `modele` | modèle du téléphone, `iPhone17,2` : lettres, chiffres, espace, `,` `.` `_` `(` `)` `-` ; 40 caractères |
| `lignes` | 100 au plus, chacune `{ t, c, e }` |
| `t` | heure de l'erreur, secondes, **à la minute** |
| `c` | code de l'erreur, d'une liste écrite dans le moteur : minuscules, chiffres et `_` ; 32 caractères |
| `e` | état : nombre de 0 à 999 |

Jamais : texte, nom, contact, groupe, adresse, clé, identifiant. Un code vient toujours d'une constante du programme, jamais d'un message
d'erreur reçu. Le programme du propriétaire refuse un journal qui porte un autre champ ou une autre forme, et le dit.

## 4. Routes de l'app (session, app attestée)

| Route | Corps | Réponse |
|---|---|---|
| `GET /api/support` | | `{}` sans dossier, ou `{ numero, etat, jour, reponses: [{ jour, scelle }] }` ; `etat` : `attend`, `repondu`, `ferme` |
| `POST /api/support` | `{ texte, capture }` | `{ numero, envoi? }`, la même si le même message est rejoué ; 409 `attend` ; 503 `busy` : trop de dossiers en attente |
| `PUT /api/reports/photos/0` | la capture, jeton `envoi`, comme une photo de signalement (16 morceaux) | |

**Réponse** : scellée vers la clé de la personne, contexte `shhgone/v1/reponse`, toujours 8 192 octets. Clair (7 056) : version (1) ‖ numéro
(5 octets) ‖ longueur (2) ‖ texte UTF-8, 6 000 octets au plus ‖ zéros. L'app vérifie le numéro. Les 10 dernières réponses sont rendues.
Rien ne prévient la personne : l'app demande quand elle s'ouvre et qu'un dossier attend, une fois par jour au plus.

Ouvert avec les signalements (`SHH_SIGNALEMENTS=1`), dont il partage la clé. Vecteurs communs : `engine/vectors/dossier-v1.json`.

## 5. Panneau

La file (numéro, jour, état), le plus ancien d'abord. Ouvrir un dossier demande la clé de lecture, comme un signalement : motif, nom de
compte, texte, journal, capture redessinée. Répondre, répondre et fermer, ou fermer. La réponse se scelle sur l'ordinateur du
propriétaire, une fois pour la personne, une fois pour lui (il la relit dans le dossier). Le serveur ne voit ni l'une ni l'autre.

## 6. Ce que le serveur apprend

| Donnée | Ce qu'elle dit |
|---|---|
| Compte, numéro, jour et état du dossier | que ce compte nous a écrit, et quand on a répondu. Il le faut pour lui rendre la réponse |
| Messages et réponses scellés | leur nombre ; ni motif, ni longueur |
| Une capture jointe, ou non | oui ou non |

## 7. App modifiée

| Elle essaie | Ce qui l'arrête |
|---|---|
| Envoyer en rafale | un message par réponse, tenu par la base dans la transaction ; 5 000 dossiers en attente au plus en tout |
| Lire ou écrire le dossier d'un autre | la session désigne le compte ; aucun numéro n'est lu |
| Remplir le disque de captures | une par message, taille fixe ; les captures laissent la moitié de la place aux photos des signalements |
| Une capture ou un texte fait pour planter le lecteur | mêmes bornes que les signalements : image redessinée, texte nettoyé |
| Mettre dans le journal ce qu'elle veut | refusé par le programme du propriétaire ; affiché en texte |
| Se faire passer pour un autre nom de compte | **non empêché** : le nom est déclaré. Ne jamais agir sur un compte d'après ce seul nom |

Serveur pris par un pirate : il ne lit aucun message, mais connaît la clé publique du propriétaire. Il peut remplacer un message par un des siens et
recevoir la réponse à ce faux message. Ne jamais écrire dans une réponse ce que la personne n'a pas elle-même écrit.

Un compte banni n'a plus de session : il n'écrit plus par là.
