# Canaux : des administrateurs publient, les abonnés ne se voient pas

1er janvier 2027. **Proposition, rien n'est codé.** Remplace `2027-01-01-canal-design.md` (même idée, moins détaillée). Décisions de départ : D42-202,
D42-206, D42-207, D42-256, D42-276, D42-280. Le canal reste fermé jusqu'à la relecture du §8.

## 1. Pourquoi pas un groupe MLS

Dans un groupe MLS, chaque téléphone reçoit toutes les feuilles : clés, noms de compte, entrées, départs, auteur de chaque réaction. Cacher
les noms à l'écran ne protège de rien : une app modifiée les lit. Des feuilles sous pseudonyme se comptent et se suivent encore. Les abonnés
doivent donc rester hors du groupe.

Commun aux trois constructions : **les administrateurs forment entre eux un groupe MLS ordinaire**, celui qui existe déjà.

## 2. Trois constructions

- **A. Une discussion à deux par abonné.** Chaque publication est renvoyée dans chaque discussion. Aucune cryptographie nouvelle.
- **B. Clé du canal, remise par les discussions à deux.** Une publication est chiffrée une fois et signée ; seule la clé passe par les discussions.
- **C. Clé du canal, remise par colis scellés.** Comme B, mais la clé est scellée (HPKE) vers une clé publique donnée par l'abonné, et signée. Cette
  brique existe : `sceller_colis` dans `engine/salon/src/description.rs`, faite pour les salons, avec ses essais.

| | A | B | C (retenue) |
|---|---|---|---|
| Un abonné voit | les administrateurs | pareil | pareil |
| Un administrateur voit | ses abonnés | ses abonnés | tous les abonnés |
| Le serveur voit | des discussions ordinaires | un canal, et des discussions | un canal, son nombre d'abonnés |
| Abonné retiré | on cesse de lui écrire | clé neuve aux autres | clé neuve aux autres |
| Confidentialité persistante | celle de MLS | MLS pour la remise, clé du canal gardée 7 jours | **plus faible**, voir §5 |
| Une publication de 4 Ko : 10 / 1 000 / 10 000 | 40 Ko / 4 Mo / 40 Mo envoyés | 4 Ko | 4 Ko |
| Changer la clé : 10 / 1 000 / 10 000 | rien | 10 / 1 000 / 10 000 messages MLS | 12 Ko / 1,2 Mo / 12 Mo |
| Photo ou fichier | un envoi par abonné | un seul | un seul |
| Deux administrateurs | deux discussions par abonné | deux discussions par abonné | rien de plus |
| Nouveau téléphone d'un administrateur | toutes ses discussions à reprendre | pareil | une liste à relire |

**A et B ne passent pas l'échelle.** Une connexion suit 1 024 boîtes au plus (`MaxAbonnements`), et chaque discussion a un état MLS à garder, à renouveler et à
reprendre. Un second administrateur ne joint pas les abonnés du premier. **C est recommandée.**

Mesuré pour C le 1er janvier 2027, machine de développement : un colis fait 1 236 octets et prend 0,1 ms (scellement et signature). Soit 0,1 s pour 1 000,
1 s pour 10 000. À refaire sur un vrai téléphone.

## 3. La construction retenue

- **Clé du canal** : 32 octets au hasard, avec un numéro de version, annoncés dans le groupe des administrateurs. Le serveur n'accepte chaque version qu'une fois :
  si deux administrateurs changent la clé ensemble, le second recommence.
- **Publication** : clé à usage unique tirée de la clé du canal et de 32 octets au hasard (HKDF-SHA-256), contenu en AES-256-GCM, tailles par paliers. L'administrateur
  signe (Ed25519) le canal, la version, le numéro, l'heure, une empreinte de la clé et le chiffré. L'empreinte évite qu'un même chiffré s'ouvre
  en deux textes selon la clé. La signature utilise une clé propre au canal, certifiée par son identité.
- **Abonné** : une paire HPKE, une clé de signature et un jeton, tirés de sa clé d'appareil et du canal. Rien n'est commun à deux canaux.
- **Liste des abonnés** : une fiche scellée par abonné (1,4 Ko environ) gardée au serveur, lisible des seuls administrateurs. L'empreinte de la liste est dans l'état signé
  de leur groupe : le serveur ne peut ni ajouter, ni retirer, ni remettre quelqu'un sans que cela se voie.
- **Avis du canal** : nom, photo, durée, administrateurs et clé de réponse, chiffrés par la clé du canal et signés. Un nouvel administrateur est signé
  par un administrateur déjà connu. Un avis plus ancien est refusé.
- **Droits au serveur** (jetons de D42-276). Abonné : lire les publications et ses colis, répondre aux administrateurs. Administrateur : publier, lire les réponses, changer la
  liste, fermer.

### Vie du canal

- **Entrée par lien ou QR.** Même forme que D42-282 : un secret après « # » ouvre un bloc scellé, qui porte le canal, les clés des administrateurs et leur clé de réponse.
  L'arrivant envoie son nom de compte, signé, et ses clés, scellés vers les administrateurs, contre un jeton anonyme « demande ». **Un administrateur accepte ou non.**
  Accepté, il reçoit la clé actuelle. Le serveur ne lui donne rien d'antérieur à son entrée. 200 demandes en attente au plus, 7 jours. Un contact invité passe par la
  discussion à deux, sans lien.
