# Avant la première vente réelle (offres Plus et Pro)

> **Arrêté le 30 décembre 2026 (D42-216)** : les offres Plus et Pro et le paiement sur le site sont retirés du code ; aucun prestataire n'était branché (D42-121). Les fichiers, tests et réglages du paiement cités plus bas n'existent plus. Ce texte est gardé pour l'historique. Restent à faire, sans attendre une vente : l'identité de l'éditeur (points 1 à 4, 6 et 7), le stockage des sauvegardes (11), la conservation des données de connexion et la déclaration à l'ANSSI. Une vente dans l'app (offre Confort, D42-180, par Apple et Google) demandera sa propre liste, à faire avec l'avocat.

## Liste pour l'offre Confort (31 décembre 2026, 3,50 € par mois, renouvelée toute seule)

Relecture de la session, à confirmer par l'avocat. Rien n'est vendu aujourd'hui.

1. **Rétractation en ligne (gravité élevée).** Obligatoire depuis le 19 juin 2026 pour un contrat conclu en ligne (ordonnance 2026-2, décret
   2026-3 ; C. conso. L221-21, D221-5) : une fonction gratuite, visible, « renoncer au contrat ici », puis une confirmation. À prévoir sur le
   site si on y vend. Dans l'app, à trancher : Apple et Google la fournissent-ils, ou nous ?
2. **Résiliation en ligne** (C. conso. L215-1-1, à vérifier) et rappel avant un renouvellement (L215-1, à vérifier).
3. **Avant l'achat** : vendeur, prix par mois taxes comprises, renouvellement, façon d'arrêter, médiateur. « i » et petit texte ne suffisent pas.
4. **Abonnement arrêté** : dire que la deuxième identité fixe passe hors ligne (D42-181).
5. **TVA** : qui la doit, Apple, Google ou nous ? Comptable.
6. L'identité du vendeur (points 1 à 7 ci-dessous) reste le premier blocage.

25 novembre 2026, mis à jour le 1er décembre 2026 (revue juridique) et le 2 décembre 2026 (D42-56 : rétractation retirée des pages, renonciation expresse par la case d'achat, mention « micro-entreprise » retirée). **À faire relire par l'avocat.** L'éditeur est un entrepreneur individuel (EI, franchise en base de TVA) : il ne peut pas rester anonyme (LCEN art. 1-1, I ; C. com. R526-26). Les mentions légales, la note de vente et la page Confidentialité portent donc des **emplacements visibles** `[À COMPLÉTER : …]` (et `[à vérifier : …]`, `[à désigner, …]`), et le bandeau « En cours de rédaction » reste sur les mentions légales tant qu'il en existe. Ce qui suit doit être fait **avant** de brancher un prestataire de paiement (vente ouverte) ; conception du paiement §9 et §13.

**Contrôle automatique** : `web/src/routes/pages/content.test.ts` (« emplacements à compléter ») échoue si un emplacement apparaît dans une page ou un texte de l'interface, et fige la liste exacte de ceux de la note de vente ; avant d'ouvrir la vente, lancer `cd web && SHH_PAIEMENT=1 npx vitest run src/routes/pages` : il échoue tant qu'il en reste un dans la note. `deploy/commun.sh` refuse aussi la vente réelle tant que la note en contient.

## Pourquoi (gravité élevée)

L'éditeur est un professionnel (entrepreneur individuel). L'anonymat de la LCEN (art. 1-1, II) ne vaut que pour une personne physique **non professionnelle** : les mentions légales doivent donner l'identité de l'éditeur (LCEN art. 1-1, I ; nom suivi de « EI », C. com. R526-26), et les conditions de vente les informations précontractuelles du Code de la consommation (L111-1, L221-5). **Gravité élevée** : les emplacements doivent être remplis avant l'ouverture au public, pas seulement avant la vente (la page Offres est déjà publique).

## Informations à fournir par le propriétaire

1. Nom et prénom, ou dénomination sociale, de l'éditeur et vendeur.
2. Statut juridique (micro-entreprise, EI, SASU, EURL…) et, pour une société, capital social.
3. Adresse (siège ou domicile professionnel ; une domiciliation est possible).
4. Numéro d'immatriculation : SIREN/SIRET, et RCS ou inscription au registre national des entreprises (RNE).
5. Confirmation de la franchise en base de TVA (art. 293 B du CGI) : depuis D42-53 (1er décembre 2026), le site ne gère plus de TVA ; la note de vente porte la mention « TVA non applicable, art. 293 B du CGI », sans numéro de TVA intracommunautaire.
6. Directeur de la publication (en principe l'éditeur lui-même).
7. Téléphone de contact (exigé par la LCEN pour les professionnels : « coordonnées téléphoniques »), en plus de contact@shhgone.com.
8. Médiateur de la consommation (obligatoire, L612-1) : nom, adresse postale et site web du médiateur choisi, après adhésion.
9. Rétractation : **retirée des pages par D42-56** (2 décembre 2026, décision du propriétaire ; annule le point (1) de D42-55) : plus de paragraphe ni de formulaire type sur la page Conditions, la case d'achat (non cochée d'avance) vaut demande d'exécution immédiate et renonciation expresse au droit de rétractation (« Je demande que l'offre commence dès le paiement et je renonce expressément à mon droit de rétractation. »), confirmée dans la note de vente. **Gravité élevée, légal** : le droit de rétractation de 14 jours existe par la loi (L221-18) ; sans l'information préalable de l'article L221-5 dans les conditions, la renonciation peut être contestée, le délai est prolongé de 12 mois (L221-20) et, sans les mentions exigées, le consommateur qui se rétracte ne doit rien pour la période écoulée (L221-25). Correction proposée : dire dans les conditions que le droit existe et qu'il est perdu par la demande d'exécution immédiate et la renonciation (L221-28 13°), ou faire valider ce choix par l'avocat **avant** d'ouvrir la vente. Reste à faire par le propriétaire dans tous les cas : une procédure de remboursement (chez le prestataire, révocation du pass à la main) et sa trace comptable.
10. Mentions de la note de vente (`VENDEUR`, `web/src/paiement/note.ts`) et série continue des numéros de facture dans l'outil comptable.
11. Fournisseur du stockage des sauvegardes (nom, pays **dans l'UE**), pour le registre et la page Confidentialité.
12. Centre de données OVH du serveur (Gravelines, Roubaix ou Strasbourg : spécification §17.1), pour les mentions légales ; l'ancien texte disait « Strasbourg » sans source dans le dépôt.
13. Prestataire de paiement (à choisir, D42-121) : nom, pays d'établissement et garanties d'un éventuel transfert hors UE, pour la page Confidentialité.

Emplacements retirés des pages le 2 décembre 2026 (décision du propriétaire) : les mentions légales disent seulement « Shhgone est édité par un entrepreneur individuel (EI) », le directeur de la publication est « l'éditeur », l'hébergeur est OVH SAS sans centre de données, les sauvegardes sont chez « un hébergeur établi dans l'Union européenne ». Les informations des points 1 à 7 et 11 à 13 restent à fournir et à ajouter aux pages (identité de l'éditeur exigée par la LCEN, art. 1-1, I). Note de vente : emplacements retirés aussi le 3 décembre 2026 (D42-98, décision du propriétaire) ; elle désigne le vendeur comme les mentions légales. **Risque légal (gravité élevée)** : nom, adresse, SIREN et numéro de série continue sont exigés sur une note de vente (C. com. R526-26, L441-9 ; CGI art. 242 nonies A) ; à rétablir avant la première vente réelle, ou à faire valider par l'avocat.

