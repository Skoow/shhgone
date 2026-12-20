# Android — Data Safety (Play Console)

Ce document décrit les informations à saisir dans le formulaire **Play Console > Data Safety** pour l'application Privixa.

---

## Section 1 — Données collectées

### Identifiants

| Champ | Valeur |
|-------|--------|
| Type de données | Identifiants d'application (pseudonyme / User ID) |
| Collecté | Oui |
| Partagé avec des tiers | Non |
| Traitement effectué | Fonctionnalité de l'application (routage des messages) |
| Obligatoire | Oui (requis pour utiliser l'application) |
| Utilisé à des fins de tracking | Non |

### Autres données

Aucune autre donnée n'est collectée. En particulier :

- Pas de nom réel, adresse e-mail, ou numéro de téléphone.
- Pas de contacts téléphoniques.
- Pas de localisation.
- Pas d'identifiants publicitaires.
- Pas de données d'utilisation (analytics).
- Pas de données de crash report avec contexte utilisateur.

---

## Section 2 — Partage de données

**Aucune donnée n'est partagée avec des tiers** à des fins commerciales, publicitaires ou analytiques.

---

## Section 3 — Pratiques de sécurité

| Pratique | Valeur |
|----------|--------|
| Les données sont chiffrées en transit | Oui (TLS 1.3 + E2EE PQXDH/Double Ratchet) |
| Les données sont chiffrées au repos (côté serveur) | Oui — uniquement du ciphertext (le serveur ne peut pas déchiffrer) |
| Vous respectez la Politique des données utilisateurs Google Play | Oui |
| Les utilisateurs peuvent demander la suppression de leurs données | Oui — bouton "Supprimer mon compte" dans l'application ou demande par e-mail à `dpo@privixa.app` |

---

## Section 4 — Notes complémentaires

- L'application ne contient **aucun SDK d'analytics ou de tracking** (pas Firebase Analytics, pas Crashlytics full-context, pas Mixpanel, etc.).
- Les notifications push reçoivent des **notifications silencieuses uniquement** (pas de contenu déchiffré dans le payload FCM).
- Le token FCM est stocké côté serveur pour la durée du compte et supprimé lors de la suppression du compte ou lors de l'invalidation par FCM.
