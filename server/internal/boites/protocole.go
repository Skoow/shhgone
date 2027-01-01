package boites

import (
	"bytes"
	"encoding/binary"
	"errors"
	"slices"
)

// Protocole du WebSocket des boîtes (GET /api/boxes/ws ; octets d'exemple :
// engine/vectors/boites-ws-v1.json) : messages binaires, entiers gros-boutistes, aucune session
// ni accueil. Toute opération qui nomme une boîte passe par lui, jamais par le HTTP de la session.
//
// Client → serveur (id : identifiant de requête de 16 octets, choisi par le client ; celui d'un
// dépôt rend aussi le dépôt idempotent) :
//   - 0x01 abonner : n u16 ‖ n × (boite 16 ‖ lecture 32 ‖ depuis u64), 1 ≤ n ≤ MaxAbonnerParMessage ;
//   - 0x02 déposer : id ‖ ecriture 32 ‖ k u8 ‖ k × trame, 1 ≤ k ≤ MaxDepot ;
//   - 0x03 lu : boite 16 ‖ lecture 32 ‖ rang u64 (sans réponse ; pris en compte seulement pour
//     une boîte abonnée sur cette connexion avec ce jeton de lecture, borné au dernier rang remis
//     à cet abonnement) ;
//   - 0x04 volatil : ecriture 32 ‖ trame (relayée aux abonnés en direct, jamais rangée) ;
//   - 0x05 créer : id ‖ ecriture 32 ‖ n u8 ‖ n × lecture 32 ‖ longueur u16 ‖ jeton « demande »
//     (longueur 0 : lecteurs d'une boîte existante remplacés) ;
//   - 0x06 poser le point, ou un de ses morceaux : id ‖ ecriture 32 ‖ point (TaillePoint) ;
//   - 0x07 lire le point : id ‖ ecriture 32 (‖ morceau u8, 1 et suivants, d'un point « SHP2 ») ;
//   - 0x08 relais d'appel : id ‖ boite 16 ‖ lecture 32 (seulement pour une boîte abonnée sur cette
//     connexion avec ce jeton de lecture, sinon RefusBoite ; appels fermés : RefusRequete) ;
//   - 0x09 fermer : id ‖ boite 16 ‖ lecture 32 (par un lecteur de la boîte, abonné ou non, sinon
//     RefusBoite ; définitif ; déjà fermée : même résultat) ;
//   - 0x0A créer un fichier : id ‖ ecriture 32 ‖ lecture 32 ‖ morceaux u32 ‖ jours u8 (1 ou 7,
//     sans effet : gardé 7 jours) ‖ 0 à JetonsMax jetons d'espace de 354 (id : aussi l'identifiant du fichier ; rejouable) ;
//   - 0x0B ouvrir un fichier : id ‖ boite 16 ‖ lecture 32 ‖ fichier 16 (par son auteur, pour
//     reprendre l'envoi, ou par un lecteur attendu d'un fichier prêt, sinon RefusFichier) ;
//   - 0x0C finir un fichier : comme 0x0B (auteur : effacé pour tous ; lecteur : effacé quand il
//     était le dernier attendu). Les segments passent en HTTP, avec le jeton rendu par 0x0A ou
//     0x0B, qui ne nomme pas la boîte (api/handlers_boites_fichiers.go). Fichiers fermés sur ce
//     serveur : RefusRequete pour 0x0A et 0x0B ;
//   - 0x0D déposer en retirant : id ‖ ecriture 32 ‖ retire 16 ‖ k u8 ‖ k × trame. Comme 0x02 ; le
//     dépôt retire, s'il est encore gardé, est vidé (message effacé avant d'être remis). Seul qui
//     l'a déposé connaît son identifiant ;
//   - 0x0E laissez-passer : jeton 354 (annuaire/passes.go), premier message de la connexion, puis un nouveau avant
//     la fin du précédent ; sans réponse que 0x8A, sinon CodePasse ;
//   - 0x0F au nom d'un membre : jeton 32 ‖ message 0x02, 0x04, 0x06, 0x07, 0x0D ou 0x10 à 0x19. Obligatoire pour ces
//     demandes sur la boîte d'un groupe, refusé sur une boîte à deux (RefusBoite) ;
//   - 0x10 liste des membres d'un groupe : id ‖ ecriture 32 ‖ époque u64 ‖ n u8 ‖ n × (empreinte 32 ‖ administre u8) ‖
//     longueur u16 ‖ jeton « demande » (boîte absente : créée ; sinon jeton ignoré, par un administrateur ; époque
//     plus basse que la dernière : RefusPerime). 0x05 y est refusé, et 0x09 réservé à un administrateur ;
//   - 0x11 prendre sa place : id ‖ ecriture 32 ‖ empreinte 32, à la place de celle du jeton d'accès présenté.
//   - 0x12 à 0x19, canal, au nom d'un membre : id ‖ ecriture 32 ‖ corps (canaux.go) : changer, remettre des clés, lire,
//     poser sa clé de remise, répondre, poser le lien, refuser une demande, quitter. 0x1A ouvrir un lien et 0x1B demander à
//     entrer : id ‖ corps, sans 0x0F. Canaux fermés sur ce serveur, ou corps mal formé : RefusRequete.
//     0x14 (demandes), 0x17, 0x18, 0x1A et 0x1B servent aussi au lien d'un groupe (lien_groupe.go), même canaux fermés ;
//     pour un groupe, 0x18 suivi d'une réponse 512 accepte, et 0x1A 1 ‖ jeton d'accès 32 lit sa réponse (vide : elle attend).
//
// Serveur → client :
//   - 0x81 trame : boite ‖ rang u64 ‖ trame (rang 0 : volatile) ;
//   - 0x82 accusé : id ‖ premier u64 (après la transaction du dépôt ; avant ou après les 0x81 de
//     ce dépôt si la connexion est abonnée à la boîte) ;
//   - 0x83 refus : id ‖ code u8, pour 0x02, 0x05 à 0x0D, 0x10 à 0x1B (id nul pour un 0x04) ; une seule table
//     (Refus…) ; RefusPleine : boîte pleine ou budget de la messagerie atteint (renvoyer plus
//     tard) ; RefusLimite : seau de la connexion, de la boîte ou du membre d'un groupe (60 dépôts par minute) vide ;
//   - 0x84 abonnement refusé : boite (boîte inconnue et jeton de lecture faux : mêmes octets) ;
//   - 0x85 à jour : boite ‖ rang u64 (fin du rattrapage ; rang atteint : un client au-delà a un
//     curseur faux et relit la boîte) ;
//   - 0x86 trou : boite (trames non acquittées effacées par l'âge : retour par le point de
//     reprise) ; à tout moment, avant ou après 0x85 ;
//   - 0x87 résultat : id ‖ données (0x05 : boite 16 ; 0x06 : rien ; 0x07 : point ; 0x08 : JSON
//     {urls, username, credential, ttl_s} ; 0x09, 0x0C : rien ; 0x10, 0x11 : boite 16 ; 0x0A, 0x0B : EnrFichierDe,
//     ou pour 0x0A 2 ‖ n u8 : rien n'est créé, il manque n jetons d'espace ;
//     0x12 : boite 16 ; 0x14, 0x1A : canaux.go ; autres du canal : rien) ;
//   - 0x88 fermée : boite (conversation finie, définitif) : à la place de 0x85 pour un abonnement
//     à une boîte fermée, et à chaque abonné quand elle le devient. Le client ignore ensuite tout
//     enregistrement de cette boîte (une trame déjà en file peut encore suivre) ;
//   - 0x89 base : identifiant de messagerie.db (16), premier message de chaque connexion, le même
//     pour tous. Un autre qu'avant : la base a été perdue, le client recrée ses boîtes au lieu de
//     croire ses conversations finies ;
//   - 0x8A clés des laissez-passer : demi-heure u32 (secondes Unix / 1800) ‖ 3 × SHA-256 de la clé publique
//     (demi-heure d'avant, zéros si elle manque ; en cours ; suivante) : deuxième message de chaque connexion, et après
//     chaque 0x0E accepté. Les mêmes pour tous : l'app n'y présente un jeton que si sa clé y est.
const (
	DemAbonner        = 0x01
	DemDeposer        = 0x02
	DemLu             = 0x03
	DemVolatil        = 0x04
	DemCreer          = 0x05
	DemPoserPoint     = 0x06
	DemLirePoint      = 0x07
	DemRelais         = 0x08
	DemFermer         = 0x09
	DemCreerFic       = 0x0A
	DemOuvrirFic      = 0x0B
	DemFinirFic       = 0x0C
	DemDeposerRetirer = 0x0D
	DemPasse          = 0x0E
	DemMembre         = 0x0F
	DemLister         = 0x10
	DemPrendrePlace   = 0x11
	DemChangerCanal   = 0x12
	DemRemettreCles   = 0x13
	DemLireCanal      = 0x14
	DemPoserRemise    = 0x15
	DemRepondre       = 0x16
	DemPoserLien      = 0x17
	DemRefuserDemande = 0x18
	DemQuitterCanal   = 0x19
	DemOuvrirLien     = 0x1A
	DemDemanderEntree = 0x1B

	EnrTrame            = 0x81
	EnrAccuse           = 0x82
	EnrRefus            = 0x83
	EnrAbonnementRefuse = 0x84
	EnrAJour            = 0x85
	EnrTrou             = 0x86
	EnrResultat         = 0x87
	EnrFermee           = 0x88
	EnrBase             = 0x89
	EnrPasses           = 0x8A

	RefusBoite    = 1 // boîte inconnue ou jeton d'écriture faux
	RefusPleine   = 2
	RefusTrame    = 3  // trame refusée (dépôt, volatile)
	RefusLimite   = 4  // trop de requêtes, ou à refaire : renvoyer plus tard
	RefusJeton    = 5  // jeton « demande » refusé
	RefusPerime   = 6  // point d'une époque déjà atteinte
	RefusNoPoint  = 7  // boîte connue, aucun point encore
	RefusRequete  = 8  // requête refusée (lecteurs, point mal formé)
	RefusFermee   = 9  // boîte fermée : conversation finie, ne pas renvoyer
	RefusFichier  = 10 // fichier inconnu, effacé, ou qui n'attend pas ce lecteur
	RefusDemandes = 11 // lien d'un groupe : trop de demandes en attente

	// LimiteLecture : SetReadLimit du WebSocket ; plus grande demande : un dépôt de MaxDepot
	// trames en retirant, au nom d'un membre (66 339 octets) ; la création borne son jeton à ce qui reste.
	LimiteLecture = 66343
	// MaxAbonnerParMessage : abonnements par message 0x01 ; MaxAbonnements : par WebSocket.
	MaxAbonnerParMessage = 64
	MaxAbonnements       = 1024

	tailleAbonnement = 16 + 32 + 8
	tailleJeton      = 354 // jeton Privacy Pass de type 2
)

