# Propositions pour aller plus loin (31 décembre 2026)

Demande du propriétaire : ce qui gêne, ce qu'il faut améliorer, ce que les autres ne font pas. Rien n'est décidé ici.
« Rare » veut dire : pas trouvé dans notre comparaison (`docs/recherche/Concurrents, ce qui nous manque.md`), sans preuve qu'aucune app ne le fait.

## Ce qui me gêne aujourd'hui

1. **L'app n'existe qu'en maquette.** Chaque option ajoutée est à coder et tester deux fois. Après ce tri, figer la première version.
2. **« Peut te chercher » peut échouer sans prévenir** : téléphone éteint, app fermée de force, autorisation de position retirée. Voir 1 ci-dessous.
3. **Les partages sont dispersés** : position, Moments, enregistrements, arrivées. Personne ne sait d'un coup d'œil ce qu'il montre. Voir 3.
4. **La carte dépend des groupes chiffrés**, pas encore codés dans le moteur. C'est le prochain gros morceau.

## À faire d'abord (conseillé)

| # | Idée | Ce que ça apporte | Effort | Limite honnête |
|---|---|---|---|---|
| 1 | **Suis-je trouvable ?** Un voyant vert ou orange sur la Carte, et le réglage à corriger en un geste | La fonction phare marche le jour où on en a besoin | Petit | Un téléphone éteint reste introuvable |
| 2 | **Dernier signe de vie** : vers 5 % de batterie, la position part seule aux personnes qui peuvent me chercher | Répond au cas le plus courant : batterie vide | Petit | Pas si le téléphone est éteint d'un coup |
| 3 | **Qui voit quoi de moi** : une page, tout ce que je partage, avec qui, un bouton pour couper chaque ligne | Confidentialité visible, pas cachée dans les réglages | Petit | Aucune |
| 4 | **Je rentre** : un geste ; la famille voit l'heure d'arrivée ; ça se ferme seul à la maison ; en cas d'arrêt anormal, l'app me demande, puis prévient | À réunir avec le rendez-vous sûr (D42-158), déjà voulu | Moyen | Fausses alertes à régler sur de vrais trajets |
| 5 | **On se rejoint** : une carte temporaire dans n'importe quelle discussion, l'heure d'arrivée de chacun, fermée quand tout le monde est là | Utile chaque semaine, entre amis aussi | Moyen | iPhone : position moins fréquente si l'app est fermée |

## Ensuite

| # | Idée | Ce que ça apporte | Effort |
|---|---|---|---|
| 6 | **Position au quartier près**, au choix pour chaque groupe | Les amis savent que je suis en ville, pas dans quelle rue | Petit |
| 7 | **C'est bien toi ?, pendant un appel** : l'autre confirme par Face ID, un signe vert s'affiche | Contre les voix imitées par une machine ; existe déjà dans la discussion (D42-147) | Petit |
| 8 | ~~Flou automatique des visages~~ : retenu (D42-270) | | |
| 9 | **Carte sans réseau** : la zone autour de chez moi gardée sur le téléphone | Marche en montagne, en panne de réseau | Moyen |
| 10 | **Message qui s'ouvre sur place** : « regarde sous le pot » se lit en arrivant | Rare, utile et amusant ; le lieu reste sur le téléphone | Moyen |
| 11 | **Quand tu es libre** : mon message attend que l'autre sorte de « Ne pas déranger » pour sonner | Respect du temps de l'autre, sans lui demander | Petit |
| 12 | **Texte d'un appel enregistré**, fait sur le téléphone | Retrouver une adresse dite à l'oral | Moyen |

## Appareil photo

| Idée | Ce que ça apporte | Effort |
|---|---|---|
| **Scanner un document** : bords redressés, plusieurs pages, un seul PDF | Papier d'école, facture, contrat, sans autre app | Moyen |
| **Cacher les numéros** : plaque, carte bancaire, adresse trouvés et floutés comme les visages | Évite une fuite par inattention | Moyen |
| **Minuteur 3 s ou 10 s** | Photo de groupe avec soi dedans | Petit |
| **Lire un QR code** depuis le même appareil photo | Ajouter un contact sans chercher le bon écran | Petit |
| **Ajouter le lieu et l'heure sur l'image**, au choix, jamais par défaut | Constat, état des lieux, livraison | Petit |

## À ne pas faire

Filtres de visage, GIF, note vidéo ronde, compteurs publics, IA sur nos serveurs, recherche à l'insu de la personne.
