package boites

import (
	"bytes"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"os"
	"path/filepath"
	"strconv"
	"testing"
)

// Protocole du WebSocket des boîtes : engine/vectors/boites-ws-v1.json, écrit par ce test
// (SHH_GEN_BOITES_WS=1 go test ./internal/boites -run TestVecteursBoitesWS) ; sans la variable, le
// fichier doit être exactement celui que ce test écrit, puis chaque message client est relu par
// LireDemande et chaque message serveur refait par les fonctions Enr…De. Rejoué par le site
// (engine/messagerie/tests/vecteurs.rs).

const fichierWS = "boites-ws-v1.json"

// remplir : n octets, SHA-256(« shhgone/vecteurs/boites-ws-v1/ » ‖ étiquette) répété.
func remplir(etiquette string, n int) []byte {
	h := sha256.Sum256([]byte("shhgone/vecteurs/boites-ws-v1/" + etiquette))
	return bytes.Repeat(h[:], n/32+1)[:n]
}

func h16(e string) [16]byte { return [16]byte(remplir(e, 16)) }
func h32(e string) [32]byte { return [32]byte(remplir(e, 32)) }

// Champs dans l'ordre des clés JSON (fichier à clés triées).
type messageWS struct {
	Champs map[string]string `json:"champs"`
	Label  string            `json:"label"`
	Octets string            `json:"octets"`
	Type   int               `json:"type"`
}

type vecteursWS struct {
	About   string         `json:"about"`
	Client  []messageWS    `json:"client"`
	Codes   map[string]int `json:"codes"`
	Serveur []messageWS    `json:"serveur"`
}

func x(b []byte) string { return hex.EncodeToString(b) }

func u64(n uint64) string { return x(binary.BigEndian.AppendUint64(nil, n)) }

