# Essais manuels des appels (protocole court)

9 décembre 2026. À faire sur de **vrais appareils** : ce que les tests automatiques ne peuvent pas prouver (voir la fin). Les tests automatiques couvrent déjà Chromium, WebKit et Firefox de bureau entre eux, par le vrai relais (`web/ui-e2e/appel-matrice.spec.ts`).

## Préparer (une fois)

- Un salon, avec deux personnes A et B **sur deux appareils différents**, chacune avec un casque **ou** dans deux pièces différentes (sinon l'écho trompe : on s'entend soi-même).
- Le salon a au moins une offre Plus ou Pro sur un des deux appareils, ou alors l'essai tient en 2 minutes (appel gratuit).
- Noter pour chaque essai : appareils, navigateurs et versions, réseau (Wi-Fi, 4G/5G, Wi-Fi d'entreprise).

## Les essais, pour chaque paire d'appareils

Cocher chaque ligne **dans les deux sens** (A appelle B, puis B appelle A).

1. **Appel audio**
   - [ ] la sonnerie retentit chez B (sauf mode silencieux), « Décrocher » à gauche ;
   - [ ] A entend B **et** B entend A, sans écho ni hachure, dans les 3 secondes après « Décrocher » ;
   - [ ] aucun bandeau « Le navigateur n'a pas lancé le son de l'appel » ; s'il apparaît : toucher « Activer le son », et le son doit venir aussitôt (le noter) ;
   - [ ] le halo « qui parle » s'allume sur la bonne tuile.
2. **Appel vidéo**
   - [ ] chacun voit l'autre (image qui bouge, pas figée) et l'entend ;
   - [ ] l'image de soi est en miroir pour soi seulement.
3. **Caméra coupée pendant l'appel vidéo**
   - [ ] A coupe sa caméra : chez B, l'image de A est remplacée par son initiale ; **le son continue dans les deux sens** ;
   - [ ] B coupe aussi : plus d'image des deux côtés, l'appel continue en audio, son dans les deux sens ;
   - [ ] A rallume : B revoit A en moins de 5 s ; B rallume : A revoit B.
4. **Micro**
   - [ ] A coupe son micro : B n'entend plus A, voit « micro coupé » sur la tuile de A ; A entend toujours B ;
   - [ ] A réactive : B l'entend de nouveau. Puis pareil pour B.
5. **Sortie du son** (téléphone)
   - [ ] le son sort par l'écouteur ou le haut-parleur comme attendu ; le bouton « Son » change la sortie là où il est proposé ; avec des écouteurs Bluetooth branchés, le son y va.
6. **Arrière-plan** (téléphone)
   - [ ] pendant un appel audio, verrouiller l'écran 30 s : l'autre m'entend-il encore ? Est-ce que je l'entends encore ? (Noter : sur iPhone, la page peut être suspendue.)
   - [ ] revenir sur la page : son et image reviennent sans rappeler.
7. **Autorisations**
   - [ ] premier appel : la demande micro (et caméra en vidéo) s'affiche, une seule fois ;
   - [ ] refuser le micro : message clair, aucun appel ouvert ;
   - [ ] autoriser ensuite dans les réglages du navigateur : l'appel marche sans recharger, ou après rechargement (le noter).

## Paires à faire (cocher la case quand les 7 essais passent dans les deux sens)

| | iPhone Safari | iPhone Chrome | Android Chrome | Android Samsung Internet | Android Firefox | Windows Chrome/Edge | Windows Firefox | Mac Safari |
|---|---|---|---|---|---|---|---|---|
| **iPhone Safari** | [ ] (deux iPhone) | [ ] | [ ] | [ ] | [ ] | [ ] | [ ] | [ ] |
| **Android Chrome** | | | [ ] (deux Android) | [ ] | [ ] | [ ] | [ ] | [ ] |
| **Windows Chrome/Edge** | | | | | | [ ] | [ ] | [ ] |
| **Mac Safari** | | | | | | | | [ ] |

Priorité si le temps manque : iPhone ↔ iPhone, iPhone ↔ Android Chrome, iPhone ↔ ordinateur Chrome, Android ↔ ordinateur Firefox. Firefox iOS et Chrome iOS sont des WebKit comme Safari : un passage chacun suffit (iPhone Safari ↔ ce navigateur). Opera et Edge sont des Chromium : un passage chacun suffit.

## Réseaux difficiles (une paire suffit, par exemple iPhone ↔ ordinateur)

- [ ] **4G/5G des deux côtés** : appel audio et vidéo, son et image dans les deux sens.
- [ ] **Wi-Fi d'entreprise, d'hôtel ou public** qui bloque l'UDP : l'appel passe-t-il ? (Le relais propose TCP sur le port 3478, **pas** TLS sur 443 : un réseau qui ne laisse sortir que le 443 fera échouer l'appel. Noter le résultat : il décide s'il faut ajouter TURN sur TLS 443.)
- [ ] passage Wi-Fi → 4G pendant l'appel : l'appel reprend-il seul en moins de 15 s ?

## Ce qu'il faut me renvoyer en cas d'échec

Appareil, navigateur et version, réseau, essai et sens qui échouent, ce qui est entendu et vu de chaque côté, et si « Activer le son » est apparu. Pas de capture d'écran du salon contenant des messages privés.
