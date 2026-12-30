# Plan de continuité : si le propriétaire est injoignable

Écrit le 25 décembre 2026, mis à jour le 30 décembre 2026 (ancien service retiré, D42-216). À relire tous les 6 mois (prochaine fois : juin 2027).
Ce dépôt est public : ce fichier ne contient aucun nom, aucun accès, aucun emplacement. Tout cela va dans l'enveloppe
(§3), sur papier, jamais ici ni dans une conversation.

## 1. Ce qui se passe sans personne

| Quoi | Sans intervention |
|---|---|
| Site et serveur | Continuent de tourner. |
| Messages en attente de la messagerie | S'effacent après 7 jours au plus. |
| Partages et salons | Service retiré le 30 décembre 2026. Encore en ligne jusqu'à l'installation de la version suivante, qui efface leurs données ; d'ici là, ils s'effacent à l'heure prévue. |
| Certificats | Se renouvellent seuls. |
| Sauvegarde des comptes | Part chaque jour, gardée 30 jours. |
| Redémarrage de la machine | **Le site reste coupé** : le volume chiffré attend la phrase de passe du propriétaire. Voulu. |
| Faille à corriger | **Personne ne publie** : l'étiquette d'une version est posée par le propriétaire. |
| Signalements et autorités | **Personne ne répond**, alors que des délais légaux courent. |
| Serveur, domaine, e-mail | S'arrêtent au premier paiement refusé. |

## 2. Ce qui ne doit pas dépendre d'une seule personne ou d'un seul appareil

À faire par le propriétaire :

- domaine : renouvellement automatique, payé plusieurs années d'avance, carte valable ;
- hébergeur, stockage des sauvegardes et boîte mail : paiement automatique, carte valable ;
- GitHub, registraire, hébergeur, boîte mail, comptes Apple et Google (plus tard) : une deuxième clé d'accès et les codes
  de secours, rangés ailleurs que le téléphone ;
- phrase du volume, clé du serveur et clé privée des sauvegardes : une copie hors ligne chacune, la clé du serveur et
  celle des sauvegardes à deux endroits différents (`deploy/README.md` §12).

## 3. L'enveloppe et la personne de confiance

Une personne choisie par le propriétaire sait que l'enveloppe existe et quand l'ouvrir. Dedans, sur papier :

- la liste des services et comment y entrer ;
- où se trouvent les copies hors ligne du §2, sans mettre au même endroit les deux clés qui ouvrent une sauvegarde ;
- qui prévenir : une personne technique, un avocat ;
- ce plan, et l'ordre des gestes du §4.

L'enveloppe est scellée, datée, refaite après chaque changement d'accès. Une enveloppe ouverte sans raison : tous les accès
sont changés.

## 4. Selon la durée d'absence

| Absence | À faire |
|---|---|
| Moins de 48 h | Rien. |
| 2 jours à 1 semaine | La personne de confiance lit la boîte de contact, pour les signalements et les autorités. |
| 1 à 4 semaines | Elle ouvre l'enveloppe, vérifie les paiements et prévient la personne technique. Machine redémarrée : le site peut rester coupé, rien n'est perdu pour les comptes. |
| Plus d'un mois | Avis sur le site, puis fermeture propre si personne ne reprend : créations arrêtées, délai annoncé, données effacées, domaine gardé pour qu'un tiers ne le reprenne pas. |
| Décès | L'avocat, avec la personne de confiance : reprise par quelqu'un, ou fermeture propre. |

## 5. Ce que la personne de confiance ne fait jamais

- Publier une version, ni accepter une modification du code. Seule la personne technique peut corriger une faille grave,
  avec les verrous habituels.
- Donner un accès ou une clé à qui que ce soit, même pressant : une demande d'autorité passe par l'avocat.
- Annoncer « tout va bien » sous la contrainte. Le silence vaut mieux qu'un message faux.

En cas de doute sur la sécurité du serveur : couper le site, puis `deploy/README.md` §6.