## Ce qui sera ajouté au site, une fois ces informations reçues

- Mentions légales : ajouter l'identité de l'éditeur (points 1 à 7 ; emplacements retirés des pages le 2 décembre) ; bandeau « En cours de rédaction » retiré le 2 décembre.
- Conditions de vente : médiateur de la consommation (point 8 ; **pas encore sur la page**). Le vendeur y est désigné par renvoi aux mentions légales (la page Conditions ne porte aucune coordonnée, règle de `ui-e2e/pages.spec.ts`)  : **à valider par l'avocat**.
- Registre des traitements : identité du responsable, fournisseur des sauvegardes, nom et pays du prestataire de paiement.

## Points à faire trancher par l'avocat

- **Rétractation** : D42-55 (rétractation au prorata, L221-25, avec formulaire type) annulée pour ce point par D42-56 (2 décembre : rétractation retirée des pages) ; renonciation par la case, sans information dans les conditions : risque de L221-20 et L221-25 (point 9) à trancher, et texte de la case, des conditions (« Hors garantie légale, une période commencée n'est pas remboursée. ») et de la note de vente à relire.
- **Frais** du prestataire de paiement : à sa charge ou à la nôtre, à vérifier dans ses conditions ; le prix payé doit être le prix affiché.
- **Plateforme européenne de règlement en ligne des litiges (RLL)** : supprimée le 20 juillet 2025 (règlement (UE) 2024/3228) ; plus citée nulle part (test dans `content.test.ts`).
- Conservation des données de connexion (décret 2021-1362 art. 8, décret 2025-980) : question déjà ouverte (spécification §17.1).
- **Prestataire de paiement (à choisir, D42-121)**, par redirection : tiers, il verra sur sa page l'adresse IP et le navigateur de l'acheteur, ce qu'il y saisit et la transaction ; nous ne lui enverrons ni nom ni e-mail (identifiant de commande, prix, offre). **À vérifier avant de le choisir** : pays d'établissement et statut réglementaire, conditions d'utilisation (activités permises, gel de fonds, litiges) et politique de confidentialité (responsable de traitement, transferts hors UE) ; page Confidentialité, conditions de vente et registre des traitements à compléter et à relire avec l'avocat.
- **Franchise en base de TVA, sans réglage (D42-53, décision du propriétaire du 1er décembre ; gravité moyenne)** : le site ne gère plus aucune TVA (prix sans TVA, mention de l'art. 293 B du CGI). La franchise ne vaut que **sous le seuil de chiffre d'affaires de l'article 293 B** ; au-delà, la TVA est due, et pour un service numérique vendu à un particulier elle dépend de son pays (le site ne le demande plus, D42-45). **À valider par le comptable avant l'ouverture des ventes** ; dépasser le seuil demanderait une nouvelle décision et du code (régime de TVA, note de vente).
- Déclaration ANSSI du moyen de cryptologie (spécification §17), avant l'ouverture au public.
- Le jour de la vente : retirer l'étiquette « bientôt » de Plus et Pro dans le bloc des offres de l'accueil et de la page d'envoi (`web/src/ui/OffersStrip.svelte`) ; elle est écrite en dur, parce que l'accueil ne fait aucune requête au serveur.