// vecteursAttendus : le fichier tel que ce test l'écrit.
func vecteursAttendus() vecteursWS {
	id, e, boite, l := h16("id"), h32("ecriture"), h16("boite"), h32("lecture")
	tr := append([]byte("SHC4\x00"), remplir("trame", TailleTrame-5)...)
	vol := append([]byte("SHC4\x01"), remplir("volatile", TailleTrame-5)...)
	pt := append(append([]byte("SHP1"), binary.BigEndian.AppendUint64(nil, 7)...), remplir("point", TaillePoint-12)...)
	h1 := h16("retire")
	ps, an := remplir("passe", taillePasse), AnnoncePasses{Periode: 994000, Kids: [3][32]byte{{}, h32("kid"), h32("kid-suivant")}}
	l2, j := h32("lecture-2"), remplir("jeton", 70)
	relais := []byte(`{"urls":["turn:relais.example:3478"],"username":"1:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","credential":"bbbbbbbbbbbbbbbbbbbbbbbbbbb=","ttl_s":14400}`)
	ma := Membre{lecteur(l), true}
	ab := Abonnement{boite, l, 3}
	ab2 := Abonnement{h16("boite-2"), l2, 0}
	m := func(label string, t byte, champs map[string]string, b []byte) messageWS {
		return messageWS{champs, label, x(b), int(t)}
	}
	return vecteursWS{
		About: "Protocole du WebSocket des boîtes de conversation (GET /api/boxes/ws ; server/internal/boites/protocole.go ; " +
			"lot de corrections du 16 décembre 2026, tâche 7), écrit par le serveur Go (server/internal/boites/vecteurs_ws_test.go, " +
			"SHH_GEN_BOITES_WS=1). Messages binaires, entiers gros-boutistes. id : identifiant de requête de 16 octets choisi " +
			"par le client (0x02, 0x05 à 0x09 et 0x0D ; celui d'un dépôt le rend idempotent). 0x83 : une seule table de codes " +
			"(codes). 0x86 peut arriver à tout moment, avant ou après 0x85. 0x88 (boîte fermée, définitif) : à la place de " +
			"0x85 à l'abonnement, ou à tout moment ensuite ; le client ignore alors tout autre enregistrement de cette boîte. 0x89 (identifiant de la base) : premier message de chaque connexion ; 0x8A (empreintes des clés des laissez-passer) : le deuxième, et après chaque 0x0E accepté. 0x0E (laissez-passer) : premier message du client ; tout autre avant lui ferme en 4008. 0x0F : au nom d'un membre de groupe, suivi du message entier (jeton du membre, puis les champs de ce message). Octets d'exemple : SHA-256(UTF-8(« shhgone/" +
			"vecteurs/boites-ws-v1/ » + étiquette)) répété ; trame : « SHC4 » ‖ drapeaux ‖ remplissage ; point : « SHP1 » ‖ " +
			"époque u64 ‖ remplissage. Hex minuscule ; voir engine/vectors/README.md.",
		Codes: map[string]int{"boite": RefusBoite, "pleine": RefusPleine, "trame": RefusTrame, "limite": RefusLimite,
			"jeton": RefusJeton, "perime": RefusPerime, "no_point": RefusNoPoint, "requete": RefusRequete, "fermee": RefusFermee},
		Client: []messageWS{
			m("abonner, deux boîtes", DemAbonner, map[string]string{"n": "2", "boite_0": x(ab.Boite[:]), "lecture_0": x(ab.Lecture[:]),
				"depuis_0": u64(ab.Depuis), "boite_1": x(ab2.Boite[:]), "lecture_1": x(ab2.Lecture[:]), "depuis_1": u64(ab2.Depuis)},
				msgAbonner(ab, ab2)),
			m("déposer, une trame", DemDeposer, map[string]string{"id": x(id[:]), "ecriture": x(e[:]), "k": "1", "trame_0": x(tr)},
				msgDeposer(id, e, [][]byte{tr})),
			m("déposer en retirant", DemDeposerRetirer, map[string]string{"id": x(id[:]), "ecriture": x(e[:]), "retire": x(h1[:]), "k": "1", "trame_0": x(tr)},
				msgDeposerRetirer(id, e, h1, [][]byte{tr})),
			m("lu", DemLu, map[string]string{"boite": x(boite[:]), "lecture": x(l[:]), "rang": u64(9)}, msgLu(boite, l, 9)),
			m("volatil", DemVolatil, map[string]string{"ecriture": x(e[:]), "trame": x(vol)}, msgVolatil(e, vol)),
			m("créer contre un jeton", DemCreer, map[string]string{"id": x(id[:]), "ecriture": x(e[:]), "n": "2", "lecture_0": x(l[:]),
				"lecture_1": x(l2[:]), "jeton": x(j)}, msgCreer(id, e, [][32]byte{l, l2}, j)),
			m("remplacer les lecteurs", DemCreer, map[string]string{"id": x(id[:]), "ecriture": x(e[:]), "n": "1", "lecture_0": x(l2[:]),
				"jeton": ""}, msgCreer(id, e, [][32]byte{l2}, nil)),
			m("poser le point", DemPoserPoint, map[string]string{"id": x(id[:]), "ecriture": x(e[:]), "point": x(pt)}, msgPoserPoint(id, e, pt)),
			m("lire le point", DemLirePoint, map[string]string{"id": x(id[:]), "ecriture": x(e[:])}, msgLirePoint(id, e)),
			m("relais d'appel", DemRelais, map[string]string{"id": x(id[:]), "boite": x(boite[:]), "lecture": x(l[:])}, msgRelais(id, boite, l)),
			m("laissez-passer", DemPasse, map[string]string{"jeton": x(ps)}, append([]byte{DemPasse}, ps...)),
			m("déposer au nom d'un membre", DemMembre, map[string]string{"membre": x(l[:]), "id": x(id[:]), "ecriture": x(e[:]), "k": "1", "trame_0": x(tr)},
				msgMembre(l, msgDeposer(id, e, [][]byte{tr}))),
			m("liste d'un groupe", DemMembre, map[string]string{"membre": x(l[:]), "id": x(id[:]), "ecriture": x(e[:]), "epoque": u64(9), "n": "2",
				"l_0": x(ma.L[:]), "administre_0": "1", "l_1": x(l2[:]), "administre_1": "0", "jeton": x(j)},
				msgMembre(l, msgListe(id, e, 9, []Membre{ma, {L: l2}}, j))),
			m("prendre sa place", DemMembre, map[string]string{"membre": x(l[:]), "id": x(id[:]), "ecriture": x(e[:]), "l": x(l2[:])},
				msgMembre(l, msgPlace(id, e, l2))),
			m("fermer", DemFermer, map[string]string{"id": x(id[:]), "boite": x(boite[:]), "lecture": x(l[:])}, msgFermer(id, boite, l)),
		},
		Serveur: []messageWS{
			m("trame", EnrTrame, map[string]string{"boite": x(boite[:]), "rang": u64(4), "trame": x(tr)}, EnrTrameDe(boite, 4, tr)),
			m("trame volatile (rang 0)", EnrTrame, map[string]string{"boite": x(boite[:]), "rang": u64(0), "trame": x(vol)}, EnrTrameDe(boite, 0, vol)),
			m("accusé", EnrAccuse, map[string]string{"id": x(id[:]), "premier": u64(5)}, EnrAccuseDe(id, 5)),
			m("refus, boîte pleine", EnrRefus, map[string]string{"id": x(id[:]), "code": "2"}, EnrRefusDe(id, RefusPleine)),
			m("refus, aucun point", EnrRefus, map[string]string{"id": x(id[:]), "code": "7"}, EnrRefusDe(id, RefusNoPoint)),
			m("abonnement refusé", EnrAbonnementRefuse, map[string]string{"boite": x(boite[:])}, enrBoite(EnrAbonnementRefuse, boite)),
			m("à jour", EnrAJour, map[string]string{"boite": x(boite[:]), "rang": "7"}, enrAJour(boite, 7)),
			m("trou", EnrTrou, map[string]string{"boite": x(boite[:])}, enrBoite(EnrTrou, boite)),
			m("résultat de créer", EnrResultat, map[string]string{"id": x(id[:]), "donnees": x(boite[:])}, EnrResultatDe(id, boite[:])),
			m("résultat de poser le point", EnrResultat, map[string]string{"id": x(id[:]), "donnees": ""}, EnrResultatDe(id, nil)),
			m("résultat de lire le point", EnrResultat, map[string]string{"id": x(id[:]), "donnees": x(pt)}, EnrResultatDe(id, pt)),
			m("résultat du relais d'appel", EnrResultat, map[string]string{"id": x(id[:]), "donnees": x(relais)}, EnrResultatDe(id, relais)),
			m("refus, boîte fermée", EnrRefus, map[string]string{"id": x(id[:]), "code": "9"}, EnrRefusDe(id, RefusFermee)),
			m("fermée", EnrFermee, map[string]string{"boite": x(boite[:])}, enrBoite(EnrFermee, boite)),
			m("résultat de fermer", EnrResultat, map[string]string{"id": x(id[:]), "donnees": ""}, EnrResultatDe(id, nil)),
			m("base", EnrBase, map[string]string{"base": x(boite[:])}, enrBoite(EnrBase, boite)),
			m("clés des laissez-passer", EnrPasses, map[string]string{"periode": "994000", "kid_0": x(an.Kids[0][:]), "kid_1": x(an.Kids[1][:]),
				"kid_2": x(an.Kids[2][:])}, enrPasses(an)),
		},
	}
}

