# Audit de sécurité interne (29 novembre 2026)

Trois relectures indépendantes, en lecture seule, du code : chiffrement côté site (moteur Rust compris), serveur Go, puis salon, paiement et administration. **Aucune faille critique ni élevée.** Constats vérifiés dans le code, puis traités ainsi :

| # | Gravité | Constat | Suite |
|---|---|---|---|
| 1 | Moyenne | Blocage de 24 h (3 mots de passe faux, salon) perdu au changement de jour UTC : la clé de connexion change chaque jour | **Corrigé** : clé du jour et clé de la veille vérifiées ; essais de la veille repris (test à cheval sur minuit) |
| 2 | Moyenne | Nom d'appareil chiffré non lié à sa passkey ou à sa session : un serveur malveillant pouvait échanger les noms | **Corrigé** : format CETQ2 (AD liée à `cred_id` ou au `sid`), vecteurs communs `engine/vectors/etiquette-v2.json` pour les apps |
| 3 | Moyenne | Signalements : quelqu'un qui a le lien et le mot de passe peut multiplier les ouvertures, donc les voix, et faire effacer le partage pour tous | **Corrigé le 1er décembre (D42-43)** : une voix par connexion et par partage (clé pseudonymisée, en mémoire). Reste : qui change de réseau entre deux signalements |
| 4 | Faible | NOWPayments : le montant contrôlé était le prix de la facture, pas le montant payé | **Corrigé** : `actually_paid ≥ pay_amount` exigé, sinon anomalie (test) |
| 5 | Faible | Renouveler la clé de récupération ou retirer une passkey ne fermait aucune session | **Corrigé** : sessions ouvertes par l'ancienne clé fermées ; sessions ouvertes par la passkey retirée fermées (lien en mémoire, au mieux) ; tests |
| 6 | Faible | Fermer d'autres sessions n'exigeait pas de session récente (un jeton volé délogeait la personne en boucle) | **Corrigé** : session récente exigée ; page Appareils : « Confirmer avec une passkey » puis le geste repart |
| 7 | Faible | « Mes partages » en direct : chaque ouverture réveillait toutes les surveillances (charge de la base) | **Corrigé** : une relecture par seconde au plus par surveillance |
| 8 | Faible | Trusted Types acceptait toute adresse `blob:` de notre origine comme script | **Corrigé** : seules les adresses déclarées par nos chargeurs de Worker vérifiés (SRI) |
| 9 | Faible | Liste des extensions à risque incomplète (macOS, XSL, scripts Windows) | **Corrigé** (test) |
| 10 | Faible | Identifiants du relais d'appel valables 6 h pour un membre exclu | **Réduit le 1er décembre (D42-43)** : identifiants valables 4 h au lieu de 6 (appel de 4 h au plus, annoncé dix minutes avant) ; l'exclu voit l'écran « Vous avez été exclu », ne lit ni n'entend plus rien ; pas de révocation immédiate (le relais ne connaît personne) |
| 11 | Faible | Retour en arrière d'un coffre non détecté d'une connexion à l'autre sans « Rester connecté » | **Corrigé le 1er décembre (D42-43)** : plus grands `gen` vus gardés sur l'appareil même sans « Rester connecté » (effacés par « Se déconnecter ») ; test |
| 12 | Faible | `K_lien` d'un partage sans mot de passe gardé en clair dans `sessionStorage` (retour sur l'onglet) | **Accepté pour l'instant** : le lien est déjà dans l'historique du navigateur ; à chiffrer par une clé non extractible plus tard |
| 13 | Faible | Référence d'abonnement gardée au serveur | **Déjà dit** honnêtement sur la page Confidentialité |
| 14 | Faible | Deux commentaires faux (salon : destruction au 10ᵉ essai ; coffre de profil « lisible par le serveur ») | **Corrigés** |

Vérifié et sain (extraits) : jetons signés et comparaisons en temps constant, aucune ouverture en trop (mise à jour atomique), aucune injection SQL, aucune traversée de chemin, corps et lenteurs bornés, aucune adresse IP sur disque, en-têtes de sécurité, origine du WebSocket ; lecteur chiffré (troncature, réordonnancement, échange de morceaux détectés), Argon2id au minimum imposé, visionneuses sans HTML ni SVG, sortie PRF jamais envoyée ; webhooks signés et non rejouables, jetons anonymes sans double dépense, exclu du salon sans lecture, administration protégée.

## Test de charge (29 novembre)

`web/e2e/charge.test.ts`, lancé à la main (`SHH_CHARGE=<n>`), jamais en CI. Chaque utilisateur simulé crée un partage de 2 Mio (preuve anti-robot comprise), l'ouvre et le lit.

| Utilisateurs | Réussis | CPU serveur | Mémoire max |
|---|---|---|---|
| 40 | 40/40 | 0,9 s | ~100 Mo |
| 150 | 150/150 | 4,2 s | 353 Mo |
| 150, GOMEMLIMIT=900MiB, 2 cœurs | 150/150 (3 passages) | 4,3 s | 333 Mo |

Les délais viennent du client de test (4 cœurs qui calculent l'Argon2id et la preuve anti-robot de 150 appareils). Quelques connexions réutilisées sont fermées pendant les pics (« other side closed », jamais de réponse ≥ 400) ; la reprise du client les rattrape, et tous les partages réussissent. Avec un vrai appareil par personne, ce cas ne vient que d'un client surchargé.

### Gros fichiers (30 novembre)

Même essai avec `SHH_CHARGE_MIO` et `SHH_CHARGE_STOCKAGE_GIO=12` (le quota du jour suit le plafond de stockage, réduit à 4 Gio en test), lecture en flux vérifiée octet de tête et de queue de chaque morceau :

| Envois simultanés | Taille | Réussis | CPU serveur | Mémoire max |
|---|---|---|---|---|
| 6 | 500 Mio | 6/6 en 47 s | 16,5 s | 99 Mo |
| 4 | 1 Gio | 4/4 en 59 s | 7,2 s | 67 Mo |
