package salon

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"testing"
	"testing/synctest"
	"time"

	"github.com/skoow/shhdrop/server/internal/limits"
	"github.com/skoow/shhdrop/server/internal/share"
)

// Salon ↔ compte (création réservée aux comptes, paliers, salons du
// compte, fermeture par le compte) et signalements par catégorie, en mémoire.

var (
	paliersNeuf     = Palier{Salons: 1, Places: 4, Heures: 24}
	paliersConfirme = Palier{Salons: 3, Places: 10, Heures: 24}
)

// bancCompte : nouveauBanc dont le crochet Palier rend *palier (modifiable par le test) ou err.
func bancCompte(t *testing.T, palier *Palier, err *error) *banc {
	t.Helper()
	b := nouveauBanc(t, 200)
	b.m.cfg.Palier = func([16]byte) (Palier, error) {
		if err != nil && *err != nil {
			return Palier{}, *err
		}
		return *palier, nil
	}
	return b
}

func compteTest(n byte) *[16]byte {
	var h [16]byte
	for i := range h {
		h[i] = n
	}
	return &h
}

// creerPour : création d'un salon de max places et ttl heures pour le compte h.
func (b *banc) creerPour(h *[16]byte, max, ttl int) (cles, error) {
	c := nouvellesCles()
	r := reqValide(c)
	r.MaxMembers, r.TTLHours, r.Compte = max, ttl, h
	_, err := b.m.Creer(r)
	return c, err
}

func palierDepasse(err error) bool {
	var p *PalierDepasse
	return errors.As(err, &p) && p != nil
}

// La colonne compte de la ligne est remplie à la création, et seulement là.
func TestCreerAvecCompte(t *testing.T) {
	p := paliersConfirme
	b := bancCompte(t, &p, nil)
	h := compteTest(1)
	c, err := b.creerPour(h, 4, 24)
	if err != nil {
		t.Fatal(err)
	}
	var col []byte
	if err := b.db.QueryRow(`SELECT compte FROM salons WHERE access_v=?`, share.Verifier(c.acces)).Scan(&col); err != nil ||
		string(col) != string(h[:]) {
		t.Fatalf("colonne compte : %x %v", col, err)
	}
	if n, err := b.m.SalonsDuCompte(*h); err != nil || n != 1 {
		t.Fatal("salons du compte :", n, err)
	}
	if n, err := b.m.SalonsDuCompte(*compteTest(2)); err != nil || n != 0 {
		t.Fatal("salons d'un autre compte :", n, err)
	}
	// Sans compte (SHH_COMPTES=0) : colonne NULL, aucun crochet appelé.
	b.m.cfg.Palier = nil
	c2 := b.creer(t, 10)
	var nul []byte
	if err := b.db.QueryRow(`SELECT compte FROM salons WHERE access_v=?`, share.Verifier(c2.acces)).Scan(&nul); err != nil || nul != nil {
		t.Fatalf("salon sans compte : %x %v", nul, err)
	}
	got, err := b.m.CompteDuSalon(c.acces)
	if err != nil || got == nil || *got != *h {
		t.Fatal("CompteDuSalon :", got, err)
	}
	if got, err := b.m.CompteDuSalon(c2.acces); err != nil || got != nil {
		t.Fatal("CompteDuSalon sans compte :", got, err)
	}
	if _, err := b.m.CompteDuSalon(aleatoire()); !errors.Is(err, ErrNotFound) {
		t.Fatal("CompteDuSalon inconnu :", err)
	}
}