// Codes de fermeture du WebSocket des boîtes (mêmes valeurs que ceux du salon).
const (
	CodeFin      = 1000 // client parti
	CodeArret    = 1001 // arrêt du serveur, ou silence de 45 s
	CodeInterne  = 1011 // erreur du serveur
	CodeInvalide = 4003 // message invalide, ou abonnement en double sur la connexion
	CodeTropLent = 4006 // client qui ne lit plus, ou abonnement au-delà du plafond de l'adresse
	// CodeAbonnements : plus de MaxAbonnements abonnements demandés sur la connexion (refusés
	// compris, aucun désabonnement) ; pas une faute de protocole : le client rouvre une connexion
	// et s'abonne de nouveau.
	CodeAbonnements = 4007
	// CodePasse : laissez-passer absent, faux ou échu ; le client en présente un autre sur une nouvelle connexion.
	CodePasse = 4008
)

// ErrProtocole : message hors de la table (type inconnu, taille inexacte, message texte).
var ErrProtocole = errors.New("boites: message invalide")

// Abonnement demandé (0x01).
type Abonnement struct {
	Boite   [16]byte
	Lecture [32]byte
	Depuis  uint64
}

// Demande : un message du client lu par LireDemande ; seuls les champs de son type sont posés.
type Demande struct {
	Type        byte
	Abonnements []Abonnement // 0x01
	Id          [16]byte     // 0x02, 0x05 à 0x0D, 0x10 à 0x1B
	Ecriture    [32]byte     // 0x02, 0x04 à 0x07, 0x0A, 0x0D, 0x10 à 0x19
	Membre      *[32]byte    // jeton présenté par 0x0F ; Type est alors celui du message qu'il porte
	Trames      [][]byte     // 0x02, 0x0D (1 à MaxDepot), 0x04 (une) ; sous-tranches du message
	Boite       [16]byte     // 0x03, 0x08, 0x09, 0x0B, 0x0C
	Lecture     [32]byte     // 0x03, 0x08 à 0x0C
	Rang        uint64       // 0x03
	Lecteurs    [][32]byte   // 0x05
	Epoque      uint64       // 0x10
	Membres     []Membre     // 0x10
	Place       [32]byte     // 0x11
	Jetons      [][]byte     // 0x0A ; sous-tranches du message
	Jeton       []byte       // 0x05, 0x10 (nil : remplacement) ; sous-tranche du message
	Point       []byte       // 0x06 ; sous-tranche du message
	Morceau     byte         // 0x07 (0 : le point, ou son premier morceau)
	Fichier     [16]byte     // 0x0B, 0x0C
	Morceaux    uint32       // 0x0A
	Jours       byte         // 0x0A
	Retire      *[16]byte    // 0x0D
	Corps       []byte       // 0x12 à 0x1B ; sous-tranche du message
}

