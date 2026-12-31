# Relecture complète, une fois pour toutes

But : que chaque fichier soit lu en entier, une fois, avec la même liste d'attaques, au lieu de passages au hasard.

- **Lu** : le fichier entier, par quelqu'un qui ne l'a pas écrit, avec la liste de `2026-12-26-audit-securite.md` §6 et les règles du projet.
- Un défaut trouvé : un essai qui échoue, la correction, puis la recherche du même défaut partout ailleurs.
- Une partie lue ne se relit que si elle change, et seulement ce qui a changé.
- Une ligne sans date n'est pas lue entière, même si des passages l'ont été.

| Partie | Lignes | Lue entière |
| --- | --- | --- |
| `engine/core`, `engine/wasm` | 3 700 | 31 décembre 2026, rien de grave |
| `engine/salon` | 17 700 | 31 décembre 2026, deux points à régler avant les groupes |
| `engine/messagerie` | 21 600 | 31 décembre 2026, un défaut élevé, deux moyens, quatre faibles ; tous corrigés sauf un faible (demandes croisées après un refus, à décider) |
| `server/internal/compte`, `limits`, `telephone` | 6 100 | 31 décembre 2026 |
| `server/internal/boites`, `store`, `blob`, `segments`, `janitor` | 4 000 | 31 décembre 2026 |
| `server/internal/api`, `config` et `server/cmd` | 6 800 | 31 décembre 2026 |
| `server/internal/annuaire`, `privacypass`, `token`, `attestation`, `captcha` | 2 400 | 31 décembre 2026 |
| `server/internal/adminui`, `historique`, `usage`, `maintenance` | 2 900 | 31 décembre 2026 |
| `web/src`, `server/internal/adminui/page` | 16 700, 2 400 | 31 décembre 2026, cinq moyens, six faibles, corrigés |
| `deploy`, `.github`, Dockerfile, Makefile (sauf les bancs `test-*.sh`) | 17 000 | 31 décembre 2026, un défaut élevé, deux consignes, quatre faibles : corrigés |

Paquets du serveur : un défaut moyen (points de reprise hors du plafond du jour) et sept faibles, corrigés le même jour.

Test d'intrusion du serveur local (31 décembre 2026) : `go vet` et `go test -race ./...` au vert ; fuzz court (≈ 30 s chacun) de `LireDemande`, `Servir`, `token.Check`, attestations Apple et Google, JSON, `secret`, version d'app, sans panique ; vrai binaire attaqué par requêtes brutes (en-têtes de sécurité présents, en-tête de 64 Kio → 431, route inconnue et traversée de chemin → 404, POST intersite → 403 `cross_site`, tableau de bord isolé : jeton absent, faux, écouteur public et `Host` étranger → 404 identiques, bon jeton sans fuite de délai). Aucun nouveau défaut ; une limite connue laissée telle quelle (mémoire d'un message WebSocket fragmenté inachevé, ≈ 66 Kio, bornée par le délai de 10 s avant laissez-passer puis par le quota de l'appareil).