// D42-109 (8 décembre) : 1 salon créé par jour de Paris pour un compte gratuit ; un refus (palier,
// limite du jour) n'écrit rien et ne compte pas ; un salon détruit reste compté ; un autre compte
// n'est pas compté avec celui-ci ; à minuit à Paris, la limite repart.
func TestSalonsCreesParJour(t *testing.T) {
	p := paliersNeuf
	b := bancCompte(t, &p, nil)
	h := compteTest(1)
	if _, err := b.creerPour(h, 5, 24); !palierDepasse(err) {
		t.Fatal("5 places pour un compte gratuit :", err)
	}
	c, err := b.creerPour(h, 4, 24)
	if err != nil {
		t.Fatal("1er salon du jour (le refus du palier n'a rien compté) :", err)
	}
	var ja *JourAtteint
	if _, err := b.creerPour(h, 2, 1); !errors.As(err, &ja) || ja.Retry <= 0 || ja.Retry > 25*time.Hour {
		t.Fatal("2e salon du jour :", err)
	}
	if err := b.m.VerifierPalier(CreerReq{Compte: h, MaxMembers: 2, TTLHours: 1}); !errors.As(err, &ja) {
		t.Fatal("refus précoce (avant la preuve anti-robot) :", err)
	}
	if n := b.lignesSalons(t); n != 1 {
		t.Fatal("lignes après refus :", n)
	}
	if _, err := b.creerPour(compteTest(2), 4, 24); err != nil {
		t.Fatal("autre compte :", err)
	}
	if err := b.m.Detruire(c.gestion, nil); err != nil {
		t.Fatal(err)
	}
	if _, err := b.creerPour(h, 4, 24); !errors.As(err, &ja) {
		t.Fatal("après destruction, toujours compté :", err)
	}
	b.h.avancer(ja.Retry)
	if _, err := b.creerPour(h, 4, 24); err != nil {
		t.Fatal("jour suivant (minuit à Paris) :", err)
	}
}

// D42-109 : Plus et Pro (Palier.Salons 0) n'ont aucune limite de salons créés ni ouverts à la
// fois (plus de « 5 » et « 10 ouverts » de D42-87).
func TestPalierSansLimiteDeSalons(t *testing.T) {
	p := Palier{Salons: 0, Places: 10, Heures: 24, Offre: 2}
	b := bancCompte(t, &p, nil)
	h := compteTest(1)
	for i := range 12 {
		if _, err := b.creerPour(h, 10, 24); err != nil {
			t.Fatal(i, err)
		}
	}
	if n, _ := b.m.SalonsDuCompte(*h); n != 12 {
		t.Fatal("salons vivants :", n)
	}
}

// Derrière une même adresse, un compte payant a la part équitable de Max (1/8, ici 25), un compte
// gratuit VivantsParBloc.
func TestPalierPartDuBloc(t *testing.T) {
	p := Palier{Places: 10, Heures: 24, Offre: 2}
	b := bancCompte(t, &p, nil)
	creer := func(offre int) error {
		p.Offre = offre
		r := reqValide(nouvellesCles())
		r.Bloc, r.Compte = [32]byte{7}, compteTest(1)
		_, err := b.m.Creer(r)
		return err
	}
	for i := range b.m.cfg.Max / limits.FairShare {
		if err := creer(2); err != nil {
			t.Fatal(i, err)
		}
		if i+1 == VivantsParBloc {
			var at *Attente
			if err := creer(0); !errors.As(err, &at) {
				t.Fatal("compte gratuit au-delà de VivantsParBloc :", err)
			}
		}
	}
	var at *Attente
	if err := creer(2); !errors.As(err, &at) {
		t.Fatal("au-delà de la part équitable :", err)
	}
}

// Créations simultanées d'un compte gratuit : une seule passe (un salon par jour).
func TestPalierCreationsSimultanees(t *testing.T) {
	p := Palier{Salons: 1, Places: 4, Heures: 24}
	b := bancCompte(t, &p, nil)
	h := compteTest(1)
	errs := make(chan error, 8)
	for range 8 {
		go func() { _, err := b.creerPour(h, 4, 24); errs <- err }()
	}
	crees := 0
	for range 8 {
		var ja *JourAtteint
		if err := <-errs; err == nil {
			crees++
		} else if !errors.As(err, &ja) {
			t.Error(err)
		}
	}
	if crees != 1 {
		t.Fatal("salons créés :", crees)
	}
}

// Crochet en erreur (compte banni, supprimé, base illisible) : erreur rendue telle quelle,
// rien d'écrit. Compte donné sans crochet : refus fermé.
func TestPalierCrochet(t *testing.T) {
	p := paliersConfirme
	refus := errors.New("banni")
	var err error = refus
	b := bancCompte(t, &p, &err)
	if _, e := b.creerPour(compteTest(1), 4, 24); !errors.Is(e, refus) {
		t.Fatal("erreur du crochet :", e)
	}
	b.m.cfg.Palier = nil
	if _, e := b.creerPour(compteTest(1), 4, 24); e == nil {
		t.Fatal("compte sans crochet accepté")
	}
	if n := b.lignesSalons(t); n != 0 {
		t.Fatal("lignes :", n)
	}
}