- **Retrait d'un abonné.** Le serveur lui coupe l'accès tout de suite. La clé change avant la publication suivante : dix retraits de suite font un seul changement. La nouvelle
  version ne sert qu'une fois tous les colis reçus par le serveur.
- **Départ voulu.** Jeton retiré tout de suite, clé changée au prochain renouvellement. Sinon, un grand canal changerait de clé à chaque départ.
- **Renouvellement** : avant une publication, si la clé a plus de 7 jours. Le serveur garde 20 versions au plus.
- **Deux administrateurs** : mêmes droits, même liste. Retirer l'un d'eux change la clé du canal, la clé de réponse, celle de la liste, et remplace le lien : un QR imprimé ne marche
  plus. Le dernier administrateur nomme quelqu'un avant de partir, ou ferme le canal.
- **Photos et fichiers** : envoyés une fois, au format actuel, clé dans la publication. Le serveur les donne à tout jeton du canal et les efface à leur heure, non
  après le dernier lecteur. Taille proposée : 50 Mo. Une vidéo de 50 Mo vue par 1 000 abonnés fait 50 Go, soit 7 min de tout le réseau à 1 Gbit/s ; par 10 000, 500 Go, plus d'une heure.
- **Effacement** : proposé, le minuteur part à la publication, 7 jours au plus, pour tous. D42-207 attend que tous aient lu : dans un grand canal, cela
  ferait presque toujours 7 jours, et dirait aux administrateurs qui a lu. Un administrateur peut supprimer une publication : le serveur l'efface, les apps aussi.
- **Réactions et votes** : signés et scellés vers les administrateurs. L'app d'un administrateur compte, et publie des nombres de temps en temps, jamais à chaque réaction.
- **Signalement** : la publication, sa clé, sa signature et le certificat de l'administrateur partent scellés vers le propriétaire. Il vérifie lui-même l'auteur, ce qu'aucune discussion à
  deux ne permet. Contrepartie : un administrateur ne peut pas nier ce qu'il a publié. Le moteur ne sait pas encore signaler hors contacts : à ajouter.
- **Nouveau téléphone** : la clé d'appareil revient du coffre, donc le jeton et les clés aussi. L'abonné relit ses colis et les publications encore gardées, sans aucun
  administrateur. Un administrateur revient dans son groupe, puis relit la liste (1,4 Mo pour 1 000).

## 4. Nombre maximal : 1 000 abonnés

Groupe actuel : 200. À 1 000, changer la clé coûte 1,2 Mo et reste invisible. À 10 000, la cryptographie suivrait encore, mais pas le reste : 12 Mo par changement depuis un téléphone,
une vidéo qui occupe le serveur plus d'une heure, 10 000 entrées acceptées à la main, et un public qui n'a plus rien de privé. Le serveur impose la limite. Elle se relève plus tard
sans changer de format.

**Légal, à confirmer par l'avocat.** Le considérant 14 du règlement européen sur les services numériques (2022/2065) semble écarter de la « diffusion au public » les groupes où une
personne choisit qui entre. Une entrée automatique ferait donc peut-être du canal un service public, avec d'autres obligations. Raison de plus pour garder l'acceptation à la main.

## 5. Limites, dites honnêtement

- **Élevée. Confidentialité persistante plus faible que dans un groupe.** La clé qui ouvre les colis d'un abonné ne change pas. Qui a enregistré le trafic au serveur,
  puis vole cette clé, lit tout ce que cet abonné a reçu depuis son entrée. Correction possible : une paire neuve par semaine et par abonné, soit un échange et
  une écriture du coffre de plus chaque semaine. Non retenue pour l'instant ; à juger par l'expert.
- **Moyenne. Les administrateurs voient les abonnés et leurs réactions.** Il le faut pour accepter et retirer. À dire à l'entrée. Une app d'administrateur modifiée peut recopier la liste.
- **Moyenne. Le serveur sait** qu'une boîte est un canal, combien de jetons y lisent, lesquels administrent et quand on publie. Ni nom ni compte ; il voit l'adresse IP des connectés,
  sans l'écrire.
- **Moyenne. Serveur complice d'un administrateur retiré** : il peut tromper un abonné qui n'a pas encore reçu l'avis du retrait, avec de fausses publications.
- **Moyenne. « Ni compter » a une exception** : 40 réactions affichées disent qu'il y a au moins 40 abonnés. Et la maquette montre le nombre de membres (`lagon/app.js`), ce qui
  contredit la demande. Voir §9.
- **Faible.** Les nombres et les entrées attendent qu'un administrateur ouvre l'app. Un abonné retiré peut redemander avec une autre identité. Un abonné peut recopier ou transmettre ce qu'il lit.
- **Faible.** App fermée, pas de notification pour une identité ajoutée tant que le jeton unique d'Apple n'est pas réglé (`2026-12-25-identites-design.md` §4.5).

