# Options futures (idées venues de Privixa)

Relevées le 13 décembre 2026 en lisant le projet Privixa (branche `dev`), pour plus tard. Aucune n'est
décidée ni codée : chacune passera par une conception validée par le propriétaire. Contexte et décisions
du jour : `2026-12-13-idees-messagerie.md`.

Avis : **conseillé** pour Shhgone, **apps** pour les futures apps iOS et Android, **plus tard** pour
celles qui attendront.

## Messagerie (site et apps)

| # | Option | Description | Avis |
|---|---|---|---|
| 1 | Contacts sans annuaire | Ajout par lien à usage unique ou QR ; la clé reste dans la partie `#` du lien, jamais envoyée au serveur. Le serveur ne connaît pas le graphe des contacts. | Conseillé |
| 2 | Demandes de contact | L'autre accepte avant de voir quoi que ce soit ; refus silencieux ; blocage. Liste de blocage chiffrée dans le coffre du compte. | Conseillé |
| 3 | Vérifier un contact | Code stable par paire de comptes, QR à scanner en face à face, mots à lire pendant un appel. Extension du code par membre qui existe déjà dans les discussions. Calculé dans le moteur Rust, avec vecteurs communs. | Conseillé |
| 4 | Alerte de changement de clé | Si la clé d'un contact vérifié change, l'envoi est bloqué jusqu'à ce qu'on ait vu l'alerte. | Conseillé |
| 5 | Vue unique | Photo ou vidéo qui s'ouvre une fois puis s'efface, en plus des règles d'effacement. | Conseillé |
| 6 | Note à soi-même | Messages et fichiers entre ses deux appareils (rejoint le partage de fichiers). | Conseillé |
| 7 | Recherche et épinglés | Recherche dans les messages et messages épinglés, entièrement sur l'appareil. | Conseillé |
| 8 | Discussion à deux | Entre contacts, durable, messages éphémères, sur MLS (validée le 13 décembre, à concevoir). | Conseillé |

## Sécurité (serveur et moteur)

| # | Option | Description | Avis |
|---|---|---|---|
| 9 | Test contre la rétrogradation | Test bloquant : toute suite MLS autre que 0x004E est refusée, côté moteur et côté serveur. | Conseillé |
| 10 | Journal d'administration infalsifiable | Journal des actions d'administration chaîné par HMAC, sans adresse IP : toute modification se voit. | Conseillé |

## Futures apps iOS et Android

| # | Option | Description | Avis |
|---|---|---|---|
| 11 | Notifications vides | Seulement « Nouveau message » ou « Appel entrant », sans nom ni texte ; contenu déchiffré sur l'appareil. Sur Android, UnifiedPush auto-hébergé possible (choix du propriétaire). | Apps |
| 12 | Écran protégé | Écran masqué dans le sélecteur d'apps ; captures bloquées sur Android (`FLAG_SECURE`). | Apps |
| 13 | Verrou biométrique | Empreinte ou visage, pour toute l'app ou pour une discussion. | Apps |
| 14 | Épinglage du certificat | Empreinte de la clé publique du serveur, avec une clé de secours. | Apps |
| 15 | Appels natifs | CallKit sur iPhone, notification d'appel VoIP **signée**. | Apps |

## Plus tard

| # | Option | Description | Avis |
|---|---|---|---|
| 16 | Changeur de voix | Transforme la voix d'un vocal avant l'envoi (WebAudio). Ne protège pas d'une vraie analyse de la voix : le dire honnêtement. | Plus tard |
| 17 | Trafic de couverture | Trames factices pour cacher le rythme des échanges. Coût élevé (quota, batterie) pour un gain limité. | Plus tard |

## À ne pas reprendre

Ce sont des faiblesses de Privixa :
- crypto faite à la main ;
- crypto différente entre iOS et Android ;
- serveur qui peut voir qui parle à qui ;
- adresses IP gardées ;
- code PIN cassable hors ligne ;
- détection de jailbreak et « effacement sécurisé » sur mémoire flash ;
- warrant canary qui bloque l'app ;
- annuaire de pseudos qu'on peut parcourir ;
- code PIN de contrainte ;
- sauvegarde de l'historique.

## Questions ouvertes

- Recherche par pseudo : avec ses protections (pseudo exact seulement, demande à accepter, limite par jour, réglage « Me trouver par mon pseudo »), activée ou désactivée par défaut ?
- Blocage silencieux : à confirmer.
