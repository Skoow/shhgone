# Audit sécurité et confidentialité (5 décembre 2026)

Cinq relectures indépendantes : crypto et moteur, serveur, site, salons et appels, déploiement. Chaque constat a été vérifié dans le code avant correction. Aucun constat critique.

## 1. Corrigé (avec tests)

| Gravité | Endroit | Problème | Correction |
|---|---|---|---|
| Élevé | `web/src/routes/Partages.svelte` (« Ouvrir le salon », « Gérer le salon ») ; `web/src/salon/salon.svelte.ts` (« Reprendre la main ») | Le lien d'invitation et le lien de gestion du salon étaient mis dans un `href` ou ouverts par `location.assign`. Ils entraient dans l'historique du navigateur, et dans sa synchronisation (compte Google ou Apple). Le lien de gestion n'y entre jamais autrement. | Boutons. Le lien est remis en mémoire (`confierFragment`) puis la page s'ouvre sans rien dans l'adresse. « Reprendre la main » rouvre sur la page même. Une règle de code interdit d'y revenir (`source-rules.test.ts`). |
| Moyen | `web/src/paiement/api.ts` `lireCles` | L'émetteur des jetons anonymes n'était pas comparé au site : une clé publique d'un autre émetteur aurait été acceptée. | L'émetteur doit être le nom du site, sinon refus (test). |
| Moyen | `web/src/salon/appel.ts` | Le champ `raddr` d'un candidat relais peut contenir l'adresse IP publique de la personne (Chrome et Safari le vident, Firefox pas forcément). Un autre membre de l'appel la lirait. | Remis à `0.0.0.0 / 0` à l'envoi et à la réception (test). |
| Moyen | `web/src/account/session.svelte.ts` (« Se déconnecter », session refusée) | Les preuves de membre des salons (jeton, clé du salon, secret de gestion) et les retours sur les partages ouverts restaient sur l'appareil après la déconnexion. | Effacés aussi (test). |
| Faible | `server/internal/compte/service.go` (vérification du pseudo pendant l'inscription) | En ouvrant plusieurs inscriptions, on pouvait tester bien plus de 30 pseudos par heure, donc savoir qui a un compte. | Plafond aussi par connexion et par /48 (30 et 90 par heure). Test HTTP. |
| Faible | `deploy/shhcheck/turn.go` (relais d'appel) | Toutes les allocations ont la même adresse : quiconque a des identifiants pouvait envoyer des paquets à n'importe quel appel relayé en cours, et repérer les appels actifs. | Une allocation ne reçoit plus que de celles à qui elle a déjà écrit. Test de bout en bout, qui échoue sans la correction. |
| Faible | `web/src/salon/client.ts` (« écrit… ») | Envoyé dès la frappe : le serveur voyait à la milliseconde quand chacun commence à taper (la spécification prévoit une grille de 2,5 s). | Envoyé au top suivant d'une grille fixe de 2,5 s (test). |
| Faible | `web/src/salon/conversation.ts` | Le texte d'un message effacé restait dans un cache en mémoire de l'onglet, même après la fin du salon. | Retiré à l'effacement, à la modification, au renouvellement et quand le salon est quitté (test). |
| Faible | `web/src/salon/conversation.ts` | Un lien vers un domaine en lettres cyrilliques (« аpple.com ») s'affichait comme le vrai site. | Affiché sous sa forme réelle `xn--…` (test). |
| Faible | `deploy/lire-env.sh` | Les variables des essais (commandes de remplacement) étaient acceptées dans `deploy/.env`, et exécutées en root. | Refusées dans `.env` (test). |
| Faible | `server/cmd/shhdrop/main.go` | Une panique aurait écrit la pile et des valeurs dans les journaux. | `debug.SetTraceback("none")`. |
| Faible | `Verrou.svelte` | Le code de 4 chiffres était proposé à l'enregistrement par le gestionnaire de mots de passe. | `autocomplete="off"`. |
| Info | Textes | « Le serveur ne lit rien » (salon) promettait plus que le modèle de menaces. Clé de récupération : rien sur le fichier téléchargé. | « Seuls les membres lisent les messages ». « Puis supprimez le fichier téléchargé ». |
| Info | `engine/salon/src/groupe.rs`, `engine/Cargo.toml`, `engine/core/src/jetons.rs` | Commentaires faux (suite 0x0001 au lieu de 0x004E ; générateur des jetons). | Corrigés. |

## 2. Décidés avec le propriétaire le 5 décembre, puis corrigés (essais écrits, pas encore lancés)

| Gravité | Endroit | Problème | Correction |
|---|---|---|---|
| Moyen | `deploy/shhcheck/turn.go`, `turn_garde.go` ; `server/internal/api/handlers_salon_appel.go` | Relais saturable : 60 allocations en tout, 12 par identifiant ; une personne avec quelques identifiants (20 par heure et par membre) et 3 adresses bloquait tous les appels relayés pendant 4 h. | Les 8 premiers octets de l'aléa des identifiants sont une étiquette du siège (HMAC-SHA-256 du secret, du salon et du siège) : le relais compte au plus 10 allocations par siège, quel que soit le nombre d'identifiants. 200 allocations en tout, et un débit total plafonné (150 Mbit/s, `SHH_TURN_KBPS_TOTAL`). Pages Confidentialité et conception des appels §5, §6, §7 mises à jour. |
| Moyen | `compose.yaml`, `deploy/relais-pare-feu.nft`, `deploy/systemd/shhdrop-relais-pare-feu.service`, `commun.sh` | Relais et Caddy sous le même compte 65532, en réseau de la machine : compromis, le relais pouvait parler au serveur comme Caddy et choisir l'adresse IP vue. | Compte 65533 pour le relais ; règles nftables (`meta skuid 65533`) : ni boucle locale ni réseaux de Docker ; posées avant Docker à chaque démarrage, vérifiées par `deploy.sh`, qui refuse d'installer sans elles. Secret du relais en 0440 (groupe 65532), ouvert de lui-même s'il était en 0400. |
| Faible | `web/src/routes/pages/content.ts`, conception des appels §6 | La conception disait que le serveur ne sait pas qui est en appel. Il voit quels sièges demandent des identifiants et envoient des trames pendant l'appel. | Le masquer demanderait des trames et des demandes factices de tous les membres, appel ou non (coût réseau et relais pour tous), et les rafales de signalisation resteraient visibles : non retenu. Écrit sur la page Confidentialité et dans la conception. |
| Faible | `server/internal/limits/compte.go` | `inscription/debut` limité par connexion seulement. | Et 60 par heure par /48 (test). |
| Faible | `deploy/commun.sh` (`ports_turn`) | Plage du relais dans celle des ports éphémères de Linux. | `net.ipv4.ip_local_reserved_ports` posé (et gardé dans `/etc/sysctl.d/60-shhdrop-relais.conf`). |
| Info | `deploy/integrite.sh` | Empreinte des secrets du volume chiffré dans la base AIDE, sur le disque non chiffré. | Droits, taille, dates et nœud seulement : une réécriture se voit toujours. |
| Info | `deploy/outils-a-jour.sh` | Jeton GitHub en argument de `curl` (visible par `ps`). | Passé par l'entrée standard (`-H @-`). |

Restent :

- **Jeton du tableau de bord affiché** (`deploy/admin-jeton.sh`) : c'est le mot de passe du tableau de bord privé (tunnel SSH vers 127.0.0.1:9191), montré une fois dans ta fenêtre SSH. Proposition : le taper toi-même, deux fois, en saisie masquée. Choix validé : pas changé sans ton accord.
- **Partage reçu rouvert depuis Partages** : rien de nouveau ne fuit (§5.3) ; laissé tel quel.

## 3. Choix validés relus (pour mémoire)

- Fermer les autres sessions sans session récente.
- Lien possible entre le numéro de commande OxaPay, le pass et le compte : à écrire dans la politique de confidentialité.
- Identifiants TURN valables jusqu'à 4 h après une exclusion (le contenu reste chiffré, la personne n'a plus les clés).
- D42-22 et D42-28 (retours et partages sans mot de passe), D41-27 (Office), D41-29 (QR code avec mot de passe), D41-31 (PDF) : relus, rien de nouveau.

## 4. Vérifié sain

- **Chiffrement** : AES-256-GCM et HKDF partout avec les paramètres de la spécification, nonces aléatoires, aucune crypto maison.
- **Salon** : MLS (0x004E), empreintes DTLS signées dans MLS (le serveur ne peut pas s'interposer dans un appel), politique « relais seulement ».
- **Page** : aucun `{@html}`, CSP stricte sans ressource tierce, liens des messages en http(s) seulement avec `noopener noreferrer`, images sans SVG.
- **Serveur** : aucune adresse IP sur disque, aucun contenu ni nom en clair.
- **Relais** : il ne joint aucune adresse privée ni la boucle locale.
- **Compte** : la sortie PRF ne quitte jamais l'appareil.

## Note du 17 décembre 2026

La ligne « `inscription/debut` limité par connexion seulement » du §1 (20 par heure par connexion, puis 60 par heure
par /48 ajoutés par cet audit) ne vaut plus : le 16 décembre, le propriétaire a décidé que le rechargement de la page
et la préparation de l'inscription ne sont jamais limités (« le nombre de rechargements ne doit pas être limité »).
Les deux compteurs sont retirés ; seule reste la limite des comptes créés (10 par jour et par connexion, 30 par /48,
lue au début, comptée à la création ; preuve de travail inchangée). Lot de corrections du 16 décembre, tâche 15,
commit `853e5d6` ; conception du compte par passkey §7.2. Le reste de cet audit n'est pas réécrit.
