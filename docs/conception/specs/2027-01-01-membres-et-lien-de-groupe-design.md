# Écrire à un membre d'un groupe, et lien d'un groupe (D42-280)

**Conception seulement, rien n'est codé. Les groupes restent fermés.** S'appuie sur `2026-12-31-boites-de-groupe-design.md` et sur la demande de contact existante.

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

Même mécanisme que le lien d'un canal, déjà codé sur le serveur (`canaux.go` : lien, demandes, marques), ouvert aux boîtes de groupe :

- **Poser** : un administrateur seulement, pour 24 h, 7 jours ou sans fin. Le lien porte un secret ; le serveur ne garde qu'une empreinte, l'heure de fin et un bloc scellé avec le nom du groupe.
- **Ouvrir** : la page ou l'app montre le nom du groupe. La personne envoie sa demande, scellée vers les administrateurs, contre un jeton anonyme. 200 en attente, 7 jours.
- **Accepter** : toujours par un administrateur. L'arrivée est une invitation ordinaire ; personne ne devient contact.
- **Couper** : le lien est retiré tout de suite. Qui l'a déjà ouvert garde le nom du groupe, rien d'autre.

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
3. Serveur : lien et demandes pour une boîte de groupe ; banc de temps.
4. Moteur : poser, ouvrir, accepter, couper.
5. Pont et app.
