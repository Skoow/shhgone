# Signalements et échelle des blocages : serveur et panneau

31 décembre 2026, d'après D42-167, D42-182 et D42-208. Codé côté serveur et dans le panneau, **fermé** : `SHH_SIGNALEMENTS=1` l'ouvre ;
sans lui, les routes répondent comme des routes inconnues et le panneau n'en parle pas. Le moteur sait signaler (§1 bis, §1 ter) ; l'app reste à faire (§8).

## 1. Ce qui passe sur le réseau

Étiquettes et signatures Ed25519 par la clé d'identité (`ik`), entiers gros-boutistes, jours depuis 1970 UTC. Vérification stricte : clé et
point `R` de petit ordre refusés, comme pour la clé de demandes.

| Énoncé | Octets signés |
|---|---|
| Attestation « on s'est parlé », signée par X, remise à Y | `shhgone/v1/parle` ‖ jour (u32) ‖ ik X ‖ ik Y |
| Signalement de X par Y | `shhgone/v1/signalement` ‖ jour ‖ ik X ‖ ik Y ‖ motif (u8) ‖ SHA-256(texte) |
| Lire son blocage | `shhgone/v1/limite` ‖ jour ‖ ik |
| Contester | `shhgone/v1/contestation` ‖ jour ‖ ik ‖ SHA-256(texte) |

Routes, sans session (`server/internal/api/handlers_signalements.go`) :

- `POST /api/reports` `{ jeton, vise, auteur, jour_parle, parle, jour, motif, texte, sig }` → `{}`. Jeton « signalement » (sorte 5), demandé avec
  les autres par `POST /api/directory/tokens`, 3 par jour.
- `POST /api/limited/read` `{ ik, jour, sig }` → `{}`, ou `{ niveau, motif, debut, fin, etat, contestation }`.
- `POST /api/limited/contest` `{ ik, jour, texte, sig }` → `{}` ; une fois par blocage (409 `deja_contestee`).

Le texte fait toujours 16 384 octets, scellés par l'app vers la clé du propriétaire : le serveur n'en vérifie que la taille. Motifs : 1 harcèlement ou
menaces, 2 arnaque, 3 se fait passer pour quelqu'un, 4 contenu sexuel non voulu, 5 danger pour un enfant, 6 autre.

## 1 bis. Remettre l'attestation (moteur, 1er janvier 2027)

- **Qui demande** la joint à sa demande scellée (clair en version 2). Qui reçoit la vérifie avec sa propre `ik` : absente ou fausse, la demande est
  jetée sans rien montrer. Une demande pas encore acceptée se signale donc aussi.
- **Qui accepte** la remet dans son premier message, qui **est** l'acceptation : sans elle, l'app de l'autre ne la compte pas. Ce message
  (`parle`) remplace l'ancien message de profil, dont le nom n'était lu par personne.
- Gardée avec le contact dans le coffre privé, elle suit la personne sur un nouveau téléphone et part avec le contact. Un signalement se fait
  donc **avant** de bloquer ou de quitter.
- Ce qu'elle prouve à qui la montre : X a signé, ce jour-là, qu'il parle à Y. Jamais ce qu'il a dit. L'IK signait déjà le certificat d'appareil que Y possède.
- Un membre d'un groupe qui n'est pas un contact n'en remet pas : il ne se signale pas (limite).

Vecteurs communs au moteur et au serveur : `engine/vectors/signalement-v1.json`.

## 1 ter. Signaler (moteur, 1er janvier 2027)

