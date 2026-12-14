# Bilan du projet et tournant vers la messagerie (14 décembre 2026)

Document de discussion avec le propriétaire : rien ici n'est décidé tant qu'il ne l'a pas validé,
sauf ce qui est marqué « décidé ». S'appuie sur `docs/recherche/Messagerie privée concurrents et attentes.md`.

## 1. Paiement : carte, Apple Pay, Google Pay au lieu de la cryptomonnaie (demande du 14 décembre)

**Proposition**
- **Sur le site** : paiement par carte, Apple Pay et Google Pay, par **redirection** vers la page d'un
  prestataire de paiement, comme aujourd'hui avec OxaPay. Aucun script tiers dans nos pages : la règle
  « aucune ressource tierce » reste tenue.
- **Prestataire** : je recommande un « vendeur officiel » (en anglais *merchant of record*), Paddle ou
  Lemon Squeezy. C'est lui qui vend juridiquement, qui encaisse, qui reverse la TVA de chaque pays
  européen et qui gère les remboursements. Cela règle le problème de TVA soulevé par l'enquête (il
  faudrait sinon connaître le pays de chaque client). Autre choix : Stripe ou Mollie, moins chers,
  mais la TVA reste à notre charge.
- **Dans les apps** : l'achat intégré d'Apple et de Google est obligatoire pour débloquer des fonctions
  (règle 3.1.1 d'Apple). Le pass payé sur le site resterait utilisable dans les apps.
- **Anonymat** : avec une carte, le prestataire (ou Apple, ou Google) connaît l'acheteur. **Nous, non** :
  le serveur ne reçoit qu'une confirmation, la change en pass anonyme (jetons aveugles déjà en place)
  et ne garde que son empreinte. À dire honnêtement : « l'achat est connu de [prestataire], pas de nous ».
- **Offre** : une seule, sous forme de pass **sans renouvellement automatique** : 4,99 € pour 30 jours
  et 39,99 € pour un an (proposition de l'enquête, sous ton plafond de 5 € par mois et 50 € par an).
  « Abonnement » au sens où tu le dis, mais sans prélèvement : la personne repaie quand elle veut.

**Ce que cela change**
- Retirer OxaPay (code, réglages, tests, pages, documentation, `deploy/README.md`).
- Changer les règles du projet (`docs/regles-projet.md` : « paiement unique en cryptomonnaie seulement »).
- Mettre à jour les mentions légales, conditions de vente et politique de confidentialité (le prestataire
  devient un sous-traitant qui voit l'identité de l'acheteur).

## 2. Ce qu'on garde, ce qu'on supprime, ce qu'on fait évoluer

### À garder (la base solide)
| Élément | Pourquoi |
|---|---|
| Moteur Rust commun, MLS post-quantique (suite 0x004E), vecteurs de test communs | C'est notre avance : aucune messagerie européenne ne l'a en production |
| Compte par passkey, clé de récupération, coffres chiffrés, pseudo stocké en empreinte | Sert tel quel aux contacts et à la recherche de pseudo |
| Jetons aveugles (pass anonyme) | Garde l'anonymat quel que soit le moyen de paiement |
| Test bloquant « le serveur ne voit rien » | Garantit la promesse à chaque version |
| Minuteurs d'effacement, appels chiffrés et relais TURN | Base de la messagerie |
| Serveur : alertes, urgence.sh, intégrité, sauvegardes, builds reproductibles, CI | Sécurité d'exploitation, déjà rodée |
| Modération (tableau de bord, signalements, seuil de la moitié) | Exigée par Apple et par la loi |
| « Envoyer par lien » (partage de fichiers sans compte) | Secondaire, mais seule fonction utile du site tant que les apps n'existent pas |

### À supprimer
| Élément | Raison |
|---|---|
| Paiement en cryptomonnaie (OxaPay) | Remplacé (partie 1) |
| Offres Plus et Pro, durée des salons à vendre | Remplacées par une seule offre de confort |
| Page « Partages » (liste de suivi) | Proposé, en attente de ta réponse : moins de données sur le compte, moins de code |
| Salons par lien pour les comptes | Remplacés par des conversations avec des contacts (décision du 14 décembre) |
| Textes et clés i18n morts, anciennes branches GitHub | Nettoyage |

### À faire évoluer
| Élément | Vers |
|---|---|
| Salons qui expirent | Conversations durables à deux puis en groupe ; seuls les messages s'effacent |
| Minuteurs « Dès lu · 5 min · 1 h » | Plus 1 jour et 7 jours dans l'offre payante |
| Ajout de membres par lien | Contacts : QR code, NFC (apps), pseudo exact, demande à accepter |
| Accueil du site | Centré sur la messagerie et les apps, mis en ligne à la sortie des apps |
| Notifications (aucune aujourd'hui hors page ouverte) | Notifications vides par Apple et Google dans les apps |
| Fichiers des salons (2 Gio par salon) | 5 Go par fichier, 10 Go par jour, effacés au téléchargement ou à la fin du minuteur |

⚠️ **Point à trancher** : l'enquête montre que le meilleur moyen de faire venir des gens est **un lien
d'invitation qui fait entrer un groupe entier d'un coup**. Ta décision du 14 décembre retire les liens de
salon. Je propose de garder un **lien d'invitation** (à usage limité, qui expire) qui mène à la création
du compte puis directement dans la conversation.

## 3. Ce qu'il reste à finir (déjà jugé utile)

**Sur le serveur (toi, dans ta fenêtre SSH)**
- Installer les versions en attente (1.0.6, 1.0.7, puis 1.0.8), puis `urgence.sh reglages` :
  fin de location `2027-11-24`, sélecteurs DKIM une fois activé chez OVH ; poser l'enregistrement CAA.
- Garder le renouvellement automatique de la messagerie Zimbra (elle envoie les alertes).
- Plus tard : sauvegarde S3.

**Sécurité (audit du 12 décembre)**
- Limiter les notes vocales en cours par membre (faille moyenne, point 12).
- Nouvelle date de réexamen des 5 exceptions Rust (OpenMLS) ; passer `altcha-lib-go` en v2.
- Supprimer les anciennes branches GitHub (historique d'avant le 2 décembre).
- Petites améliorations : paiement confirmé trop tard compté comme anomalie, tâches de fond qui
  rattrapent une panique, `form-action 'none'` dans la CSP.

**Site, puisqu'il sert de banc d'essai**
- Bugs des appels sur vrais appareils (appel non reçu, sonnerie sans fin).
- Lot B (téléphone : gestes, feuilles, glisser pour répondre) et lot C (réception en arrière-plan,
  non-lus, appel qui sonne quel que soit l'écran).
- Appels : boutons sur deux lignes, son par l'écouteur, sonnerie débloquée.
- Tout sur le port 443 (appels compris).
- Effacement après lecture réglable par le créateur seul.

**Documents**
- `docs/regles-projet.md` et la spécification disent encore « Shhdrop », « cryptomonnaie seulement »,
  « plusieurs appareils » par endroits : à remettre à jour.
- Vérifier auprès de l'ANSSI la déclaration de moyen de cryptologie ; publier une adresse pour les
  autorités et un rapport de transparence (leçon de l'affaire Telegram).

Fait aujourd'hui : un seul appareil par compte, e-mails refaits, signalements (seuil, détails, sans
rappel), tests du site remis au vert, enquête sur les concurrents.

## 4. Ce qu'il faut faire pour le tournant de l'app

Dans l'ordre proposé, chaque étape validée avant la suivante :

1. **Conception** (à valider) : contacts, conversations, ce que le serveur ne doit jamais savoir
   (qui parle à qui), fichiers, notifications, offre, modération (bloquer, signaler).
2. **Moteur Rust** : conversations MLS durables à deux et en groupe, demandes de contact chiffrées
   déposées dans des boîtes anonymes, minuteurs, fichiers.
3. **Serveur** : recherche du pseudo exact (avec limite, et « ne pas être trouvable »), boîtes anonymes,
   fichiers effacés au téléchargement ou à la fin du minuteur, garde globale du disque, limite de création
   de comptes, délai de 30 jours avant qu'un pseudo libéré soit repris, bloquer et signaler.
4. **Site comme banc d'essai** : écrans des conversations et des contacts (QR code), traduction sur
   l'appareil, textes honnêtes sur les captures.
5. **Paiement** : prestataire carte, Apple Pay et Google Pay sur le site (partie 1).
6. **Apps** (Flutter sur le moteur Rust) : passkeys natives, NFC, notifications vides, blocage des captures
   (Android) et voile (iPhone), achat intégré, suppression du compte dans l'app.
7. **Fonctions en plus** : photo ou vidéo à voir une fois, outils photo sur l'appareil, réactions et
   autocollants, « Déguiser ma voix », transcription des vocaux.
8. **Lancement** : nouvel accueil, conditions et confidentialité mises à jour, fiches App Store et Google
   Play, notes pour la revue d'Apple (règle 1.2 : bloquer, signaler, contact).

## 5. Questions pour en reparler
1. Prestataire de paiement : vendeur officiel (Paddle ou Lemon Squeezy) ou Stripe/Mollie ?
2. Pass sans renouvellement (4,99 € / 30 jours, 39,99 € / an) : d'accord ?
3. Page « Partages » : on la retire ?
4. Lien d'invitation pour faire venir un groupe : on le garde ?
5. Un seul appareil par compte : on garde, ou un ordinateur en plus du téléphone ?
