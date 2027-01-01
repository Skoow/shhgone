# Chercher une adresse sans la donner (étude, 1er janvier 2027)

La carte reste Google Maps (décision du propriétaire). La question ici : quand une personne tape « 12 rue des Lilas », qui l'apprend ?

## Ce que chaque voie apprend sur la personne

| Voie | Qui reçoit l'adresse tapée | Hors ligne | Couverture |
| --- | --- | --- | --- |
| Recherche d'iOS | Apple, à chaque recherche | Non | Monde |
| Recherche d'Android | Le fournisseur du téléphone ; sur un téléphone avec les services Google, Google | Non | Monde |
| Base Adresse Nationale, cherchée sur le téléphone | Personne | Oui, une fois téléchargée | France |
| « Placer sur la carte » | Personne ne reçoit d'adresse ; Google voit la zone de carte affichée | Selon la carte gardée en mémoire | Monde |

- **iOS.** Apple écrit que `CLGeocoder` « works with a network-based service » et que son serveur « uses all the information provided to
  it » [1]. Le nombre de demandes est limité. Cette classe est remplacée par MapKit depuis iOS 26. `MKLocalSearchCompleter`
  lance une recherche pendant la frappe [2] : Apple recevrait même les adresses commencées.
- **Android.** Google écrit que `Geocoder` « may hit the network », qu'il peut être absent (`isPresent()`), et qu'il ne faut pas
  l'employer pour un usage lié à la sécurité des personnes [3]. La page ne dit pas qui répond. Le code source d'Android renvoie à un service
  hors du système, fourni en pratique par les services Google : c'est une déduction, pas une phrase de Google.
- **Google Maps, dans tous les cas.** La carte affichée dit à Google la zone regardée et l'adresse IP. Ne pas lui envoyer l'adresse
  tapée réduit ce qu'il apprend, sans l'annuler : zoomer sur une maison montre encore le quartier.

## La Base Adresse Nationale

- **Forme** : un fichier par département, mis à jour chaque jour [4].
- **Taille, lue sur la page de téléchargement** : format complet, 1,39 Go pour la France et 14,13 Mo pour l'Ain, compressés (10 septembre
  2025) [5] ; format simple, 732 Mo pour la France (30 janvier 2025) [6].
- **Dans l'app, ce serait moins** : il suffit du numéro, de la rue, de la commune et du point. Ce poids **n'est pas mesuré** ; à faire
  avant de décider, sur l'Ain, le Nord et Paris.
- **Licence** : Licence Ouverte selon nos notes (D42-275). La page officielle n'était pas joignable depuis la session : à relire, avec la
  mention de la source qu'elle demande.
- **Chemin** : notre serveur garde la copie et la donne par département. Il apprend quel département est demandé, jamais l'adresse. Le
  téléphone peut aussi demander deux ou trois départements voisins, pour en dire moins.
- **Limites** : la France seulement ; une adresse très récente peut manquer ; pas de nom de lieu (« Collège Jean-Moulin »), seulement des
  numéros et des rues ; une copie à renouveler, une fois par mois suffit.

## Recommandation

1. **« Placer sur la carte » d'abord, partout.** Aucun fichier, aucun service, tous les pays. C'est ce que montre la maquette : la carte
   glisse sous un repère fixe, le cercle de 50, 100 ou 200 m se voit.
2. **La Base Adresse Nationale ensuite, pour la France**, cherchée sur le téléphone, si la mesure donne un poids raisonnable par département
   (proposition : 10 Mo). Le fichier se télécharge au premier usage de la recherche, pas à l'installation.
3. **Jamais la recherche d'Apple ni de Google**, même en secours : la personne ne saurait pas quand son adresse part.

Hors de France, le champ « Adresse » reste un texte libre, écrit par la personne, et le point se place à la main.

**Conséquence à prévoir** : au-delà de 60 m de déplacement, la maquette réécrit l'adresse d'après le repère. Ce n'est possible qu'avec la base
sur le téléphone. Sans elle, l'adresse affichée devient « Point sur la carte ».

## Sources

1. <https://developer.apple.com/documentation/corelocation/clgeocoder>
2. <https://developer.apple.com/documentation/mapkit/mklocalsearchcompleter>
3. <https://developer.android.com/reference/android/location/Geocoder>
4. <https://doc.adresse.data.gouv.fr/docs/documentation-generale/utiliser-la-base-adresse-nationale/les-fichiers-de-la-base-adresse-nationale>
5. <https://adresse.data.gouv.fr/data/ban/adresses/2025-09-10/csv-bal>
6. <https://adresse.data.gouv.fr/data/ban/adresses/2025-01-29/csv>

Les pages 4 à 6 ont été lues par un moteur de recherche, pas ouvertes directement (réseau de la session fermé) : tailles à reprendre au moment
de la mesure.
