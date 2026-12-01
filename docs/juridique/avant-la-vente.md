# Avant la première vente réelle (offres Plus et Pro)

25 novembre 2026. **À faire relire par l'avocat.** Décision du propriétaire du même jour : les pages du site restent simples (éditeur anonyme, aucun champ d'identité à compléter). Ce qui suit doit être ajouté **avant** de passer `SHH_PAIEMENT` à `"1"` (`deploy/compose.yaml`) ; conception du paiement §9 et §13.

## Pourquoi (gravité élevée)

Vendre fait de l'éditeur un professionnel. L'anonymat de la LCEN (art. 1-1, II) ne vaut que pour une personne physique **non professionnelle** : dès la première vente, les mentions légales doivent donner l'identité de l'éditeur (LCEN art. 1-1, I), et les conditions de vente les informations précontractuelles du Code de la consommation (L111-1, L221-5). Ouvrir le paiement avec les pages d'aujourd'hui serait non conforme.

## Informations à fournir par le propriétaire

1. Nom et prénom, ou dénomination sociale, de l'éditeur et vendeur.
2. Statut juridique (micro-entreprise, EI, SASU, EURL…) et, pour une société, capital social.
3. Adresse (siège ou domicile professionnel ; une domiciliation est possible).
4. Numéro d'immatriculation : SIREN/SIRET, et RCS ou inscription au registre national des entreprises (RNE).
5. Confirmation de la franchise en base de TVA (art. 293 B du CGI) : depuis D42-53 (1er décembre 2026), le site ne gère plus de TVA ; la note de vente porte la mention « TVA non applicable, art. 293 B du CGI », sans numéro de TVA intracommunautaire.
6. Directeur de la publication (en principe l'éditeur lui-même).
7. Téléphone de contact (exigé par la LCEN pour les professionnels : « coordonnées téléphoniques »), en plus de contact@shhgone.com.
8. Médiateur de la consommation (obligatoire, L612-1) : nom, adresse postale et site web du médiateur choisi, après adhésion.
9. Texte définitif de la renonciation au droit de rétractation et choix DP-10 (renonciation obligatoire, ou accès sans renonciation avec remboursement au prorata), après avis de l'avocat (voir plus bas).
10. Mentions de la note de vente (`VENDEUR`, `web/src/paiement/note.ts`) et série continue des numéros de facture dans l'outil comptable.
11. Fournisseur du stockage des sauvegardes (nom, pays), pour le registre et la page Confidentialité.

## Ce qui sera ajouté au site, une fois ces informations reçues

- Mentions légales : identité complète de l'éditeur et vendeur (points 1 à 7), à la place de la phrase sur l'anonymat ; retrait du bandeau « En cours de rédaction » après relecture de l'avocat.
- Conditions de vente (page Conditions, section « Offres payantes : conditions de vente ») : identité du vendeur, médiateur de la consommation (point 8), texte définitif de la rétractation (point 9).
- Registre des traitements : responsable du traitement identifié, fournisseur des sauvegardes.

## Points à faire trancher par l'avocat

- **Rétractation** : un abonnement d'accès est-il un « contenu numérique » (L221-28 13°, renonciation possible) ou un « service numérique » (L221-28 1° : exclusion seulement s'il est pleinement exécuté ; sinon L221-25 : rétractation possible, paiement au prorata) ? La page Offres demande aujourd'hui une renonciation obligatoire pour payer.
- **Plateforme européenne de règlement en ligne des litiges (RLL)** : supprimée le 20 juillet 2025 (règlement (UE) 2024/3228) ; ne plus la citer. À confirmer.
- Anonymat de l'éditeur tant que rien n'est vendu, alors que la page Offres est publique (paiement fermé, « Bientôt ») : acceptable ?
- Conservation des données de connexion (décret 2021-1362 art. 8, décret 2025-980) : question déjà ouverte (spécification §17.1).
- Paiement par OxaPay (D42-54, 1er décembre 2026 ; BTCPay Server abandonné), par redirection : OxaPay, tiers, voit sur sa page l'adresse IP et le navigateur de l'acheteur, ce qu'il y saisit, la transaction et les portefeuilles ; nous ne lui envoyons ni nom ni e-mail (identifiant de commande, prix, offre). **À vérifier avant la première vente** : pays d'établissement et statut réglementaire d'OxaPay, ses conditions d'utilisation (activités permises, gel de fonds, litiges) et sa politique de confidentialité (responsable de traitement, transferts hors UE) ; mentions de la page Confidentialité, conditions de vente et registre des traitements à relire avec l'avocat.
- **Paiement en cryptomonnaie seulement (D42-44), à voir avec le comptable avant la vente** : cryptomonnaies encaissées à valoriser en euros au jour du paiement ; statut de l'USDT au regard du règlement MiCA.
- **Franchise en base de TVA, sans réglage (D42-53, décision du propriétaire du 1er décembre ; gravité moyenne)** : le site ne gère plus aucune TVA (prix sans TVA, mention de l'art. 293 B du CGI). La franchise ne vaut que **sous le seuil de chiffre d'affaires de l'article 293 B** ; au-delà, la TVA est due, quel que soit le moyen de paiement (cryptomonnaie comprise), et pour un service numérique vendu à un particulier elle dépend de son pays (le site ne le demande plus, D42-45). **À valider par le comptable avant l'ouverture des ventes** ; dépasser le seuil demanderait une nouvelle décision et du code (régime de TVA, note de vente).
- Déclaration ANSSI du moyen de cryptologie (spécification §17), avant l'ouverture au public.
- Le jour de la vente : retirer l'étiquette « bientôt » de Plus et Pro dans le bloc des offres de l'accueil et de la page d'envoi (`web/src/ui/OffersStrip.svelte`) ; elle est écrite en dur, parce que l'accueil ne fait aucune requête au serveur.