## 6. Attaques (`docs/suivi/2026-12-26-audit-securite.md` §6)

| Point | Réponse |
|---|---|
| 1. Abonné modifié : voir ou compter les autres | Rien ne lui parvient. Serveur : aucune réponse ne donne le nombre ; canal plein et demande sans réponse se ressemblent |
| 1. Abonné modifié : publier, lire les réponses, changer la liste | Serveur (droits), puis chaque app (signature d'un administrateur) |
| 1. Abonné modifié : réagir deux fois | App de l'administrateur : une réponse par abonné, signature vérifiée |
| 1. Abonné retiré : lire la suite | Serveur tout de suite, clé neuve ensuite. Il peut recevoir des copies d'un complice : rien ne l'empêche |
| 1. Administrateur modifié : faux nombres, fausse liste, fermeture | Faux nombres : rien. Liste et fermeture : il en a le droit ; les autres peuvent le retirer |
| 2. Serveur : lire, modifier, signer | Impossible sans les clés |
| 2. Serveur : rejouer, retarder, cacher | Rejeu refusé (numéro, version). Un numéro manquant se voit. Un retard sans suite ne se voit pas |
| 3. Entrées | Tailles fixes ou par paliers, vérifiées avant toute clé ; SQL à paramètres ; aucun chemin venu du client |
| 4. Droits | Jeton et rôle relus dans la transaction qui écrit ; fichiers compris |
| 5. Répétition | 1 000 abonnés, 200 demandes, 20 versions, 60 dépôts par minute et par jeton, un jeton anonyme par demande. Octets comptés dans le budget de la messagerie |
| 6. Affichage | Nom, photo et texte par les mêmes filtres que les groupes ; photo redessinée ; liens montrés en entier |
| 7. Traces | Ni nom, ni compte, ni adresse IP au journal ; jetons différents par canal et par identité |
| 8. Fin | Publications, colis et fichiers 7 jours au plus. Quitter, supprimer son compte ou fermer le canal efface jeton, fiche et colis |
| 9. Essais | Un par ligne, face au vrai serveur, et « le serveur ne voit rien » étendu au canal |

## 7. Tâches de code

Dans l'ordre. Aucune bibliothèque de plus.

1. **Format et vecteurs** (`engine/salon`) : publication, colis (version canal de `sceller_colis`), avis, fiche, demande d'entrée, réponse ; vecteurs communs, essais de déformation.
2. **Serveur** (`boites`) : boîte de canal, droits, liste, colis et versions, lecture sans curseur gardé, purge, bornes ; banc de temps de chaque route, à 1 000 abonnés.
3. **Serveur, lien** : bloc scellé réutilisable, durée, remplacement, file des demandes.
4. **Serveur, fichiers** : lecture par jeton du canal, effacement à l'heure, 50 Mo.
5. **Moteur, administrateurs** : création, liste, entrée, retrait, renouvellement, second administrateur, reprise après coupure à chaque étape.
6. **Moteur, abonnés** : demande, réception, départ, nouveau téléphone, effacement.
7. **Moteur, réponses** : réactions, votes, nombres publiés ; signalement avec preuve.
8. **App** : brancher l'écran existant ; ne rien montrer qui vienne d'un autre abonné.
9. **Essais** : trois hôtes sur le vrai serveur, app modifiée du §6, canal de 1 000 abonnés simulés, mesure sur un téléphone.

Les tâches 1 et 2 peuvent commencer avant la relecture. L'ouverture, non.

## 8. Ce qu'un expert doit relire avant l'ouverture

L'assemblage est le nôtre, même si chaque pièce vient d'une bibliothèque reconnue. Il demande une **exception écrite** aux règles du projet. À relire :

1. la remise de la clé : HPKE puis signature, ce que lie chaque signature, séparation des usages ;
2. la clé d'abonné qui ne change pas (§5, première limite) : acceptable, ou renouvelée chaque semaine ;
3. le changement d'administrateurs : suite des avis, retour en arrière, administrateur retiré aidé par le serveur ;
4. la liste gardée au serveur et son empreinte dans le groupe ;
5. l'empreinte de la clé dans la publication, et la preuve d'un signalement.

## 9. À décider par le propriétaire

1. **Construction C**, avec l'exception et la relecture extérieure payante avant d'ouvrir. Sans relecture à temps, la première version sort sans canaux.
2. **Nombre d'abonnés** : 1 000 proposé.
3. **Nombre de membres et de réactions** : proposé, le nombre de membres n'est vu que des administrateurs (à retirer de la maquette) ; les nombres de réactions restent visibles (D42-206).
4. **Effacement compté depuis la publication**, au lieu de D42-207, et sans savoir qui a lu. Proposé : oui.
5. **Ce que voient les administrateurs** : nom de compte de chaque abonné et qui a réagi, dit à l'entrée. Proposé : oui.
6. **Entrée toujours acceptée à la main**, même si « Accepter chaque arrivée » (D42-280) est coupé pour les groupes. Proposé : oui.
7. **Fichiers** : 50 Mo au plus par fichier dans un canal. Proposé : oui.
