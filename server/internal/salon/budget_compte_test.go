package salon

import (
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/share"
)

// Budget de pièces jointes et de vocaux par compte, pour l'ensemble de ses salons (décision du
// propriétaire du 6 décembre ; spec salon v3 §21) : Gratuit 2 Gio, Plus 6 Gio, Pro 10 Gio,
// vérifié dans la même requête SQL conditionnelle que le budget du salon.

var (
	palierBGratuit = Palier{Salons: 10, Places: 20, Heures: 24, Offre: 0}
	palierBPlus    = Palier{Salons: 10, Places: 20, Heures: 24, Offre: 1}
	palierBPro     = Palier{Salons: 10, Places: 20, Heures: 24, Offre: 2}
)

// salonDuCompte : salon créé pour le compte h, créateur entré ; rend le créateur.
func (b *banc) salonDuCompte(t *testing.T, h *[16]byte) Membre {
	t.Helper()
	_, mb := b.salonDuCompteCles(t, h)
	return mb
}

func (b *banc) salonDuCompteCles(t *testing.T, h *[16]byte) (cles, Membre) {
	t.Helper()
	c, err := b.creerPour(h, 2, 24)
	if err != nil {
		t.Fatal("création pour le compte :", err)
	}
	_, mb := b.entrerMembre(t, c, true)
	return c, mb
}

