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
| `engine/messagerie` | 21 600 | en cours |
| `server/internal/compte`, `limits`, `telephone` | 6 100 | en cours |
| `server/internal/boites`, `store`, `blob`, `segments`, `janitor` | 4 000 | en cours |
| `server/internal/api`, `config` et `server/cmd` | 6 800 | en cours |
| `server/internal/annuaire`, `privacypass`, `token`, `attestation`, `captcha` | 2 400 | en cours |
| `server/internal/adminui`, `historique`, `usage`, `maintenance` | 2 900 | en cours |
| `web/src` | 16 700 | |
| `deploy`, `.github`, Dockerfile, Makefile (sauf les bancs `test-*.sh`) | 17 000 | 31 décembre 2026, un défaut élevé, deux consignes, quatre faibles : corrigés |
