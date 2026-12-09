# Analyse d'impact sur la protection des données (AIPD, RGPD article 35)

22 novembre 2026, mis à jour le 1er décembre 2026 (revue juridique : paiement par OxaPay, salons gardés sur disque, accès offerts nommés, rapprochements par l'heure). **Projet à faire relire par l'avocat.** L'AIPD n'est peut-être pas obligatoire (pas de surveillance systématique, pas de données sensibles traitées en clair), mais elle est recommandée pour un service de messagerie et de partage de fichiers ouvert au public.

## 1. Description

Shhgone permet d'envoyer des fichiers et messages chiffrés de bout en bout par un lien qui s'efface, protégé en plus par un mot de passe si l'expéditeur l'active (facultatif, désactivé par défaut), et de discuter (texte, voix, vidéo) dans des salons temporaires. Le chiffrement se fait sur l'appareil ; le serveur ne garde que du contenu illisible et le minimum pour fonctionner (registre des traitements, T1 à T11).

## 2. Nécessité et proportionnalité

- Minimisation : aucune donnée de contenu, de nom de fichier, de clé ou de mot de passe en clair ; aucune adresse IP sur disque ; dates arrondies ; tout s'efface à l'échéance.
- Durées : la plus courte possible pour chaque traitement (revue du 22 novembre : pare-feu 30 min, sauvegardes 7 jours, portées à 30 jours le 9 décembre (D42-110), clés anti-abus remplacées chaque nuit).
- Information : pages Confidentialité, Conditions, Sécurité ; texte exact de ce qui est gardé.

## 3. Risques pour les personnes

| Risque | Source | Vraisemblance | Gravité | Mesures |
|---|---|---|---|---|
| Lecture d'un contenu par un tiers | piratage du serveur, hébergeur, réquisition | faible | importante | chiffrement de bout en bout : le serveur ne peut rien lire ; clé dans la partie du lien jamais envoyée |
| Identification d'un expéditeur ou d'un destinataire | adresses IP, métadonnées | faible | importante | aucune IP sur disque ; empreintes sous clé effacée chaque nuit ; appels par relais (les participants ne voient pas l'IP des autres) ; aucun journal |
| Lien et mot de passe interceptés | transmission par l'utilisateur | moyenne | importante | conseil d'utiliser deux canaux ; ouvertures limitées ; échéance ; 5 mots de passe faux détruisent le partage |
| Usurpation d'un pseudo dans un salon | membre malveillant | faible | modérée | pseudos uniques par compte ; sosies (I, l, 1 ; O, 0) confondus ; dispute entre anciens membres : aucun ne garde le pseudo ; codes de vérification |
| Contenu illicite diffusé | utilisateur | moyenne | importante | conditions, signalement, destruction immédiate, retrait sur demande des autorités, coopération (DSA, LCEN 6-1) |
| Perte de données de compte | incident | faible | modérée | sauvegarde chiffrée quotidienne, 30 jours (D42-110) |
| Lien public entre une transaction et un portefeuille | chaîne de blocs (registre public), analyse de chaîne | élevée pour qui paie | modérée | dit sur la page Confidentialité ; nous ne gardons ni montant ni adresse de portefeuille, seulement l'empreinte de la référence de paiement ; le pass ne relie pas l'achat aux partages (jetons anonymes) ; risque résiduel accepté : propre à la cryptomonnaie |
| Prestataire de paiement OxaPay (D42-54) : identité de l'acheteur reliée au pass et à l'offre | OxaPay voit l'adresse IP, le navigateur, ce qui est saisi, la transaction et les portefeuilles, et le numéro de commande ; pays d'établissement et garanties **non vérifiés** ; possible transfert hors UE | moyenne | modérée | redirection (aucun script tiers), ni nom ni e-mail envoyés ; dit sur les pages Confidentialité et Conditions ; **à vérifier avant la première vente** : pays, statut, conditions, politique de confidentialité, base d'un éventuel transfert hors UE (`avant-la-vente.md`) |
| Rapprochement par l'heure entre un pass, un compte et un salon | requêtes proches dans le temps (preuves anonymes prises au moment d'un partage ou d'un appel ; suppression du compte qui désactive d'abord l'offre ; appels ouverts par le créateur d'un salon, connu par son compte), avec peu d'utilisateurs | moyenne (peu d'acheteurs au début) | modérée | réserve de preuves refaite à une heure tirée au hasard ; état du pass lu au plus une fois par jour ; aucun journal ni heure gardés ; limites dites sur la page Confidentialité ; risque résiduel : un observateur du serveur en direct |
| Nom d'un accès offert | saisi par l'exploitant pour une personne qu'il connaît, gardé à côté de l'empreinte du pass (`noms_offerts`) et dans les sauvegardes de paiements.db (30 jours, D42-110) | faible | modérée (relie une personne nommée à son pass, donc à ses appels ouverts et à son état) | facultatif, réservé à l'exploitant, effacé avec le pass ; dit sur la page Confidentialité ; conseil : une note sans nom complet |
| Clé maîtresse des salons sur disque | piratage du serveur, saisie de la machine | faible | faible pour le contenu, modérée pour les métadonnées | le contenu des salons reste chiffré de bout en bout (MLS) : la clé maîtresse n'ouvre que la seconde couche (nombre de places, heure de réception et place de chaque message, règles d'effacement, empreintes des jetons des membres : `deploy/README.md`, « Ce que change la persistance ») ; fichier secret en lecture seule, sur le volume chiffré LUKS2, hors des sauvegardes ; tout s'efface à la fin du salon ; jamais sauvegardé |

## 4. Conclusion

Risque résiduel jugé faible au regard des mesures, sauf pour le paiement (lien public de la chaîne de blocs, prestataire OxaPay non vérifié) : risque modéré, accepté par l'acheteur informé, et à revoir avant la première vente. Point ouvert : conservation des données de connexion (décret 2021-1362, art. 8 ; décret 2025-980) — avis de l'avocat (spécification §17.1).