func TestVecteursBoitesWS(t *testing.T) {
	v := vecteursAttendus()
	b, err := json.MarshalIndent(v, "", "  ")
	if err != nil {
		t.Fatal(err)
	}
	b = append(b, '\n')
	chemin := filepath.Join("..", "..", "..", "engine", "vectors", fichierWS)
	if os.Getenv("SHH_GEN_BOITES_WS") == "1" {
		if err := os.WriteFile(chemin, b, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	lu, err := os.ReadFile(chemin)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(lu, b) {
		t.Fatalf("%s n'est plus celui du serveur : SHH_GEN_BOITES_WS=1 pour le réécrire, après revue", fichierWS)
	}
	var f vecteursWS
	vecteurs(t, fichierWS, &f)
	for _, c := range f.Client {
		d, err := LireDemande(unhex(t, c.Octets))
		if err != nil || int(d.Type) != c.Type && c.Type != DemMembre {
			t.Fatalf("%s : %v", c.Label, err)
		}
		ch := c.Champs
		if m := ch["membre"]; (m != "") != (d.Membre != nil) || m != "" && m != x(d.Membre[:]) {
			t.Errorf("%s : membre", c.Label)
		}
		ok := true
		switch d.Type {
		case DemAbonner:
			ok = strconv.Itoa(len(d.Abonnements)) == ch["n"]
			for i, a := range d.Abonnements {
				k := string('0' + rune(i))
				ok = ok && x(a.Boite[:]) == ch["boite_"+k] && x(a.Lecture[:]) == ch["lecture_"+k] && u64(a.Depuis) == ch["depuis_"+k]
			}
		case DemDeposer:
			ok = x(d.Id[:]) == ch["id"] && x(d.Ecriture[:]) == ch["ecriture"] && len(d.Trames) == 1 && x(d.Trames[0]) == ch["trame_0"]
		case DemDeposerRetirer:
			ok = x(d.Id[:]) == ch["id"] && x(d.Ecriture[:]) == ch["ecriture"] && d.Retire != nil && x(d.Retire[:]) == ch["retire"] &&
				len(d.Trames) == 1 && x(d.Trames[0]) == ch["trame_0"]
		case DemLu:
			ok = x(d.Boite[:]) == ch["boite"] && x(d.Lecture[:]) == ch["lecture"] && u64(d.Rang) == ch["rang"]
		case DemVolatil:
			ok = x(d.Ecriture[:]) == ch["ecriture"] && x(d.Trames[0]) == ch["trame"]
		case DemCreer:
			ok = x(d.Id[:]) == ch["id"] && x(d.Ecriture[:]) == ch["ecriture"] && x(d.Jeton) == ch["jeton"] && strconv.Itoa(len(d.Lecteurs)) == ch["n"]
			for i, l := range d.Lecteurs {
				ok = ok && x(l[:]) == ch["lecture_"+string('0'+rune(i))]
			}
		case DemLister:
			ok = x(d.Id[:]) == ch["id"] && x(d.Ecriture[:]) == ch["ecriture"] && u64(d.Epoque) == ch["epoque"] && x(d.Jeton) == ch["jeton"] && strconv.Itoa(len(d.Membres)) == ch["n"]
			for i, m := range d.Membres {
				k := string('0' + rune(i))
				ok = ok && x(m.L[:]) == ch["l_"+k] && m.Administre == (ch["administre_"+k] == "1")
			}
		case DemPrendrePlace:
			ok = x(d.Id[:]) == ch["id"] && x(d.Ecriture[:]) == ch["ecriture"] && x(d.Place[:]) == ch["l"]
		case DemPoserPoint:
			ok = x(d.Id[:]) == ch["id"] && x(d.Ecriture[:]) == ch["ecriture"] && x(d.Point) == ch["point"]
		case DemPasse:
			ok = x(d.Jeton) == ch["jeton"]
		case DemRelais, DemFermer:
			ok = x(d.Id[:]) == ch["id"] && x(d.Boite[:]) == ch["boite"] && x(d.Lecture[:]) == ch["lecture"]
		case DemLirePoint:
			ok = x(d.Id[:]) == ch["id"] && x(d.Ecriture[:]) == ch["ecriture"]
		}
		if !ok {
			t.Errorf("%s : champs relus différents", c.Label)
		}
	}
	if len(f.Serveur) != len(v.Serveur) {
		t.Fatal("messages du serveur")
	}
}