// Réglages : places et renouvellement suivent le palier du compte du salon (lu par la ligne) ;
// un salon sans compte garde SalonPlacesMax.
func TestReglagesSuiventLePalier(t *testing.T) {
	p := paliersConfirme
	b := bancCompte(t, &p, nil)
	c, err := b.creerPour(compteTest(1), 10, 24)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := b.m.Regler(c.gestion, ReglagesReq{Places: 8}, nil); err != nil {
		t.Fatal("confirmé, 8 places :", err)
	}
	p = paliersNeuf // signalé entre-temps : palier neuf
	appels := 0
	avant := func(bool) error { appels++; return nil }
	for _, r := range []ReglagesReq{{Places: 5}, {Heures: 1}, {Places: 10, Heures: 6}} {
		if _, err := b.m.Regler(c.gestion, r, avant); !palierDepasse(err) {
			t.Fatalf("%+v sur un compte neuf : %v", r, err)
		}
	}
	if appels != 0 {
		t.Fatal("preuve et quota consommés pour un refus de palier :", appels)
	}
	if res, err := b.m.Regler(c.gestion, ReglagesReq{Places: 4, Heures: 6}, avant); err != nil || res.MaxMembers != 4 || appels != 1 {
		t.Fatal("4 places et renouvellement :", res, err, appels)
	}
	sans := b.creer(t, 4)
	if _, err := b.m.Regler(sans.gestion, ReglagesReq{Places: SalonPlacesMax}, nil); err != nil {
		t.Fatal("salon sans compte :", err)
	}
}

// Salons vivants du compte : échéance au quart d'heure, places, sièges occupés ; jamais ceux
// d'un autre compte ni un salon échu.
func TestSalonsVivantsDuCompte(t *testing.T) {
	p := paliersConfirme
	b := bancCompte(t, &p, nil)
	h := compteTest(1)
	c, _ := b.creerPour(h, 6, 1)
	b.entrer(t, c, true)
	b.entrer(t, c, false)
	if _, err := b.creerPour(compteTest(2), 4, 24); err != nil {
		t.Fatal(err)
	}
	vs, err := b.m.SalonsVivantsDuCompte(*h)
	if err != nil || len(vs) != 1 {
		t.Fatal(vs, err)
	}
	v := vs[0]
	if v.Places != 6 || v.Sieges != 2 || v.ExpireVers%quart != 0 || v.ExpireVers <= b.h.Now().Unix() || !idValide(v.ID) {
		t.Fatalf("%+v", v)
	}
	b.h.avancer(2 * time.Hour)
	if vs, err := b.m.SalonsVivantsDuCompte(*h); err != nil || len(vs) != 0 {
		t.Fatal("salon échu listé :", vs, err)
	}
}

// Destruction par le compte : seulement un salon vivant de ce compte ; même effet que celle
// du créateur.
func TestDetruireDuCompte(t *testing.T) {
	p := paliersConfirme
	b := bancCompte(t, &p, nil)
	h := compteTest(1)
	c, _ := b.creerPour(h, 4, 24)
	vs, _ := b.m.SalonsVivantsDuCompte(*h)
	if len(vs) != 1 {
		t.Fatal(vs)
	}
	if err := b.m.DetruireDuCompte(*compteTest(2), vs[0].ID); !errors.Is(err, ErrNotFound) {
		t.Fatal("autre compte :", err)
	}
	if err := b.m.DetruireDuCompte(*h, "inconnu"); !errors.Is(err, ErrNotFound) {
		t.Fatal("identifiant inconnu :", err)
	}
	if err := b.m.DetruireDuCompte(*h, vs[0].ID); err != nil {
		t.Fatal(err)
	}
	if _, err := b.m.Meta(c.acces); !errors.Is(err, ErrNotFound) {
		t.Fatal("salon encore vivant :", err)
	}
	if err := b.m.DetruireDuCompte(*h, vs[0].ID); !errors.Is(err, ErrNotFound) {
		t.Fatal("seconde destruction :", err)
	}
}

// Suppression (ou bannissement) d'un compte : tous ses salons fermés, ceux des autres intacts.
func TestFermerDuCompte(t *testing.T) {
	p := paliersConfirme
	b := bancCompte(t, &p, nil)
	h := compteTest(1)
	c1, _ := b.creerPour(h, 4, 24)
	c2, _ := b.creerPour(h, 4, 24)
	autre, _ := b.creerPour(compteTest(2), 4, 24)
	sans := b.creer(t, 4)
	b.entrer(t, c1, true)
	n, err := b.m.FermerDuCompte(*h)
	if err != nil || n != 2 {
		t.Fatal(n, err)
	}
	for _, c := range []cles{c1, c2} {
		if _, err := b.m.Meta(c.acces); !errors.Is(err, ErrNotFound) {
			t.Fatal("salon du compte encore vivant :", err)
		}
	}
	for _, c := range []cles{autre, sans} {
		if _, err := b.m.Meta(c.acces); err != nil {
			t.Fatal("salon d'autrui fermé :", err)
		}
	}
	if n, err := b.m.FermerDuCompte(*h); err != nil || n != 0 {
		t.Fatal("seconde passe :", n, err)
	}
}

