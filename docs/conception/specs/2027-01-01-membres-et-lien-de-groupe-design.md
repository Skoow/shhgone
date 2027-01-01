# Écrire à un membre d'un groupe, et lien d'un groupe (D42-280)

**Codé : la partie serveur du lien (§2). Le reste est à faire. Les groupes restent fermés.** S'appuie sur `2026-12-31-boites-de-groupe-design.md` et sur la demande de contact existante.

## 1. Écrire à un membre hors contacts

**Ce que voit la personne** : une vraie discussion dès le premier message. En haut, le groupe commun, « Ajouter » et « Bloquer ». Répondre suffit à continuer ; personne ne devient contact tout seul ; pas d'appel.

**Comment** : rien de neuf pour le serveur.

1. L'app cherche le membre (`ChercherMembre`, codé) et envoie une demande ordinaire, avec son premier message.
2. Chez l'autre, l'app compare la clé d'identité de la demande à celles des membres de leurs groupes (`groupes_communs`, codé). Trouvée : elle montre une discussion, pas une demande.
3. **Répondre** accepte la demande avec une marque « hors contacts », gardée dans le coffre. La discussion chiffrée s'ouvre à ce moment.
4. **Ajouter** retire la marque des deux côtés. **Bloquer** est le blocage de toujours.

**Jusqu'à la réponse, un seul message.** L'app de qui écrit le dit : « En attente d'une réponse ». C'est ce qui permet au serveur de tenir la limite : tant que personne n'a répondu, il n'existe aucune discussion où écrire, et
chaque message de plus coûterait une demande.

| App modifiée | Qui l'arrête |
|---|---|
| Se dire membre d'un groupe commun | l'app qui reçoit : elle lit la liste signée du groupe, pas ce que dit la demande. Sinon, c'est une demande ordinaire |
| Écrire à beaucoup d'inconnus | le serveur : un jeton anonyme par demande, 150 par jour et par compte (50 dans l'app) ; 200 demandes en attente par personne |
| Écrire dix fois à la même personne | le serveur pour le nombre, l'app qui reçoit pour le reste : une seule demande par identité est montrée |
| Appeler sans être contact | l'app qui reçoit ignore l'appel. Le serveur ne sait pas qui est contact de qui |
| Entrer dans un groupe pour en écrire à tous les membres | un administrateur accepte chaque arrivée ; puis les limites ci-dessus |

**Le serveur n'apprend rien** : il voit une demande comme les autres. **Limite** : il ne sait donc pas non plus qu'elle est non demandée ; sa borne vaut pour toutes les demandes d'un compte.

**Cas** : quitter le groupe ne ferme pas la discussion commencée. Qui ne se trouve pas par son nom ne reçoit rien. Le réglage « Membres de groupes » de D42-256 disparaît : « Qui peut me trouver » suffit.

## 2. Lien d'un groupe

Mêmes messages que le lien d'un canal (0x14, 0x17, 0x18, 0x1A, 0x1B), dans deux tables à part (`lien_groupe.go`), ouverts même quand les canaux sont fermés :

- **Poser** : un administrateur seulement, pour 1, 7 (par défaut) ou 30 jours, ou sans fin (D42-299). Le lien sert plusieurs fois. Il porte un secret ; le serveur ne garde qu'une empreinte, l'heure de fin et un bloc scellé avec le nom du groupe.
- **Ouvrir** : la page ou l'app montre le nom du groupe. La personne envoie sa demande, scellée vers les administrateurs, contre un jeton anonyme. 50 en attente au plus, 7 jours ; la 51e est refusée sans prendre son jeton.
- **Accepter** : toujours par un administrateur. L'arrivée est une invitation ordinaire ; personne ne devient contact. La demande s'efface du serveur dès que la personne est dans la liste.
- **Remplacer ou couper** : l'ancien lien cesse tout de suite ; les demandes déjà reçues restent. Qui l'a déjà ouvert garde le nom du groupe, rien d'autre.

| App modifiée | Qui l'arrête |
|---|---|
| Entrer par le lien sans accord | le serveur : le lien ne donne aucun droit sur la boîte ; seule la liste d'un administrateur en donne un |
| Poser, remplacer ou couper le lien, lire ou refuser les demandes sans être administrateur | le serveur, même réponse que pour un groupe inconnu |
| Un lien de 60 jours | le serveur : 30 jours au plus, ou sans fin |
| Remplir les 50 places | un jeton anonyme par demande, par adresse une limite ; **limite** : 50 jetons, de quelques comptes, bloquent les arrivées. « Remplacer le lien » arrête les suivantes, l'administrateur refuse les autres |
| Prendre le lien d'un autre groupe ou d'un canal | le serveur : une empreinte déjà prise est refusée |
| Un administrateur retiré qui connaît le lien | il peut seulement demander. L'app d'un administrateur doit remplacer le lien à chaque retrait |

**Ce que le serveur apprend** : qu'un groupe a un lien, sa fin et combien de demandes attendent. Ni le nom, ni qui demande.
Un lien inconnu, fini ou remplacé reçoit `RefusRequete` tant que les canaux sont fermés, `RefusBoite` ensuite : l'app dit « Ce lien ne marche plus » dans les deux cas.

**Temps** : poser 0,40 ms, ouvrir 0,01 ms, demander 0,73 ms avec 49 en attente, lire cinq demandes 0,43 ms. Changer la liste d'un groupe : inchangé (1,5 à 1,9 ms à 200 membres, avant comme après).

## 3. Deux réglages d'administrateur

« Les membres peuvent inviter » et « Accepter chaque arrivée », écrits dans l'état MLS du groupe, comme son nom : signés par un administrateur, vérifiés par chaque membre, grisés pour les autres.

| Réglage | Tenu par |
|---|---|
| Seul un administrateur les change | chaque membre : un changement venu d'un autre est refusé |
| Les membres peuvent inviter : non | l'app de l'administrateur ignore la proposition. Le serveur n'accepte une nouvelle liste que d'un administrateur, donc personne n'entre sans lui |
| Accepter chaque arrivée : non | l'app d'un administrateur accepte seule les propositions des membres. Ne vaut jamais pour un lien |

Le serveur ne connaît pas ces réglages. Il tient l'essentiel : **personne n'entre sans un administrateur**, app modifiée ou non.

**Limites** : sans administrateur en ligne, une arrivée attend. Un administrateur qui a une app modifiée peut faire entrer qui il veut : c'est déjà son droit.

## 4. Ordre de construction

1. Moteur : marque « hors contacts », réponse, appel ignoré ; vecteurs et essai face au vrai serveur.
2. Moteur : les deux réglages.
3. Serveur : lien et demandes pour une boîte de groupe ; banc de temps. **Fait** (1er janvier 2027).
4. Moteur : poser, ouvrir, accepter, couper.
5. Pont et app.