func (d Demande) acces() Acces { return Acces{d.Ecriture, d.Membre} }

// LireDemande : tailles exactes ; les en-têtes des trames sont vérifiés par Deposer et le relais.
func LireDemande(b []byte) (Demande, error) { return lireDemande(b, false) }

// lireDemande : membre : portée par 0x0F, permise ou obligatoire selon son type.
func lireDemande(b []byte, membre bool) (Demande, error) {
	if len(b) == 0 {
		return Demande{}, ErrProtocole
	}
	switch b[0] {
	case DemDeposer, DemDeposerRetirer, DemVolatil, DemPoserPoint, DemLirePoint:
	case DemLister, DemPrendrePlace, DemChangerCanal, DemRemettreCles, DemLireCanal, DemPoserRemise, DemRepondre, DemPoserLien,
		DemRefuserDemande, DemQuitterCanal:
		if !membre {
			return Demande{}, ErrProtocole
		}
	default:
		if membre {
			return Demande{}, ErrProtocole
		}
	}
	d := Demande{Type: b[0]}
	p := b[1:]
	switch d.Type {
	case DemAbonner:
		if len(p) < 2 {
			return Demande{}, ErrProtocole
		}
		n := int(binary.BigEndian.Uint16(p))
		if n < 1 || n > MaxAbonnerParMessage || len(p) != 2+n*tailleAbonnement {
			return Demande{}, ErrProtocole
		}
		d.Abonnements = make([]Abonnement, n)
		for i := range d.Abonnements {
			x := p[2+i*tailleAbonnement:]
			d.Abonnements[i] = Abonnement{[16]byte(x), [32]byte(x[16:]), binary.BigEndian.Uint64(x[48:])}
		}
	case DemDeposer, DemDeposerRetirer:
		if d.Type == DemDeposerRetirer {
			if len(p) < 65 {
				return Demande{}, ErrProtocole
			}
			d.Retire = (*[16]byte)(bytes.Clone(p[48:64]))
			p = slices.Concat(p[:48], p[64:])
		}
		if len(p) < 49 {
			return Demande{}, ErrProtocole
		}
		k := int(p[48])
		if k < 1 || k > MaxDepot {
			return Demande{}, ErrProtocole
		}
		d.Id, d.Ecriture = [16]byte(p), [32]byte(p[16:])
		d.Trames = make([][]byte, k)
		reste, ok := p[49:], false
		for i := range k {
			if d.Trames[i], reste, ok = couper(reste); !ok {
				return Demande{}, ErrProtocole
			}
		}
		if len(reste) > 0 {
			return Demande{}, ErrProtocole
		}
	case DemLu:
		if len(p) != 56 {
			return Demande{}, ErrProtocole
		}
		d.Boite, d.Lecture, d.Rang = [16]byte(p), [32]byte(p[16:]), binary.BigEndian.Uint64(p[48:])
	case DemVolatil:
		if len(p) < 32 {
			return Demande{}, ErrProtocole
		}
		t, reste, ok := couper(p[32:])
		if !ok || len(reste) > 0 {
			return Demande{}, ErrProtocole
		}
		d.Ecriture, d.Trames = [32]byte(p), [][]byte{t}
	case DemCreer:
		if len(p) < 49 {
			return Demande{}, ErrProtocole
		}
		n := int(p[48])
		o := 49 + n*32
		if len(p) < o+2 || len(p) != o+2+int(binary.BigEndian.Uint16(p[o:])) {
			return Demande{}, ErrProtocole
		}
		d.Id, d.Ecriture = [16]byte(p), [32]byte(p[16:])
		d.Lecteurs = make([][32]byte, n)
		for i := range n {
			d.Lecteurs[i] = [32]byte(p[49+i*32:])
		}
		if len(p) > o+2 {
			d.Jeton = p[o+2:]
		}
	case DemMembre:
		if len(p) < 32 {
			return Demande{}, ErrProtocole
		}
		x, err := lireDemande(p[32:], true)
		if err != nil {
			return Demande{}, err
		}
		x.Membre = (*[32]byte)(bytes.Clone(p[:32]))
		return x, nil
	case DemLister:
		if len(p) < 57 {
			return Demande{}, ErrProtocole
		}
		n := int(p[56])
		o := 57 + n*33
		if len(p) < o+2 || len(p) != o+2+int(binary.BigEndian.Uint16(p[o:])) {
			return Demande{}, ErrProtocole
		}
		d.Id, d.Ecriture, d.Epoque = [16]byte(p), [32]byte(p[16:]), binary.BigEndian.Uint64(p[48:])
		d.Membres = make([]Membre, n)
		for i := range n {
			x := p[57+i*33:]
			if x[32] > 1 {
				return Demande{}, ErrProtocole
			}
			d.Membres[i] = Membre{[32]byte(x), x[32] == 1}
		}
		if len(p) > o+2 {
			d.Jeton = p[o+2:]
		}
	case DemPrendrePlace:
		if len(p) != 80 {
			return Demande{}, ErrProtocole
		}
		d.Id, d.Ecriture, d.Place = [16]byte(p), [32]byte(p[16:]), [32]byte(p[48:])
	case DemChangerCanal, DemRemettreCles, DemLireCanal, DemPoserRemise, DemRepondre, DemPoserLien, DemRefuserDemande, DemQuitterCanal:
		if len(p) < 48 {
			return Demande{}, ErrProtocole
		}
		d.Id, d.Ecriture, d.Corps = [16]byte(p), [32]byte(p[16:]), p[48:]
	case DemOuvrirLien, DemDemanderEntree:
		if len(p) < 16 {
			return Demande{}, ErrProtocole
		}
		d.Id, d.Corps = [16]byte(p), p[16:]
	case DemPoserPoint:
		if len(p) != 48+TaillePoint {
			return Demande{}, ErrProtocole
		}
		d.Id, d.Ecriture, d.Point = [16]byte(p), [32]byte(p[16:]), p[48:]
	case DemLirePoint:
		// Morceau 0 : forme courte seulement.
		if len(p) == 49 && p[48] > 0 {
			d.Morceau = p[48]
		} else if len(p) != 48 {
			return Demande{}, ErrProtocole
		}
		d.Id, d.Ecriture = [16]byte(p), [32]byte(p[16:])
	case DemPasse:
		if len(p) != tailleJeton {
			return Demande{}, ErrProtocole
		}
		d.Jeton = p
	case DemRelais, DemFermer:
		if len(p) != 64 {
			return Demande{}, ErrProtocole
		}
		d.Id, d.Boite, d.Lecture = [16]byte(p), [16]byte(p[16:]), [32]byte(p[32:])
	case DemCreerFic:
		if len(p) < 85 || (len(p)-85)%tailleJeton != 0 || len(p) > 85+JetonsMax*tailleJeton {
			return Demande{}, ErrProtocole
		}
		d.Id, d.Ecriture, d.Lecture, d.Morceaux = [16]byte(p), [32]byte(p[16:]), [32]byte(p[48:]), binary.BigEndian.Uint32(p[80:])
		d.Jours = p[84]
		for p = p[85:]; len(p) > 0; p = p[tailleJeton:] {
			d.Jetons = append(d.Jetons, p[:tailleJeton])
		}
	case DemOuvrirFic, DemFinirFic:
		if len(p) != 80 {
			return Demande{}, ErrProtocole
		}
		d.Id, d.Boite, d.Lecture, d.Fichier = [16]byte(p), [16]byte(p[16:]), [32]byte(p[32:]), [16]byte(p[64:])
	default:
		return Demande{}, ErrProtocole
	}
	return d, nil
}