// Bannissement (D42-60) : FermerDuCompte arrête et efface tout de suite tout salon créé par le
// compte : WebSocket coupés (0x05 raison 2 puis 1000), lecture de pièce en cours coupée,
// conversation, pièces (prêtes et en cours), lignes de reprise et ligne du salon effacées,
// jetons refusés ; les salons des autres continuent.
func TestFermerDuCompteEffaceTout(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		p := paliersConfirme
		b := bancCompte(t, &p, nil)
		h := compteTest(1)
		c, err := b.creerPour(h, 4, 24)
		if err != nil {
			t.Fatal(err)
		}
		autre, _ := b.creerPour(compteTest(2), 4, 24)
		e0, g := b.entrerMembre(t, c, true)
		ea, ma := b.entrerMembre(t, c, false)
		s := g.salon
		prete := b.pretePiece(t, g, 1, false)
		b.lier(t, g, 0, prete)
		enCours := b.creerPiece(t, ma, 1, false)
		b.recevoir(t, g, trameD(0, 1))
		lecture, err := b.m.OuvrirSegment(context.Background(), ma, prete, 0)
		if err != nil {
			t.Fatal(err)
		}
		defer lecture.Close()
		if _, err := b.db.Exec(`INSERT INTO salons_reprise(salon_id,cle,etat) VALUES(?,randomblob(60),randomblob(100))`,
			s.id); err != nil {
			t.Fatal(err)
		}
		l0, la := b.connecter(e0.Jeton, e0.Seq), b.connecter(ea.Jeton, ea.Seq)
		synctest.Wait()
		if n, err := b.m.FermerDuCompte(*h); err != nil || n != 1 {
			t.Fatal(n, err)
		}
		finRecue(t, "créateur", l0, RaisonDetruit)
		finRecue(t, "invité", la, RaisonDetruit)
		if !errors.Is(context.Cause(lecture.Context()), share.ErrRevoked) {
			t.Fatal("lecture de pièce non coupée")
		}
		b.toutEfface(t, s, []string{prete, enCours}, e0.Jeton, ea.Jeton)
		if n := b.lignes(t, "salons_reprise", s.id); n != 0 {
			t.Fatal("lignes de reprise gardées :", n)
		}
		if _, err := b.m.Meta(autre.acces); err != nil {
			t.Fatal("salon d'un autre compte fermé :", err)
		}
	})
}

