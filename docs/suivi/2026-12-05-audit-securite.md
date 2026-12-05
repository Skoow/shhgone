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

## 2. À décider (rien n'a été changé)

1. **Moyen, relais d'appel saturable** (`deploy/shhcheck/turn.go`, `compose.yaml`). Le relais a 60 allocations en tout, 24 par adresse et 12 par identifiant. Un seul appel à 6 en relais en prend jusqu'à 60 (5 correspondants × UDP et TCP). Une personne avec 3 adresses peut donc bloquer tous les appels relayés pendant 4 h. Proposition : n'offrir que UDP (TCP en secours seulement), ce qui divise par deux ; limiter côté serveur les identifiants vivants par salon ; alerte « relais plein » au tableau de bord ; et revoir la capacité (60 × 2,5 Mbit/s).
2. **Moyen, isolement du relais** (`compose.yaml`). `relais-turn` et Caddy tournent tous deux en réseau hôte avec le même compte 65532. Si le relais était compromis, il pourrait parler au serveur comme Caddy et choisir l'adresse IP vue. Proposition : un compte à part pour le relais et une règle nftables (`meta skuid`) qui ne laisse que Caddy joindre le serveur, vérifiée par le contrôle d'avant installation. À faire sur la machine, avec toi.
3. **Faible à moyen, présence en appel visible du serveur** (`web/src/salon/appel.ts`). Chaque participant envoie une trame toutes les 15 s, et demande ses identifiants de relais avec son jeton de membre. Le serveur peut donc savoir quels sièges sont en appel, et combien de temps (pas ce qui est dit). La conception des appels §6 dit le contraire. Proposition : l'écrire dans la conception et la page Confidentialité ; ou envoyer ces trames sur une grille commune à toutes les trames volatiles.
4. **Faible, jeton du tableau de bord affiché** (`deploy/admin-jeton.sh`). Il est montré une fois dans ta propre fenêtre SSH, puis l'écran est effacé. Proposition : le taper toi-même deux fois en saisie masquée (généré par ton gestionnaire de mots de passe). C'est un choix validé : je ne l'ai pas changé.
5. **Faible, inscriptions par /48** (`server/internal/limits/compte.go`). Le début d'inscription est limité par connexion seulement. Proposition : ajouter un plafond par /48, comme ailleurs.
6. **Faible, ports du relais** (`deploy.sh`). La plage 49160-49999 est dans celle des ports éphémères de Linux. Proposition : `net.ipv4.ip_local_reserved_ports=49160-49999`.
7. **Info, partage reçu rouvert depuis Partages** (`Partages.svelte`). Le lien `/s#…` reste un vrai lien. Il est déjà dans l'historique depuis la première ouverture (spécification §5.3), donc rien de nouveau ne fuit. Pour l'enlever aussi, il faudrait ouvrir dans un nouvel onglet et passer le lien par message entre onglets.
8. **Info, base d'intégrité** (`deploy/integrite.sh`). Elle garde l'empreinte SHA-256 des fichiers de secrets hors du volume chiffré. Ce n'est pas le secret, mais c'est un moyen de vérifier une supposition. Proposition : exclure ces fichiers ou garder la base sur le volume chiffré.
9. **Info, jeton GitHub** (`deploy/outils-a-jour.sh`). Il est passé en argument à `curl`, donc visible dans la liste des processus le temps de l'appel. Proposition : le passer par un fichier d'en-tête (`-H @fichier`).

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