// octetsCompte : pieces_bytes + vocaux_bytes de tous les salons du compte h.
func (b *banc) octetsCompte(t *testing.T, h *[16]byte) int64 {
	t.Helper()
	var n int64
	if err := b.db.QueryRow(`SELECT coalesce(sum(pieces_bytes+vocaux_bytes),0) FROM salons WHERE compte=?`, h[:]).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

// vocauxPris : vocaux_bytes du salon de s.
func (b *banc) vocauxPris(t *testing.T, s *salon) int64 {
	t.Helper()
	var n int64
	if err := b.db.QueryRow(`SELECT vocaux_bytes FROM salons WHERE id=?`, s.id).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

// remplir : pieces_bytes du salon de s posé à n (place prise sans fichier, pour les tests).
func (b *banc) remplir(t *testing.T, s *salon, n int64) {
	t.Helper()
	if _, err := b.db.Exec(`UPDATE salons SET pieces_bytes=? WHERE id=?`, n, s.id); err != nil {
		t.Fatal(err)
	}
}

func TestBudgetCompteValeurs(t *testing.T) {
	if BudgetGratuit != 2147483648 || BudgetPlus != 6442450944 || BudgetPro != 10737418240 {
		t.Fatal("budgets", BudgetGratuit, BudgetPlus, BudgetPro)
	}
	for offre, want := range map[int]int64{0: BudgetGratuit, 1: BudgetPlus, 2: BudgetPro, 3: BudgetPro, -1: BudgetGratuit} {
		if got := BudgetCompte(offre); got != want {
			t.Fatal("offre", offre, got)
		}
	}
}

// Deux salons du même compte Gratuit partagent ses 2 Gio : le second refuse un fichier que son
// propre budget de salon accepterait (ErrBudgetCompte, distinct d'ErrBudget, sans chiffre) ; un
// fichier plus petit passe tant qu'il reste de la place ; les vocaux comptent aussi.
func TestBudgetCompteAtteintDeuxSalons(t *testing.T) {
	creux(t)
	p := palierBGratuit
	b := bancCompte(t, &p, nil)
	h := compteTest(1)
	a := b.salonDuCompte(t, h)
	c := b.salonDuCompte(t, h)
	for range 3 {
		b.creerPiece(t, a, 8000, false)
	}
	b.creerPiece(t, c, 8000, false)
	pris := 4 * share.TotalSize(8000)
	if got := b.octetsCompte(t, h); got != pris {
		t.Fatal("octets du compte", got)
	}
	_, err := b.m.CreerPiece(c, 8000, false)
	var ps *PlaceSalon
	if !errors.Is(err, ErrBudgetCompte) || errors.Is(err, ErrBudget) || errors.As(err, &ps) {
		t.Fatal("cinquième palier 8 000, deuxième salon :", err)
	}
	if got := b.budgetPris(t, c.salon); got != share.TotalSize(8000) {
		t.Fatal("refus compté dans le salon", got)
	}
	b.creerPiece(t, c, 400, false) // 26 220 848 o ≤ 49 819 456 o restants
	pris += share.TotalSize(400)
	// Vocal : la réserve de départ couvre un palier 16 (1 048 880 o) ; compté dans vocaux_bytes,
	// jamais dans pieces_bytes.
	b.creerPiece(t, c, 16, true)
	pris += share.TotalSize(16)
	if got, v := b.octetsCompte(t, h), b.vocauxPris(t, c.salon); got != pris || v != share.TotalSize(16) {
		t.Fatal("après le vocal :", got, v)
	}
	if got := b.budgetPris(t, c.salon); got != share.TotalSize(8000)+share.TotalSize(400) {
		t.Fatal("vocal compté dans le budget du salon", got)
	}
	// Reste 22 549 728 o : un 400 ne passe plus, ni dans l'un ni dans l'autre salon.
	for _, mb := range []Membre{a, c} {
		if _, err := b.m.CreerPiece(mb, 400, false); !errors.Is(err, ErrBudgetCompte) {
			t.Fatal("palier 400 au-delà du budget du compte :", err)
		}
	}
	// Vocal refusé au-delà du budget : réserve du siège rendue.
	b.remplir(t, a.salon, b.budgetPris(t, a.salon)+BudgetGratuit-pris-1)
	avant := b.reserveDe(c)
	if _, err := b.m.CreerPiece(c, 1, true); !errors.Is(err, ErrBudgetCompte) {
		t.Fatal("vocal au-delà du budget du compte :", err)
	}
	if got := b.reserveDe(c); got != avant {
		t.Fatal("réserve vocale non rendue :", avant, got)
	}
	if got := b.octetsCompte(t, h); got != BudgetGratuit-1 {
		t.Fatal("refus comptés", got)
	}
}

// La place revient au budget du compte à l'effacement : retrait par l'auteur, règle de la
// trame (24 h au plus ; ici 5 min), fin du salon.
func TestBudgetCompteRenduApresEffacement(t *testing.T) {
	p := palierBGratuit
	b := bancCompte(t, &p, nil)
	h := compteTest(2)
	ca, a := b.salonDuCompteCles(t, h)
	c := b.salonDuCompte(t, h)
	defer b.connecte(t, a)()
	fichier := b.pretePiece(t, a, 16, false)
	vocal := b.pretePiece(t, a, 16, true)
	lie := b.pretePiece(t, a, 1, false)
	b.lier(t, a, byte(CinqMinutes)<<1, lie)
	pris := 2*share.TotalSize(16) + share.TotalSize(1)
	b.remplir(t, c.salon, BudgetGratuit-pris)
	if _, err := b.m.CreerPiece(c, 1, false); !errors.Is(err, ErrBudgetCompte) {
		t.Fatal("compte plein :", err)
	}
	// Retrait d'un fichier, puis d'un vocal.
	if err := b.m.RetirerPiece(a, fichier); err != nil {
		t.Fatal(err)
	}
	if got := b.octetsCompte(t, h); got != BudgetGratuit-share.TotalSize(16) {
		t.Fatal("fichier retiré non rendu", got)
	}
	if err := b.m.RetirerPiece(a, vocal); err != nil {
		t.Fatal(err)
	}
	if got, v := b.octetsCompte(t, h), b.vocauxPris(t, a.salon); got != BudgetGratuit-2*share.TotalSize(16) || v != 0 {
		t.Fatal("vocal retiré non rendu", got, v)
	}
	// Effacement par la règle de la trame.
	b.h.avancer(5 * time.Minute)
	b.m.Tick()
	if f, l := b.surDisque(t, lie); f || l {
		t.Fatal("pièce échue encore là", f, l)
	}
	if got := b.octetsCompte(t, h); got != BudgetGratuit-pris {
		t.Fatal("pièce échue non rendue", got)
	}
	b.creerPiece(t, c, 16, false)
	// Fin du salon : sa place quitte le compte.
	if err := b.m.Detruire(ca.gestion, nil); err != nil {
		t.Fatal(err)
	}
	b.m.Tick()
	if got := b.octetsCompte(t, h); got != BudgetGratuit-pris+share.TotalSize(16) || got != b.budgetPris(t, c.salon) {
		t.Fatal("fin du salon : place non rendue", got)
	}
}

// Offre qui change : lue à chaque création. Plus (6 Gio) accepte ce que Gratuit refuse ; une
// offre qui baisse refuse toute nouvelle pièce au-delà du nouveau budget sans rien effacer ;
// remontée à Pro, elle accepte de nouveau.
func TestBudgetCompteOffreChange(t *testing.T) {
	creux(t)
	p := palierBPlus
	b := bancCompte(t, &p, nil)
	h := compteTest(3)
	var salons []Membre
	for range 3 {
		salons = append(salons, b.salonDuCompte(t, h))
	}
	b.remplir(t, salons[0].salon, Budget)
	b.remplir(t, salons[1].salon, Budget)
	id := b.creerPiece(t, salons[2], 8000, false) // 4 Gio + 0,49 Gio ≤ 6 Gio
	p = palierBGratuit
	if _, err := b.m.CreerPiece(salons[2], 1, false); !errors.Is(err, ErrBudgetCompte) {
		t.Fatal("offre baissée :", err)
	}
	if _, err := b.m.CreerPiece(salons[2], 1, true); !errors.Is(err, ErrBudgetCompte) {
		t.Fatal("offre baissée, vocal :", err)
	}
	if f, l := b.surDisque(t, id); !f || !l {
		t.Fatal("pièce effacée par la baisse de l'offre", f, l)
	}
	if got := b.octetsCompte(t, h); got != 2*Budget+share.TotalSize(8000) {
		t.Fatal("octets changés par la baisse", got)
	}
	p = palierBPro
	b.creerPiece(t, salons[2], 8000, false)
	// Palier illisible (compte supprimé ou banni entre-temps) : budget Gratuit, le plus petit.
	e := errors.New("compte inconnu")
	b.m.cfg.Palier = func([16]byte) (Palier, error) { return Palier{}, e }
	if _, err := b.m.CreerPiece(salons[2], 1, false); !errors.Is(err, ErrBudgetCompte) {
		t.Fatal("palier illisible :", err)
	}
	// Sans crochet (SHH_COMPTES=0 après la création) : budget Gratuit aussi.
	b.m.cfg.Palier = nil
	if _, err := b.m.CreerPiece(salons[2], 1, false); !errors.Is(err, ErrBudgetCompte) {
		t.Fatal("sans crochet :", err)
	}
}

// Un compte n'affecte jamais un autre compte, ni un salon sans compte.
func TestBudgetCompteIsole(t *testing.T) {
	p := palierBGratuit
	b := bancCompte(t, &p, nil)
	plein, autre := compteTest(4), compteTest(5)
	x := b.salonDuCompte(t, plein)
	y := b.salonDuCompte(t, autre)
	b.remplir(t, x.salon, Budget)
	if _, err := b.m.CreerPiece(b.salonDuCompte(t, plein), 1, false); !errors.Is(err, ErrBudgetCompte) {
		t.Fatal("compte plein :", err)
	}
	b.creerPiece(t, y, 16, false)
	b.creerPiece(t, y, 16, true)
	if got := b.octetsCompte(t, autre); got != 2*share.TotalSize(16) {
		t.Fatal("autre compte", got)
	}
	_, z := b.entrerMembre(t, b.creer(t, 2), true) // salon sans compte
	b.creerPiece(t, z, 16, false)
	b.creerPiece(t, z, 16, true)
	if got := b.octetsCompte(t, plein); got != Budget {
		t.Fatal("compte plein changé par les autres", got)
	}
}

// Deux créations simultanées dans deux salons du même compte : une seule passe quand il ne
// reste de la place que pour une (requête conditionnelle atomique).
func TestBudgetCompteConcurrent(t *testing.T) {
	p := palierBGratuit
	b := bancCompte(t, &p, nil)
	h := compteTest(6)
	a, c := b.salonDuCompte(t, h), b.salonDuCompte(t, h)
	b.remplir(t, a.salon, Budget-share.TotalSize(16)) // reste la place d'un palier 16
	for range 10 {
		var wg sync.WaitGroup
		var mu sync.Mutex
		var ok []string
		for _, mb := range []Membre{a, c} {
			wg.Go(func() {
				if id, err := b.m.CreerPiece(mb, 16, false); err == nil {
					mu.Lock()
					ok = append(ok, id)
					mu.Unlock()
				} else if !errors.Is(err, ErrBudgetCompte) && !errors.Is(err, ErrBudget) {
					t.Error(err)
				}
			})
		}
		wg.Wait()
		if len(ok) != 1 || b.octetsCompte(t, h) != Budget {
			t.Fatal("créations simultanées :", len(ok), b.octetsCompte(t, h))
		}
		for _, mb := range []Membre{a, c} {
			_ = b.m.RetirerPiece(mb, ok[0])
		}
		b.m.Tick()
		if got := b.octetsCompte(t, h); got != Budget-share.TotalSize(16) {
			t.Fatal("après retrait", got)
		}
	}
}

// poserVocaux : vocaux_bytes du salon de s posé à n (vocaux déjà envoyés, pour les tests :
// remplir 2 Gio de vrais vocaux demanderait des jours de réserve vocale).
func (b *banc) poserVocaux(t *testing.T, s *salon, n int64) {
	t.Helper()
	if _, err := b.db.Exec(`UPDATE salons SET vocaux_bytes=? WHERE id=?`, n, s.id); err != nil {
		t.Fatal(err)
	}
}

// Vocaux comptés dans les 2 Gio du salon (décision du propriétaire du 6 décembre ; salon v3
// §21) : un salon ne prend jamais plus de 2 Gio du budget du compte, même de vocaux seuls. Des
// vocaux remplissent exactement le salon, puis tout vocal ou fichier y est refusé avec la place
// du salon (*PlaceSalon, reste 0), jamais budget_compte, alors que le compte Pro a encore
// 8 Gio ; budget_left (entrée) compte les vocaux ; un autre salon du même compte garde ses
// 2 Gio ; un vocal effacé rend sa place.
func TestBudgetSalonVocaux(t *testing.T) {
	creux(t)
	p := palierBPro
	b := bancCompte(t, &p, nil)
	h := compteTest(7)
	ca, err := b.creerPour(h, 4, 24) // deux invités entrent ensuite, pour lire budget_left
	if err != nil {
		t.Fatal(err)
	}
	_, a := b.entrerMembre(t, ca, true)
	c := b.salonDuCompte(t, h)
	t16 := share.TotalSize(16)
	b.poserVocaux(t, a.salon, Budget-2*t16)
	v1 := b.pretePiece(t, a, 16, true)
	b.creerPiece(t, a, 16, true) // salon plein, à l'octet près
	if got := b.vocauxPris(t, a.salon); got != Budget || b.budgetPris(t, a.salon) != 0 {
		t.Fatal("vocaux du salon", got, b.budgetPris(t, a.salon))
	}
	avant := b.reserveDe(a)
	for _, vocal := range []bool{true, false} {
		var ps *PlaceSalon
		_, err := b.m.CreerPiece(a, 1, vocal)
		if !errors.As(err, &ps) || ps.Reste != 0 || errors.Is(err, ErrBudgetCompte) {
			t.Fatal("salon plein de vocaux, vocal", vocal, ":", err)
		}
	}
	if got := b.reserveDe(a); got != avant {
		t.Fatal("réserve vocale non rendue :", avant, got)
	}
	if got := b.octetsCompte(t, h); got != Budget {
		t.Fatal("refus comptés", got)
	}
	if e := b.entrer(t, ca, false); e.BudgetLeft != 0 {
		t.Fatal("budget_left d'un salon plein de vocaux :", e.BudgetLeft)
	}
	// L'autre salon du même compte garde ses 2 Gio : fichier puis vocal, à l'octet près.
	b.creerPiece(t, c, 8000, false)
	b.remplir(t, c.salon, Budget-t16)
	b.creerPiece(t, c, 16, true)
	if got := b.octetsCompte(t, h); got != 2*Budget {
		t.Fatal("deux salons pleins", got)
	}
	// Vocal effacé : sa place revient au salon (et au compte).
	if err := b.m.RetirerPiece(a, v1); err != nil {
		t.Fatal(err)
	}
	if got := b.vocauxPris(t, a.salon); got != Budget-t16 {
		t.Fatal("vocal retiré non rendu", got)
	}
	if e := b.entrer(t, ca, false); e.BudgetLeft != t16 {
		t.Fatal("budget_left après le retrait :", e.BudgetLeft)
	}
	b.creerPiece(t, a, 16, true)
	if got := b.octetsCompte(t, h); got != 2*Budget {
		t.Fatal("après le nouveau vocal", got)
	}
}

// budget_left n'est jamais négatif : un salon d'avant le 6 décembre a pu garder plus de 2 Gio
// de fichiers et de vocaux (les vocaux n'y comptaient pas), et le client refuse un nombre
// négatif.
func TestBudgetLeftJamaisNegatif(t *testing.T) {
	b := nouveauBanc(t, 200)
	c := b.creer(t, 3)
	_, mb := b.entrerMembre(t, c, true)
	b.remplir(t, mb.salon, Budget-share.TotalSize(16))
	b.poserVocaux(t, mb.salon, 5*share.TotalSize(16))
	if e := b.entrer(t, c, false); e.BudgetLeft != 0 {
		t.Fatal("budget_left :", e.BudgetLeft)
	}
	var ps *PlaceSalon
	if _, err := b.m.CreerPiece(mb, 1, true); !errors.As(err, &ps) || ps.Reste != 0 {
		t.Fatal("vocal au-delà :", err)
	}
}
