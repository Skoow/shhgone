# Salons : un même compte sur plusieurs appareils (conception, 12 décembre 2026)

> Service retiré le 30 décembre 2026 (D42-216).

Statut : **remplacée le 13 décembre** (décision du propriétaire : un seul appareil par compte ; voir `docs/suivi/2026-12-13-idees-messagerie.md` § 0). Auparavant : validée par le propriétaire le 12 décembre (1.0.8, tout de suite ; 2 appareils par compte ; rattrapage par
l'autre appareil ; rien d'affiché aux autres membres).

## 1. Besoin (décision du propriétaire, 12 décembre)
Réglage du **compte**, pas du salon : 2 appareils au plus par compte (ordinateur et téléphone), listés dans
les paramètres du compte ; ouvrir les Salons demande déjà la passkey. Les deux reçoivent tout en même temps
(textes, vocaux, fichiers) et restent à jour ; on choisit où lire.
Un même compte ouvre un salon sur l'ordinateur et sur le téléphone : **la même place**, et chaque appareil
voit les messages encore à lire et peut envoyer. Un **nouvel arrivant** (autre personne) ne lit toujours pas
les messages d'avant son arrivée.

## 2. Ce qui se passe aujourd'hui (bug)
Une place = un siège = **une seule feuille MLS** et **une seule connexion** (politique du moteur :
« une seule feuille par siège après le Commit » ; serveur : la nouvelle connexion d'un siège remplace
l'ancienne). Le second appareil fait un « retour » : il remplace la feuille du premier, qui revient à son
tour, et ainsi de suite (« Doucement : envoi repris dans 1 s »), sans pouvoir relire le passé.

## 3. Ce qu'on ne fait pas, et pourquoi
Partager la même feuille MLS entre deux appareils : les deux chiffreraient avec les mêmes clés et les
mêmes numéros de génération, donc **réutilisation de nonce AES-GCM** (perte de confidentialité et
d'intégrité). Exclu.

## 4. Proposition
1. **Une feuille MLS par appareil, plusieurs feuilles par siège.** Credential inchangé
   `(siège, nonce_arrivée)` ; la politique accepte jusqu'à **N feuilles** pour un même siège
   (N = 2 : un ordinateur et un téléphone, décision du propriétaire du 12 décembre). Le siège compte pour **une place** ; l'auteur affiché reste le siège
   (même pseudo, même photo).
2. **Preuve du même compte** : une feuille de plus sur un siège n'est acceptée que si elle porte une preuve
   liée au compte (clé dérivée de la clé du compte, jamais vue du serveur) ; sinon, comme aujourd'hui,
   c'est un retour qui remplace. Un lien d'invitation volé ne suffit donc pas à ajouter un appareil caché.
3. **Rien d'affiché aux autres** (décision du propriétaire, 12 décembre : l'appareil utilisé est
   personnel). Le **code du salon** change quand même (il couvre toutes les feuilles) : c'est le seul
   signe, et il suffit pour revérifier. Risque signalé : sans ligne visible, seule la preuve du compte
   empêche un appareil caché ; elle est donc obligatoire.
4. **Serveur** : un siège accepte jusqu'à N connexions (une par appareil) au lieu d'une ; les accusés
   « lu » restent par siège ; les limites par siège restent par siège (pas multipliées).
5. **Messages encore à lire sur le nouvel appareil** : l'autre appareil du même compte les lui envoie,
   chiffrés de bout en bout sous une clé du compte (canal privé entre appareils du compte, opaque pour le
   serveur et pour les autres membres) : seulement les messages encore en vie, jamais ceux d'avant
   l'arrivée du siège. Si aucun autre appareil du compte n'est en ligne : on lit à partir de l'arrivée de
   l'appareil, et on le dit.
6. **Sans compte** : pas de lien entre appareils ; comportement actuel (un appareil à la fois), mais avec un
   message clair au lieu de la boucle : « Ce salon est ouvert sur un autre appareil ».

## 5. Travail estimé
Moteur (politique, vecteurs communs), serveur (connexions par siège, tests), site (canal entre appareils,
ligne « appareil ajouté »), tests de bout en bout à deux navigateurs du même compte. Gros lot : plusieurs jours.

## 6. Risques
- Ajouter une feuille à un siège est un point sensible : la preuve du compte est obligatoire (rien n'est
  affiché aux autres membres, décision du propriétaire).
- Apps natives : même moteur Rust, même format ; rien de propre au navigateur.

## 7. Plan de travail (12 décembre)
- Preuve : `K_app = HKDF(K_compte, « shhdrop/v3/compte/salon-appareils » ‖ salon ‖ siège)`, sous-clés
  preuve (HMAC-SHA-256 sur groupe, siège, nonce, clé de la feuille) et historique. Vérifiée par l'appareil
  frère, seul à faire le Commit ; les autres membres n'acceptent une 2e feuille d'un siège que si ce Commit
  vient d'une feuille de ce siège, 2 feuilles au plus.
- Serveur : 2 appareils par siège (nonce et connexion chacun), présence « en ligne » si l'un des deux l'est,
  exclusion et départ ferment les deux ; accusés « lu » et limites restent par siège.
- Rattrapage : canal privé entre les appareils d'un même siège, relayé sans être gardé, chiffré par la clé
  historique ; seulement le journal encore en vie, qui commence à l'arrivée du siège.
- Sans compte : fin « Ce salon est ouvert sur un autre appareil » au lieu de la boucle.
- Étapes : moteur (et tri du code du salon par siège puis clé), wasm, serveur, client, compte (liste des
  appareils dans le coffre), rattrapage, bout en bout à deux navigateurs du même compte.
- Réponses du propriétaire (12 décembre) :
  - actions d'admin sur **tous** les appareils du créateur : une clé de rôle par appareil, tirée de
    `S_gestion` (index d'appareil 0 ou 1), la seconde annoncée au groupe par un Commit du créateur ; les
    membres reconnaissent le créateur à l'une des deux ;
  - « Quitter le salon » fait partir les deux appareils (tout le siège) ;
  - un appel sonne sur les deux appareils ; le premier qui décroche le prend, l'autre cesse de sonner.
