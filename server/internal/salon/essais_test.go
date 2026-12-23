package salon

import (
	"context"
	"errors"
	"testing"
	"testing/synctest"
	"time"
)

func TestEssaisParConnexionEtSalon(t *testing.T) {
	var e essais
	t0 := time.Unix(1_800_000_000, 0)
	for i := 1; i < EssaisParConnexion; i++ {
		if left, _ := e.echec("s", "a", t0); left != EssaisParConnexion-i {
			t.Fatal(i, left)
		}
	}
	if left, _ := e.echec("s", "a", t0); left != 0 {
		t.Fatal("3ᵉ : bloqué", left)
	}
	if d := e.attente("s", "a", t0.Add(30*time.Second)); d != 30*time.Second {
		t.Fatal("blocage de a :", d)
	}
	// Le créateur n'est jamais bloqué ; les autres connexions jamais retardées.
	if d := e.attente("s", cleCreateur("a"), t0); d != 0 {
		t.Fatal("créateur :", d)
	}
	if d := e.attente("s", "b", t0); d != 0 {
		t.Fatal("autre connexion :", d)
	}
	// Moins de SeuilSalon faux au total : pas de preuve anti-robot.
	if e.exige("s", false) {
		t.Fatal("preuve exigée trop tôt")
	}
	e.echec("s", "b", t0)
	e.echec("s", "c", t0) // 5 faux au total (proxys)
	if !e.exige("s", false) || e.exige("s", true) {
		t.Fatal("preuve anti-robot : exigée pour tous sauf le créateur")
	}
	if e.exige("autre", false) {
		t.Fatal("autre salon")
	}
	// Blocage levé après 1 min (décision n° 7 du 6 décembre).
	if d := e.attente("s", "a", t0.Add(time.Minute+time.Second)); d != 0 {
		t.Fatal("blocage levé :", d)
	}
	// Nouvelle invitation (oublier) : tout repart de zéro.
	e.oublier("s")
	if e.exige("s", false) {
		t.Fatal("oublié")
	}
}

// Table des connexions pleine : les entrées de plus de FenetreEssais laissent la place aux
// nouvelles, un salon attaqué sans cesse suit toujours les connexions fautives.
func TestEssaisPlaceRendue(t *testing.T) {
	var e essais
	t0 := time.Unix(1_800_000_000, 0)
	for i := range connexionsSuiviesMax {
		e.echec("s", string(rune(0x4e00+i)), t0)
	}
	t1 := t0.Add(FenetreEssais)
	for i := 1; i <= EssaisParConnexion; i++ {
		if left, _ := e.echec("s", "a", t1); left != EssaisParConnexion-i {
			t.Fatal("connexion non suivie :", i, left)
		}
	}
	if e.attente("s", "a", t1) == 0 {
		t.Fatal("connexion fautive non bloquée")
	}
}

func TestEssaisMemoireBornee(t *testing.T) {
	var e essais
	t0 := time.Unix(1_800_000_000, 0)
	for i := range connexionsSuiviesMax + 50 {
		e.echec("s", string(rune(0x4e00+i)), t0)
	}
	if n := len(e.s["s"].parQui); n != connexionsSuiviesMax {
		t.Fatal("connexions suivies :", n)
	}
}

// Changement de jour UTC : la clé de la connexion change ; le blocage et les essais déjà
// comptés suivent par la clé de la veille (« aujourd'hui|hier », Limiter.Connexion).
func TestEssaisAChevalSurMinuit(t *testing.T) {
	var e essais
	t0 := time.Unix(1_800_000_000, 0)
	e.echec("s", "J1", t0)
	e.echec("s", "J1", t0)
	// Lendemain : nouvelle clé J2, ancienne J1 donnée comme « hier » : 3ᵉ essai → bloqué.
	if left, _ := e.echec("s", "J2|J1", t0.Add(time.Hour)); left != 0 {
		t.Fatal("essais d'hier non repris :", left)
	}
	var f essais
	for range EssaisParConnexion {
		f.echec("s", "J1", t0)
	}
	if d := f.attente("s", "J2|J1", t0.Add(30*time.Second)); d != 30*time.Second {
		t.Fatal("blocage perdu au changement de jour :", d)
	}
}

