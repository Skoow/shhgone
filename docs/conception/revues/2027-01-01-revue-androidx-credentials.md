# Revue de chaîne d'approvisionnement : `androidx.credentials` (1er janvier 2027)

> Accord du coordinateur du projet, 1er janvier 2027 : l'ajouter après ce contrôle, pour ouvrir l'inscription avant Android 14. À
> confirmer par le propriétaire, comme toute dépendance. Seule bibliothèque Android de l'app.

**Décision : acceptée**, `androidx.credentials:credentials` et `androidx.credentials:credentials-play-services-auth` = **1.6.0**,
versions exactes.

## 1. Fiche

| | |
|---|---|
| Publication | 8 avril 2026, `dl.google.com` |
| Empreintes | SHA-256 de chaque fichier dans `app/android/gradle/verification-metadata.xml` ; Gradle refuse tout autre octet |
| Relevé | par GitHub (workflow `telephones`, run 53127939091) : 542 dépendances, toutes de plus de 7 jours ; aucune ancienne empreinte n'a changé |
| Ajouts | 35 versions, la plus récente en dehors des deux ci-dessus du 27 mai 2025 |
| Licence | Apache-2.0 pour `androidx` ; conditions de Google, **sans code source publié**, pour `play-services-*` et `googleid` |

## 2. Ce que l'app en utilise

`CredentialManager`, pour créer et utiliser une passkey, dans `Plateforme.kt` seulement. Depuis Android 14, il passe par le gestionnaire du
système ; avant, par les services de Google du téléphone.

- **Lu** : le choix du chemin, la création et l'utilisation d'une passkey dans `credentials-play-services-auth` 1.6.0 (sept fichiers). La demande
  part telle quelle aux services de Google quand ils sont assez récents.
- **Pas lu** : le code des `play-services-*`, fermé. Il s'exécute dans l'app, comme chez toute app qui passe par eux.
- **Pas utilisé, mais tiré** : mots de passe, connexion par compte Google (`googleid`), restauration (`blockstore`), identités
  numériques (`identity-credentials`, encore en version alpha). L'app n'en appelle rien.
- **Manifeste fusionné, lu dans la CI** : aucune permission réseau ou de compte en plus. Retirés : les permissions biométriques et la connexion par
  compte Google, dont un service ouvert aux autres apps. Le reste de la bibliothèque n'est pas exporté.
- **Essayé sur émulateurs** : Android 16, la fenêtre de passkey du système s'ouvre ; Android 7 sans passkey, réponse « aucune », sans erreur.

## 3. Ce que Google apprend, et ce qui peut manquer

- Comme tout gestionnaire de passkeys, il voit le site, l'identifiant du compte et la sortie PRF, qu'il calcule. Il ne voit ni message, ni clé
  du compte. Rien n'en part vers notre serveur de plus qu'avant.
- **Services de Google anciens** (avant la version 24.12.17) : la création perd l'extension PRF. La passkey ouvre le compte, pas ses données ; la clé de
  récupération les ouvre.
- **Téléphone sans services de Google, avant Android 14** : pas de passkey.
- **App modifiée** : rien de neuf ; le serveur vérifie la signature de la passkey à chaque entrée.

## 4. À surveiller

- Montée de version : relever les empreintes (`empreintes=true`), dates de plus de 7 jours, relire cette fiche.
- Le jour où l'app exige Android 14, retirer les deux bibliothèques et reprendre l'interface du système.
- À essayer sur de vrais téléphones, avant et après Android 14 : création, connexion, sortie PRF.