- **Qui** : un contact, ou une demande reçue pas encore acceptée, au nom de l'identité qui lui a parlé. Sans attestation : `JamaisParle`, rien ne part.
- **Jetons** : les trois du jour sont pris d'avance avec les autres, qu'ils servent ou non : l'émission, qui montre le compte,
  ne dit donc pas quel compte est derrière une identité ajoutée qui signale (le signalement, lui, montre l'identité, §6). Ils sont à un seul appareil : un second appareil du compte n'en a pas ce jour-là (limite).
- **Envoi** : sans session ni compte. Serveur fermé, ou trois déjà partis : `SansJeton`. Aucune réponse : à refaire avec un autre jeton ; le
  serveur ne garde qu'un signalement par couple.
- **Compte bloqué** (403 `limited`) : le moteur redemande ce qui reste permis, signaler, et au premier blocage créer une identité. Au deuxième, une identité
  demandée après un signalement du même jour répond `SansJeton`.

Essai face au vrai serveur : `signalement_face_au_serveur` (`engine/messagerie/tests/vrai_serveur.rs`), routes ouvertes pour lui seul ; l'essai
principal vérifie qu'elles sont fermées par défaut.

**Signaler et bloquer, signaler et refuser** : un seul évènement (`Signaler` avec `puis`), pour que la preuve ne parte pas avec le contact.

- Le signalement est gardé sur l'appareil, chiffré comme le reste, avant que rien ne s'efface : pour un contact, dans l'écriture même qui
  commence le blocage (app tuée : les deux, ou aucun) ; pour une demande reçue, dans une écriture faite avant la décision (app tuée entre
  les deux : le signalement part, la demande reste à trancher).
- Sans preuve, ou dix signalements déjà en attente : refusé d'emblée, rien n'est fait.
- Il part entre 1 et 5 min 22 s plus tard, au hasard : envoyé aussitôt, il tomberait au moment où la boîte se ferme, et le serveur relierait cette
  boîte aux deux identités. Réseau coupé, plus de jeton, serveur fermé : réessayé chaque heure, oublié après 7 jours.
- Geste raté : à refaire ; le signalement demandé part quand même, une seule fois.
- Limites : « Se déconnecter », ou supprimer l'identité, efface ce qui attend ; 22 Ko de plus dans l'enregistrement de l'appareil par signalement
  en attente ; `Signaler` seul part tout de suite, et se voit donc à côté d'un blocage fait juste après.

**Son propre blocage** : `LireLimite` et `Contester`, pour chaque identité, prouvés par sa clé, sans session. Le serveur garde une seule contestation
par blocage ; la clé d'une autre identité ne lit ni ne conteste rien. L'app lit quand une demande est refusée (403 `limited`) et à l'ouverture de
la page qui le montre : le moteur ne lit jamais seul. Le texte contesté doit être scellé comme celui d'un signalement (§9). Essai :
`blocage_face_au_serveur`.

## 2. Ce qui compte

Un signalement compte si : l'attestation est bonne ; `ik Y` est la **première identité** d'un compte de 30 jours ou plus ; c'est le premier de ce couple ;
ce compte en a moins de 10 comptés en 30 jours (au-delà : 429 `signalements`, jeton gardé). Sinon il est gardé, montré, jamais compté.

Écart à D42-208, pris par prudence : la décision faisait compter tout jeton d'un compte de 30 jours, par couple d'identités. Une seule
personne avec cinq identités ajoutées aurait alors compté cinq fois, et la limite de 10 en 30 jours ne peut pas se tenir avec des jetons du jour, anonymes.

## 3. L'échelle (D42-285, D42-287)

Dix personnes différentes en 30 jours. Un même jour en compte neuf au plus : une foule d'un seul jour ne bloque personne, il en faut une de plus un autre
jour. Constantes `seuil`, `parJour` et `fenetreJours` de `signalements.go`.

| Blocage | Durée | Refusé par le serveur | Dossier à traiter |
|---|---|---|---|
| 1er | 24 heures | jetons de recherche et de demande de contact | non |
| 2e | 3 jours | en plus : identité neuve, QR codes, liens (ceux posés s'effacent) | non |
| 3e | 7 jours | le même | non |
| 4e et suivants | 30 jours | le même | oui, « À décider » |

- Dossier et mail dans trois cas seulement : la personne conteste, le 4e blocage, un « Danger pour un enfant » dès le premier signalement (sans mesure
  avant la décision).
- Jamais de bannissement automatique. « Débloquer » remet l'échelle à zéro ; « Maintenir » laisse finir, « Bloquer » commence le blocage d'une alerte ;
  « Bannir » est le bannissement de toujours (D42-167), et compte dans ses 20 par heure.
- Pendant un blocage, les nouveaux signalements s'ajoutent sans le rallonger ; ils comptent pour le suivant s'ils ont moins de 30 jours. Une même personne
  ne compte jamais deux fois contre la même : chaque blocage demande dix personnes de plus.
- 90 jours après la fin du dernier : niveau zéro, tout est effacé.
- **Jamais coupés** : messages et appels avec les contacts, « Appeler à l'aide », signaler, lire et contester son blocage. Au 4e, l'essai face au vrai serveur
  échange des messages dans les deux sens.

**À tenir à l'ouverture des fonctions** : Moments publics (dès le 1er blocage), création et arrivée dans un groupe ou un canal (dès le 3e, D42-280). Ces
serveurs n'existent pas encore, ou sont fermés. Une boîte de groupe est anonyme : il faudra un jeton propre à ces gestes, refusé à ce niveau.

**Contournements connus.**

- Dix comptes de 30 jours ou plus, à qui la personne a déjà parlé, qui s'entendent sur deux jours : elle est bloquée 24 heures. Frein : l'attestation, signée
  par elle. Recours : contester.
- Des comptes neufs ou des identités ajoutées ne comptent jamais pour un blocage. Un « Danger pour un enfant » venu d'eux ouvre quand même un dossier, un seul par
  personne visée : il faut lui avoir parlé.
- L'échelle tient pour la première identité d'un compte. Une identité ajoutée bloquée n'a plus ni QR ni lien dès le 2e blocage, mais le compte reçoit encore ses
  jetons ; il peut la supprimer et en créer une neuve, au niveau zéro. Frein : une identité par jour, un nouveau nom. Le serveur ne sait pas de quel compte elle
  vient, par choix. Accepté (D42-285).
- Les jetons tirés avant le blocage restent valables jusqu'au soir.

**Limite.** Après une perte de la base des boîtes, en recréer une demande un jeton « demande » : une personne bloquée attend la fin de son blocage, sauf si
l'autre la recrée avant.

## 4. Ce que peut faire une app modifiée

| Elle essaie de | Qui l'arrête |
|---|---|
| signaler quelqu'un à qui elle n'a jamais parlé | serveur : attestation signée par la personne visée |
| signaler deux fois, ou au nom d'un autre | serveur : un seul par couple ; signature de la clé d'identité |
| signaler en masse | serveur : 3 jetons par jour, 10 comptés en 30 jours, limite par connexion |
| compter avec un compte neuf ou des identités ajoutées | serveur : ils ne comptent pas |
| ne jamais remettre d'attestation pour ne pas être signalée | app de l'autre : sa demande est jetée, son acceptation ne compte pas (§1 bis) |
| ajouter quelqu'un pendant un blocage | serveur : pas de jeton, et dès le 2e blocage ni QR ni lien ; sauf jetons tirés avant, jusqu'au soir, et sauf identité ajoutée (§3) |
| y échapper par une identité neuve | serveur : pas de jeton d'identité dès le 2e blocage de la première identité ; rien pour une identité ajoutée (limite, §3) |
| changer de clé d'identité | blocage attaché au compte : il reste. L'attestation porte l'ancienne clé : plus signalable avec elle (limite) |
| publier la même clé d'identité dans une autre entrée, ou celle d'un autre | serveur : une clé, une entrée (`cle_prise`) ; certificat lié à la boîte (`TestEntreeRecopieeRefusee`, `TestUneCleUneEntree`) |
| lire le blocage d'un autre, ou savoir qui l'a signalée | serveur : signature exigée ; jamais dit, ni combien |
| envoyer autre chose qu'un texte | le programme de lecture dit « illisible » (§9) |

**Une clé d'identité, une seule entrée (D42-278, codé le 1er janvier 2027).** Avant, la clé et son certificat, publics, se recopiaient : les blocages
tombaient sur les copies et des signalements comptaient au nom d'un autre. Le certificat porte maintenant la boîte de l'entrée, et le serveur
refuse une seconde entrée pour la même clé.

## 5. Liste d'attaques (`docs/suivi/2026-12-26-audit-securite.md` §6)

1. **App modifiée** : §4.
2. **Serveur malveillant** : il peut cacher ou inventer un blocage. Il ne lit pas les textes.
3. **Entrées** : JSON strict, longueurs exactes, corps de 32 Kio au plus sous la borne commune des gros corps (`TestSignalementFormes`, `TestSignalementRefuse`).
4. **Droits au moment d'écrire** : jeton, couple, limite de 30 jours, niveau et décision dans une seule transaction.
5. **Répétition** : jeton dépensé une fois ; jour signé, un jour d'écart au plus ; une contestation par blocage ; une décision par état.
6. **Affichage** : le panneau n'écrit que du texte ; le nom n'y paraît que s'il est déjà public.
7. **Traces** : rien dans les journaux ; en base, des jours, sauf la fin d'un blocage à l'heure ronde (`TestBlocagesSansSecret`, `TestSignalementRienDePlusGarde`).
8. **Fin** : tout part avec le compte ou l'identité (déclencheurs), et 90 jours après la fin du dernier blocage.
9. **Un essai par réponse** : `server/internal/annuaire/signalements_test.go`, `server/internal/api/signalements_test.go`, `web/ui-e2e/admin-moderation.spec.ts`.

## 6. Ce qui est gardé

`blocages` : identité visée, rang, niveau, motif, jour, fin, état. `contestations` : texte scellé, 30 jours après la décision. `signalements` : empreinte à clé
du couple et de qui signale, motif, jour, texte scellé, 90 jours. Ni l'attestation ni les signatures ne sont gardées.

À l'arrivée d'un signalement, le serveur apprend que ces deux identités se sont parlé. Il n'en garde qu'une empreinte à clé. Une base volée seule
n'apprend rien ; qui a aussi la clé du serveur peut refaire ces empreintes pour chaque compte et retrouver qui a signalé. Les sauvegardes n'emportent ni signalements ni
contestations.

## 7. Temps de réponse

Dans la base, sur la machine de développement partagée : signaler 1,4 ms, lire son blocage 0,06 ms, liste du panneau (20 personnes) 0,7 ms. Par la route : signaler 9 ms,
lire son blocage 0,2 ms, contester 1,4 ms, machine chargée par d'autres essais.

## 8. Reste à faire avant d'ouvrir

- App : écrans.
- Clé du propriétaire, et sa partie publique dans l'app (§9).
- Réponse écrite à la personne, réponse à qui signale.
- Groupes, canaux et Moments publics : ce que l'échelle y retire (§3).
- Avocat : durées, décision automatique (RGPD, art. 22), texte du motif.

## 9. Textes scellés vers la clé du propriétaire (validé, D42-285 ; codé le 1er janvier 2027, D42-288)

**Chiffrement.** HPKE (RFC 9180), mode base, par la bibliothèque déjà dans le moteur (`hpke-rs` du fournisseur d'OpenMLS), avec les paramètres
des demandes de contact : X-Wing (X25519 et ML-KEM-768, 0x647a), HKDF-SHA-384, AES-256-GCM. Aucune dépendance nouvelle.

| Élément | Valeur |
|---|---|
| Octets envoyés (16 384, toujours) | clé encapsulée 1 120 ‖ chiffré 15 248 ‖ étiquette 16 |
| Clair (15 248) | version u8 (1) ‖ ik X (32) ‖ motif u8 (0 : contestation) ‖ jour u32 ‖ longueur u16 ‖ texte UTF-8 ‖ zéros |
| `info` | `shhgone/v1/texte/signalement`, ou `shhgone/v1/texte/contestation` |
| Données liées (AAD) | aucune |

- Écart à la proposition : l'identité et le motif sont dans le clair, et non dans l'AAD. Le programme les compare à ceux du fichier et le dit s'ils
  diffèrent. Dans l'AAD, tous les textes d'une personne devenaient illisibles dès qu'elle changeait de clé d'identité.
- Qui signale n'est nommé nulle part : le propriétaire n'en a pas besoin.
- Texte de 1 000 caractères au plus, nettoyé comme un message, vide permis ; la taille envoyée ne change pas.
- Moteur : `sceller_signalement` et `sceller_contestation` (`engine/salon/src/signalement.rs`). Serveur : `server/internal/lecture`, dont il n'utilise que les types.
  Vecteurs communs : `engine/vectors/texte-scelle-v1.json`.

**Clé publique** : 1 216 octets, écrits dans le code de l'app, donc couverts par la signature de la version. Jamais donnée par le serveur : il
pourrait y mettre la sienne et tout lire. Elle y entre quand le propriétaire a créé sa clé.

**Le programme** `shhlire` (`server/cmd/shhlire`), sur l'ordinateur du propriétaire, Windows, Mac ou Linux. Bibliothèque standard de Go seulement ; aucun code de réseau,
vérifié par un essai (`TestSansReseau`).

- `shhlire cle`, une fois : tire 32 octets au hasard, montre la clé (48 caractères, dont un contrôle), la redemande en saisie masquée, puis efface l'écran. Elle va
  dans le gestionnaire de mots de passe, avec une copie hors ligne. Le seul fichier écrit est la clé publique, à transmettre pour l'app. Ni le serveur, ni le
  panneau, ni une session de développement ne voient la clé privée.
- `shhlire fichier.json` : demande la clé en saisie masquée et affiche les textes, sans caractère de commande du terminal, chaque ligne marquée pour qu'un texte
  n'imite pas le programme. Il n'écrit rien.

**Dans le panneau** : « Télécharger les textes », sur chaque personne signalée et sur la fiche d'un compte banni. Le fichier, encore chiffré, porte le nom public s'il y en a
un, la clé d'identité, les 200 textes les plus récents et la contestation ; jamais qui a signalé (`POST /api/limited/texts`). Le panneau ne déchiffre pas lui-même : sa page
vient du serveur, qui pourrait alors prendre la clé.

**Changer de clé** : une version de l'app porte la nouvelle ; le programme essaie la nouvelle puis demande l'ancienne, gardée 90 jours après la dernière
version qui s'en sert. Clé volée : en changer aussitôt ; les textes encore gardés se lisent alors avec elle, d'où leur effacement à 90 jours.

**Photos** : trois au plus par signalement, choisies par la personne. Jamais pour une contestation. Pour un Moment public, aucune : le dossier a celle du
serveur, signée par l'auteur (D42-292).

- L'app redessine chaque photo en JPEG de 960 Kio au plus (ni lieu, ni date, ni nom), puis la chiffre au format des fichiers, palier 16 : toujours 1 048 880 octets.
- Les clés sont dans le clair du texte scellé, après le texte : nombre (u8), puis `r` (32) ‖ taille (u32) par photo. Sans photo, l'octet est zéro : les vecteurs déjà écrits restent
  valables. Le serveur n'a aucune clé et ne sait pas lire les photos.
- `POST /api/reports` dit le nombre de photos ; la réponse porte un jeton d'envoi, valable 6 heures, pour `PUT /api/reports/photos/{n}`. Signalement déjà fait ou identité inconnue : même
  réponse, et les octets sont jetés.
- Gardées hors de la base (dossier `signalements/`), jamais sauvegardées, effacées avec leur signalement, à la minute. Un seizième de `SHH_STORAGE_MAX` au plus.
  Place rendue le surlendemain si rien n'arrive. Plein, ou fichiers en pause : le signalement est pris sans ses photos.
- Sur le téléphone : copies chiffrées seulement, que l'appareil ne sait plus ouvrir, effacées dès l'envoi essayé (`contacts::Action::Photos`), ou au bout de 7 jours.
- Lues seulement par l'interface du propriétaire (`2027-01-01-panneau-local-design.md`).

| Attaque | Réponse |
|---|---|
| App modifiée : octets qui ne s'ouvrent pas, clair mal formé | « Illisible » (`TestClairMalForme`) |
| App modifiée : texte inventé | un texte n'est jamais une preuve de ce que l'autre a écrit ; le programme le rappelle |
| App modifiée : photos d'une autre taille, en trop, renvoyées ou hors signalement | refusées ou jetées (`TestPhotosSignalement`, `TestPhotosMemeReponse`) |
| App modifiée : remplir le disque de photos | 3 signalements par jour et par compte, soit 9 Mio ; plafond à part (`TestPhotosPlein`) |
| Texte plein de commandes de terminal ou qui imite le programme | retirées, lignes marquées (`TestMontrer`) |
| Serveur malveillant : texte rangé sous une autre personne ou un autre motif | dit par le programme |
| Serveur malveillant : texte fabriqué (la clé est publique) ou caché | pas empêché ; il n'en lit aucun |
| Jeton du panneau volé | des fichiers chiffrés, illisibles sans la clé |

**Limites.** Clé perdue : les textes en attente sont illisibles. L'ordinateur du propriétaire compromis : la clé l'est aussi. Qui signale dit ce qu'il veut dans son texte,
y compris des données sur d'autres : à couvrir dans le registre des traitements.

**Temps** : préparer le fichier de dix textes, 0,27 ms dans la base (`BenchmarkTextes`).

**Reste** : la clé du propriétaire et sa partie publique dans l'app ; un fichier prêt à lancer, une fois son système connu (Windows ou Mac).