// Le lien compte ↔ salon disparaît avec le salon : destruction (ligne rendue morte : colonne
// vidée tout de suite), échéance, fermeture par le compte.
func TestColonneCompteEffaceeAvecLeSalon(t *testing.T) {
	p := paliersConfirme
	b := bancCompte(t, &p, nil)
	h := compteTest(1)
	avecCompte := func() int {
		var n int
		if err := b.db.QueryRow(`SELECT count(*) FROM salons WHERE compte IS NOT NULL`).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	c, _ := b.creerPour(h, 4, 24)
	_, g := b.entrerMembre(t, c, true)
	// Fichier d'une pièce qui ne s'efface pas (TestOrdreDeFin) : la ligne du salon reste,
	// morte, jusqu'à la reprise ; sa colonne compte est déjà vide.
	id := b.pretePiece(t, g, 1, false)
	chemin := filepath.Join(b.cfg.Pieces.Dir, id)
	if err := os.Remove(chemin); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(chemin, "x"), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := b.m.Detruire(c.gestion, nil); err != nil {
		t.Fatal(err)
	}
	if b.lignes(t, "salons", g.salon.id) != 1 {
		t.Fatal("ligne morte attendue")
	}
	if n := avecCompte(); n != 0 {
		t.Fatal("ligne morte avec compte :", n)
	}
	if err := os.RemoveAll(chemin); err != nil {
		t.Fatal(err)
	}
	b.m.Tick()
	if b.lignesSalons(t) != 0 {
		t.Fatal("ligne gardée après reprise")
	}
	if _, err := b.creerPour(h, 4, 1); err != nil || avecCompte() != 1 {
		t.Fatal(err, avecCompte())
	}
	b.h.avancer(2 * time.Hour)
	b.m.Tick()
	if n := avecCompte(); n != 0 {
		t.Fatal("après échéance :", n)
	}
	if _, err := b.creerPour(h, 4, 24); err != nil || avecCompte() != 1 {
		t.Fatal(err, avecCompte())
	}
	if _, err := b.m.FermerDuCompte(*h); err != nil {
		t.Fatal(err)
	}
	b.m.Tick()
	if n := avecCompte(); n != 0 || b.lignesSalons(t) != 0 {
		t.Fatal("après fermeture :", n, b.lignesSalons(t))
	}
}

// Quitter et signaler par catégorie : un compte par catégorie sur le salon vivant, en mémoire ;
// le compte du salon rendu au premier signalement seulement ; catégorie hors de 1
// à 10 : refus, le membre reste.
func TestSignalementsParCategorie(t *testing.T) {
	p := paliersConfirme
	b := bancCompte(t, &p, nil)
	h := compteTest(1)
	c, _ := b.creerPour(h, 6, 24)
	b.entrer(t, c, true)
	var ms []Membre
	for range 3 {
		_, mb := b.entrerMembre(t, c, false)
		ms = append(ms, mb)
	}
	for _, cat := range []uint8{0, 11, 255} {
		if _, err := b.m.QuitterSignaler(ms[0], cat); !errors.Is(err, ErrBadRequest) {
			t.Fatal(cat, err)
		}
	}
	if len(b.m.Signalements()) != 0 {
		t.Fatal("refus comptés")
	}
	premier, err := b.m.QuitterSignaler(ms[0], 6)
	if err != nil || !premier {
		t.Fatal("premier :", premier, err)
	}
	for _, mb := range ms[1:] {
		if premier, err := b.m.QuitterSignaler(mb, CategorieAutre); err != nil || premier {
			t.Fatal("suivant :", premier, err)
		}
	}
	ss := b.m.Signalements()
	if len(ss) != 1 || !idValide(ss[0].ID) {
		t.Fatal(ss)
	}
	var want [NbCategories]int
	want[5], want[9] = 1, 2
	if ss[0].Categories != want {
		t.Fatalf("catégories : %v", ss[0].Categories)
	}
}

// Les signalements d'un salon sont oubliés à sa fin (destruction, échéance) ; un
// renouvellement les garde (le salon continue).
func TestSignalementsDuSalonOubliesALaFin(t *testing.T) {
	b := nouveauBanc(t, 200)
	c := b.creer(t, 6)
	b.entrer(t, c, true)
	_, m1 := b.entrerMembre(t, c, false)
	_, m2 := b.entrerMembre(t, c, false)
	if _, err := b.m.QuitterSignaler(m1, 4); err != nil {
		t.Fatal(err)
	}
	if _, err := b.m.Regler(c.gestion, ReglagesReq{Heures: 1}, nil); err != nil {
		t.Fatal(err)
	}
	if ss := b.m.Signalements(); len(ss) != 1 || ss[0].Categories[3] != 1 {
		t.Fatal("après renouvellement :", ss)
	}
	s := b.etat(t, c)
	if err := b.m.Detruire(c.gestion, nil); err != nil {
		t.Fatal(err)
	}
	if ss := b.m.Signalements(); len(ss) != 0 {
		t.Fatal("après destruction :", ss)
	}
	s.mu.Lock()
	reste := s.signalements
	s.mu.Unlock()
	if reste != ([NbCategories]int{}) {
		t.Fatal("tombe : catégories gardées", reste)
	}
	if _, err := b.m.QuitterSignaler(m2, 4); !errors.Is(err, ErrNotFound) {
		t.Fatal("salon détruit :", err)
	}

	c2 := b.creer(t, 4)
	b.entrer(t, c2, true)
	_, m3 := b.entrerMembre(t, c2, false)
	if _, err := b.m.QuitterSignaler(m3, 2); err != nil {
		t.Fatal(err)
	}
	b.h.avancer(25 * time.Hour)
	b.m.Tick()
	if ss := b.m.Signalements(); len(ss) != 0 {
		t.Fatal("après échéance :", ss)
	}
}

// lignesSalons : lignes de la table salons.
func (b *banc) lignesSalons(t *testing.T) int {
	t.Helper()
	var n int
	if err := b.db.QueryRow(`SELECT count(*) FROM salons`).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

// Tableau de bord (conception du compte §21.14.3) : un salon signalé se montre avec ses
// places, ses sièges et son échéance (pour « moins de 6 h » ou « plus de 6 h », jamais l'heure
// de création) ; son compte créateur se lit par l'identifiant interne (jamais rendu) ; la
// page le détruit par cet identifiant comme par un lien.
func TestSalonSignaleVue(t *testing.T) {
	p := paliersConfirme
	b := bancCompte(t, &p, nil)
	h := compteTest(1)
	c, err := b.creerPour(h, 6, 6)
	if err != nil {
		t.Fatal(err)
	}
	b.entrer(t, c, true)
	_, mb := b.entrerMembre(t, c, false)
	_, mb2 := b.entrerMembre(t, c, false)
	if _, err := b.m.QuitterSignaler(mb, 2); err != nil {
		t.Fatal(err)
	}
	ss := b.m.Signalements()
	if len(ss) != 1 || ss[0].Places != 6 || ss[0].Sieges != 2 {
		t.Fatalf("%+v", ss)
	}
	if d := ss[0].Expire.Sub(b.m.cfg.Now()); d <= 5*time.Hour || d > 6*time.Hour+15*time.Minute {
		t.Fatal("échéance :", d)
	}
	if x, err := b.m.CompteDuSalonID(ss[0].ID); err != nil || x == nil || *x != *h {
		t.Fatal(x, err)
	}
	if _, err := b.m.CompteDuSalonID("inconnu"); !errors.Is(err, ErrNotFound) {
		t.Fatal(err)
	}
	sans := b.creer(t, 4)
	if n, err := b.m.SalonsAvecCompte(); err != nil || n != 1 {
		t.Fatal("salons créés par un compte :", n, err)
	}
	_ = sans
	_ = mb2
	complet, err := b.m.DetruireAdminID(ss[0].ID)
	if err != nil || !complet {
		t.Fatal(complet, err)
	}
	if _, err := b.m.Meta(c.acces); !errors.Is(err, ErrNotFound) {
		t.Fatal("salon encore vivant :", err)
	}
	if len(b.m.Signalements()) != 0 {
		t.Fatal("signalements gardés")
	}
	if _, err := b.m.DetruireAdminID(ss[0].ID); !errors.Is(err, ErrNotFound) {
		t.Fatal("seconde destruction :", err)
	}
	if n, _ := b.m.SalonsAvecCompte(); n != 0 {
		t.Fatal(n)
	}
}

// Bannissement en ligne de commande (serveur en marche ou non) : chaque salon vivant du compte
// est détruit hors ligne (ligne morte, pièces, conversation, ligne), les autres gardés.
func TestFermerDuCompteHorsLigne(t *testing.T) {
	p := paliersConfirme
	b := bancCompte(t, &p, nil)
	h := compteTest(1)
	c1, _ := b.creerPour(h, 4, 24)
	c2, _ := b.creerPour(h, 4, 24)
	autre, _ := b.creerPour(compteTest(2), 4, 24)
	_, g := b.entrerMembre(t, c1, true)
	b.recevoir(t, g, trameD(0, 1))
	fichiers := []string{filepath.Join(b.cfg.DossierConversations, g.salon.id),
		filepath.Join(b.cfg.Pieces.Dir, b.pretePiece(t, g, 1, false))}
	for _, f := range fichiers {
		if _, err := os.Stat(f); err != nil {
			t.Fatal(err)
		}
	}
	n, err := FermerDuCompteHorsLigne(b.db, b.m.cfg.Pieces, b.m.cfg.DossierConversations, *h, b.m.cfg.Now())
	if err != nil || n != 2 {
		t.Fatal(n, err)
	}
	for _, f := range fichiers {
		if _, err := os.Stat(f); !errors.Is(err, os.ErrNotExist) {
			t.Fatal("fichier gardé :", err)
		}
	}
	for _, c := range []cles{c1, c2} {
		if _, err := b.m.Meta(c.acces); !errors.Is(err, ErrNotFound) {
			t.Fatal("salon du compte encore vivant :", err)
		}
	}
	if _, err := b.m.Meta(autre.acces); err != nil {
		t.Fatal(err)
	}
	if b.lignesSalons(t) != 1 {
		t.Fatal("lignes :", b.lignesSalons(t))
	}
}
