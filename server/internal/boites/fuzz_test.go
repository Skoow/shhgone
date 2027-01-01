package boites

import (
	"context"
	"errors"
	"slices"
	"testing"
	"time"
)

// FuzzDemande : LireDemande sur des messages quelconques ; b, puis b porté à n octets (les grandes
// demandes restent des entrées courtes). Erreur typée, ou demande dans ses bornes.
func FuzzDemande(f *testing.F) {
	for _, m := range demandesValides() {
		f.Add(m[:min(len(m), 128)], uint32(len(m)))
	}
	f.Fuzz(func(t *testing.T, b []byte, n uint32) {
		grand := make([]byte, int(n)%(LimiteLecture+1))
		copy(grand, b)
		for _, m := range [][]byte{b, grand} {
			d, err := LireDemande(m)
			if err != nil {
				if !errors.Is(err, ErrProtocole) {
					t.Fatal(err)
				}
				continue
			}
			// 0x80 et plus : enregistrements du serveur, jamais une demande.
			if d.Type != m[0] && (m[0] != DemMembre || d.Membre == nil) || d.Type >= 0x80 || len(d.Trames) > MaxDepot || len(d.Abonnements) > MaxAbonnerParMessage || len(d.Lecteurs) > 255 || len(d.Membres) > 255 {
				t.Fatalf("demande hors bornes : %#02x", d.Type)
			}
			for _, tr := range d.Trames {
				if !slices.Contains(tailles[:], len(tr)) || cap(tr) > len(tr) {
					t.Fatal("trame hors du message")
				}
				if vol, err := LireEnTete4(tr); err != nil && (vol || !errors.Is(err, ErrRequete)) {
					t.Fatalf("en-tête : %v, %v", vol, err)
				}
			}
		}
	})
}

func demandesValides() [][]byte {
	var id [16]byte
	var x [32]byte
	return [][]byte{
		msgAbonner(Abonnement{Boite: id, Lecture: x}), msgDeposer(id, x, trames(1)), msgLu(id, x, 1),
		msgVolatil(x, trame(true)), msgCreer(id, x, [][32]byte{x, {1}}, jeton()), msgPoserPoint(id, x, point(1, 0)),
		msgLirePoint(id, x), msgRelais(id, id, x), msgFermer(id, id, x), msgCreerFichier(id, x, x, 1, 1),
		msgFichier(DemOuvrirFic, id, id, x, id), msgFichier(DemFinirFic, id, id, x, id), passeNeuf(),
		msgMembre(x, msgDeposer(id, x, trames(1))), msgMembre(x, msgListe(id, x, 1, []Membre{{L: x}, {x, true}}, jeton())), msgMembre(x, msgPlace(id, x, x)),
		msgCanal(DemChangerCanal, x, x, corpsChangement(1, 1, nil, [][]byte{corpsPose(x, true, true, 0)}, jeton())),
		msgCanal(DemRemettreCles, x, x, append(append(make([]byte, 8), 1), corpsPose(x, false, false, 1)...)),
		msgCanal(DemLireCanal, x, x, append([]byte{LireFiches}, x[:]...)), msgCanal(DemPoserRemise, x, x, append(make([]byte, 8), remise(1)...)),
		msgCanal(DemRepondre, x, x, bloc(tailleReponses)), msgCanal(DemPoserLien, x, x, append(make([]byte, 36), bloc(tailleBlocCanal)...)),
		msgCanal(DemRefuserDemande, x, x, x[:]), msgCanal(DemQuitterCanal, x, x, nil), msgSansMembre(DemOuvrirLien, x[:]),
		msgSansMembre(DemDemanderEntree, bloc(64+tailleDemandeCanal+16)),
	}
}

// Demandes bien formées aux champs quelconques, sur le vrai service : jamais de panique (Servir la
// rend en errPanique, fermeture 1011).
func FuzzService(f *testing.F) {
	for i, m := range demandesValides() {
		f.Add(uint8(i), m[1:min(len(m), 100)])
	}
	b := nouveauBanc(f)
	lim := Limites{Demande: sansPlafond, Depot: toujours, Octets: octetsLibres, Message: libres, Point: toujours, Jeton: toujours, Passes: passesLibres{}, Canaux: true}
	f.Fuzz(func(t *testing.T, i uint8, champs []byte) {
		l := demandesValides()
		m := l[int(i)%len(l)]
		copy(m[1:], champs)
		lien := &faux{entree: make(chan []byte, 2), sortie: make(chan []byte, 64), ferme: make(chan struct{})}
		lien.entree <- passeNeuf()
		lien.entree <- m
		fini := make(chan error, 1)
		go func() { fini <- b.s.Servir(context.Background(), lien, lim) }()
		select {
		case <-lien.sortie:
		case <-lien.ferme:
		case <-time.After(20 * time.Millisecond): // sans réponse : abonnement, acquittement, volatile
		}
		lien.Fermer(CodeFin, "")
		if err := <-fini; err != nil || lien.code == CodeInterne {
			t.Fatalf("demande %#02x : %v, code %d", m[0], err, lien.code)
		}
	})
}
