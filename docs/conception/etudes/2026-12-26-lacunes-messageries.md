# Lacunes des autres messageries, et ce qu'on en fait (26 décembre 2026)

Demande du propriétaire : relever ce qui manque ailleurs et le corriger chez nous.

**Fiabilité.** Quatre recherches. Seuls des tickets GitHub ont été lus ; le reste vient d'extraits d'un moteur de recherche. Ni Reddit,
ni avis des magasins, ni vidéos, ni livres. Rouvrir chaque source avant de citer un chiffre en public. « Prévu » veut dire décidé ou
codé dans le moteur : aucun écran d'app n'existe.

| Ce qui ne va pas ailleurs | Chez nous |
|---|---|
| Compte volé par un faux support ou un appareil relié en secret (Signal, WhatsApp) : [FBI et CISA, juin 2026](https://www.ic3.gov/psa/2026/psa260626), [C4, mars 2026](https://www.cert.ssi.gouv.fr/uploads/20260320_NP_C4_Alerte_Ciblage_messagerie_instantanee.pdf) | Ni SMS, ni appareil relié. Ajouté : code à comparer (D42-164), clé jamais envoyable (D42-176) |
| Notifications en retard, appels muets : [Signal, ticket 14326](https://github.com/signalapp/Signal-Android/issues/14326), SimpleX, Session, Element | À prouver sur de vrais téléphones. Ajouté : page d'essai (D42-176) |
| Banni par erreur, sans humain (Meta) : [The Next Web, juillet 2026](https://thenextweb.com/news/meta-ai-moderation-account-bans) | Changé : motif, recours, 7 jours (D42-167) |
| Arnaques et faux comptes : [FTC, avril 2026](https://www.ftc.gov/news-events/data-visualizations/data-spotlight/2026/04/reported-losses-scams-social-media-eight-times-higher-2020) | Demande obligatoire, « C'est bien toi ? ». Ajouté : avertissement (D42-176), marque « jetable » (D42-170) |
| Numéro obligatoire, annuaire listable (WhatsApp) : [NDSS 2026](https://www.ndss-symposium.org/ndss-paper/hey-there-you-are-using-whatsapp-enumerating-three-billion-accounts-for-security-and-privacy/) | Ni numéro ni e-mail ; recherche limitée |
| Messages effacés retrouvés dans les notifications d'un iPhone : [TechCrunch, avril 2026](https://techcrunch.com/2026/04/22/apple-fixes-bug-that-cops-used-to-extract-deleted-chat-messages-from-iphones) | Jamais de texte dans une notification (D42-173) |
| Pression du « vu » | Changé : on peut le couper (D42-168) |
| L'effacement protège aussi celui qui menace | Changé : captures permises, l'autre est prévenu (D42-169). Limite : bloquer efface toujours tout |
| Position utilisée pour contrôler un proche | Changé : la personne suivie est alertée (D42-171) |
| Chiffrement absent ou retiré (Instagram, mai 2026), publicité, IA imposée | Chiffré partout, ni publicité ni IA |
| Lecteurs d'écran et taille du texte mal suivis | Rien n'était écrit. Ajouté : règle pour les apps (D42-176) |
| Messages perdus en changeant de téléphone | Transfert par QR à construire ; téléphone perdu : messages perdus |
| Apps qui ferment faute d'argent (Session menacée, Briar en pause) | Offre Confort (D42-174) |

**À ne plus dire.** « Les autres exigent un numéro » : Threema, Session, SimpleX, Olvid et Briar n'en exigent pas, et Signal essaie une
inscription payante sans numéro. « Audit indépendant » : seulement après un vrai audit par des personnes extérieures.

**Ce qu'aucune app ne résout, la nôtre comprise.** Une personne convaincue de donner sa clé ; la photo d'un écran ; un téléphone infecté
ou ouvert de force ; Apple et Google, qui voient l'heure des notifications ; faire venir ses proches.

**À ne pas faire.** Contrôle parental, mode senior, coffre de preuves, sauvegarde des messages en ligne, lien avec WhatsApp.

**À demander au juriste.** Règlement européen sur la cyberrésilience (faille exploitée à signaler sous 24 h depuis septembre 2026) ;
accessibilité (petites structures peut-être exemptées).

**Risque signalé.** Le propriétaire a choisi de sortir toutes les fonctions d'un coup (D42-175) ; Element a déçu avec des fonctions
restées à l'essai. À compenser par des essais sur de vrais téléphones, fonction par fonction.