// EnrTrameDe : 0x81 boite ‖ rang ‖ trame.
func EnrTrameDe(boite [16]byte, rang uint64, trame []byte) []byte {
	b := make([]byte, 0, 25+len(trame))
	b = append(append(append(b, EnrTrame), boite[:]...), 0, 0, 0, 0, 0, 0, 0, 0)
	binary.BigEndian.PutUint64(b[17:], rang)
	return append(b, trame...)
}

// EnrAccuseDe : 0x82 id ‖ premier.
func EnrAccuseDe(id [16]byte, premier uint64) []byte {
	return binary.BigEndian.AppendUint64(append([]byte{EnrAccuse}, id[:]...), premier)
}

// EnrRefusDe : 0x83 id ‖ code.
func EnrRefusDe(id [16]byte, code byte) []byte {
	return append(append([]byte{EnrRefus}, id[:]...), code)
}

// EnrResultatDe : 0x87 id ‖ données.
func EnrResultatDe(id [16]byte, donnees []byte) []byte {
	return append(append(append(make([]byte, 0, 17+len(donnees)), EnrResultat), id[:]...), donnees...)
}

// EnrFichierDe : 0x87 id ‖ prêt u8 ‖ morceaux u32 ‖ longueur u16 ‖ jeton (ASCII) ‖ masque. Envoi à
// continuer : jeton d'envoi et masque des segments déjà reçus (bit n % 8 de l'octet n / 8) ; prêt :
// jeton de lecture, vide pour l'auteur, sans masque.
func EnrFichierDe(id [16]byte, x EtatFichier, jeton string) []byte {
	b := []byte{0}
	if x.Pret {
		b[0] = 1
	}
	b = binary.BigEndian.AppendUint32(b, uint32(x.Morceaux))
	b = binary.BigEndian.AppendUint16(b, uint16(len(jeton)))
	return EnrResultatDe(id, append(append(b, jeton...), x.Masque...))
}

func enrAJour(boite [16]byte, rang uint64) []byte {
	return binary.BigEndian.AppendUint64(enrBoite(EnrAJour, boite), rang)
}

func enrPasses(a AnnoncePasses) []byte {
	b := binary.BigEndian.AppendUint32([]byte{EnrPasses}, uint32(a.Periode))
	for _, k := range a.Kids {
		b = append(b, k[:]...)
	}
	return b
}

// enrBoite : début de 0x85 ; 0x84, 0x86, 0x88 ou 0x89 en entier.
func enrBoite(t byte, boite [16]byte) []byte { return append([]byte{t}, boite[:]...) }