// Essais oubliés à l'entrée réussie et après FenetreEssais ; créateur compté à part ; borne ferme.
func TestEssaisOublisCreateurEtBorne(t *testing.T) {
	t0 := time.Unix(1_800_000_000, 0)
	var e essais
	e.echec("s", "a", t0)
	e.echec("s", "a", t0)
	e.reussi("s", "a")
	if left, _ := e.echec("s", "a", t0); left != EssaisParConnexion-1 {
		t.Fatal("essais gardés après une entrée réussie", left)
	}
	// Deux fautes puis une troisième plus de FenetreEssais après la première : pas de blocage.
	e.echec("s", "b", t0)
	e.echec("s", "b", t0.Add(time.Hour))
	if left, _ := e.echec("s", "b", t0.Add(FenetreEssais+time.Minute)); left != EssaisParConnexion-1 {
		t.Fatal("essais anciens gardés", left)
	}
	// Créateur : ses fautes ne bloquent pas la même connexion sans S_gestion, et l'inverse.
	g := cleCreateur("c|c0")
	if g != "g:c|g:c0" || cleCreateur("") != "" {
		t.Fatal(g)
	}
	for i := 0; i < EssaisParConnexion; i++ {
		e.echec("s", g, t0)
	}
	if e.attente("s", g, t0) == 0 || e.attente("s", "c|c0", t0) != 0 {
		t.Fatal("créateur : blocage à part attendu")
	}
	// Borne ferme : au-delà de salonsSuivisMax, un salon de plus n'est pas suivi.
	var f essais
	f.s = map[string]*essaisSalon{}
	for i := 0; i < salonsSuivisMax; i++ {
		f.s[string(rune(i))+"x"] = &essaisSalon{dernier: t0}
	}
	for i := 0; i < 5; i++ {
		f.echec("nouveau", "z", t0)
	}
	if len(f.s) != salonsSuivisMax || f.attente("nouveau", "z", t0) != 0 {
		t.Fatal("borne dépassée", len(f.s))
	}
}

// Décision du propriétaire du 6 décembre (campagne d'essais, n° 7) : blocage progressif par
// connexion et par salon : 1 min au 3ᵉ essai faux, 5 min au 4ᵉ, 30 min du 5ᵉ au 10ᵉ, puis 24 h ;
// à la fin d'un blocage, les essais comptés restent.
func TestEssaisBlocageProgressif(t *testing.T) {
	var e essais
	now := time.Unix(1_800_000_000, 0)
	attendus := map[int]time.Duration{3: time.Minute, 4: 5 * time.Minute, 5: 30 * time.Minute,
		10: 30 * time.Minute, 11: BlocageEssais}
	for n := 1; n <= 11; n++ {
		if d := e.attente("s", "a", now); d != 0 {
			t.Fatalf("essai %d : encore bloqué %v", n, d)
		}
		left, d := e.echec("s", "a", now)
		if n < EssaisParConnexion {
			if left != EssaisParConnexion-n || d != 0 {
				t.Fatalf("essai %d : %d restants, %v", n, left, d)
			}
			continue
		}
		if left != 0 || d != delaiBlocage(n) {
			t.Fatalf("essai %d : %d restants, blocage %v (attendu %v)", n, left, d, delaiBlocage(n))
		}
		if w, ok := attendus[n]; ok && d != w {
			t.Fatalf("essai %d : blocage %v, attendu %v", n, d, w)
		}
		if got := e.attente("s", "a", now); got != d {
			t.Fatalf("essai %d : attente %v, attendu %v", n, got, d)
		}
		// Une autre connexion n'est jamais bloquée par celle-ci.
		if e.attente("s", "b", now) != 0 {
			t.Fatal("autre connexion bloquée")
		}
		if n < 11 {
			now = now.Add(d) // fin du blocage : l'essai suivant est permis
		}
	}
	// Une entrée réussie remet les essais à zéro (le blocage en cours finit à son heure).
	e.reussi("s", "a")
	now = now.Add(BlocageEssais)
	if left, _ := e.echec("s", "a", now); left != EssaisParConnexion-1 {
		t.Fatal("après une entrée réussie :", left)
	}
}

// Salon où personne n'est entré (aucun état en mémoire, jamais fini par oublier) : l'entretien en
// marche (Run) efface ses essais faux, donc les clés de connexion, BlocageEssais après le dernier.
func TestEssaisPurgesEnMarche(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		b := nouveauBanc(t, 200)
		c := b.creer(t, 4)
		var bp *BadPassword
		if _, err := b.m.Rejoindre(c.acces, secret(0xEE), nil, "x", false); !errors.As(err, &bp) {
			t.Fatal(err)
		}
		suivis := func() int {
			b.m.faux.mu.Lock()
			defer b.m.faux.mu.Unlock()
			return len(b.m.faux.s)
		}
		ctx, cancel := context.WithCancel(context.Background())
		fini := make(chan struct{})
		go func() { b.m.Run(ctx); close(fini) }()
		time.Sleep(1500 * time.Millisecond)
		avant := suivis()
		b.h.avancer(BlocageEssais + time.Second)
		time.Sleep(1500 * time.Millisecond)
		apres := suivis()
		cancel()
		<-fini
		if avant != 1 || apres != 0 {
			t.Fatalf("salons suivis : %d puis %d, 1 puis 0 attendus", avant, apres)
		}
	})
}
