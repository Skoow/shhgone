package salon

import (
	"crypto/sha256"
	"errors"
	"testing"
	"time"
)

// Droit payant par siège : absent à l'entrée ; ouvert pour CE siège jusqu'à la fin du salon ;
// une seconde ouverture l'apprend (deja) pour rendre son jeton ; un autre membre n'en profite
// pas ; un membre exclu, parti ou un salon échu n'ouvre ni ne lit rien.
func TestAppelPayeParSiege(t *testing.T) {
	b := nouveauBanc(t, 200)
	c := b.creer(t, 4)
	ea := b.entrer(t, c, false)
	eb := b.entrer(t, c, false)
	ma, err := b.m.Membre(ea.Jeton[:])
	if err != nil {
		t.Fatal(err)
	}
	mbb, err := b.m.Membre(eb.Jeton[:])
	if err != nil {
		t.Fatal(err)
	}
	if _, ok, err := b.m.AppelPaye(ma); ok || err != nil {
		t.Fatalf("aucun droit à l'entrée : %v %v", ok, err)
	}
	if n := b.m.Stats().AppelsOuverts; n != 0 {
		t.Fatal("tableau de bord, avant :", n)
	}
	s := b.etat(t, c)
	var fin time.Time
	sous(s, func() { fin = s.expires })

	reste, deja, err := b.m.OuvrirAppelPaye(ma)
	if err != nil || deja || reste != fin.Sub(b.h.Now()) {
		t.Fatalf("ouverture : %v %v %v", reste, deja, err)
	}
	if r, ok, err := b.m.AppelPaye(ma); !ok || err != nil || r != fin.Sub(b.h.Now()) {
		t.Fatalf("droit du siège : %v %v %v", r, ok, err)
	}
	// L'autre membre n'a rien gagné.
	if _, ok, err := b.m.AppelPaye(mbb); ok || err != nil {
		t.Fatalf("autre membre : %v %v", ok, err)
	}
	if n := b.m.Stats().AppelsOuverts; n != 1 {
		t.Fatal("tableau de bord :", n)
	}
	if _, deja, err := b.m.OuvrirAppelPaye(ma); err != nil || !deja {
		t.Fatalf("seconde ouverture : %v %v", deja, err)
	}

	// Membre exclu (jeton révoqué) : refusé.
	h := sha256.Sum256(eb.Jeton[:])
	sous(s, func() {
		delete(s.jetons, h)
		s.revoques[h] = struct{}{}
	})
	if _, _, err := b.m.AppelPaye(mbb); !errors.Is(err, ErrExcluded) {
		t.Fatal("exclu :", err)
	}
	if _, _, err := b.m.OuvrirAppelPaye(mbb); !errors.Is(err, ErrExcluded) {
		t.Fatal("exclu, ouverture :", err)
	}
	if _, _, _, _, err := b.m.AppelGratuit(mbb); !errors.Is(err, ErrExcluded) {
		t.Fatal("exclu, gratuit :", err)
	}
	// Membre parti (siège libéré) : introuvable.
	b.depart(s, ma.siege)
	if _, _, err := b.m.AppelPaye(ma); !errors.Is(err, ErrNotFound) {
		t.Fatal("parti :", err)
	}
	if _, _, err := b.m.OuvrirAppelPaye(Membre{}); !errors.Is(err, ErrNotFound) {
		t.Fatal("membre vide :", err)
	}
	if _, _, _, _, err := b.m.AppelGratuit(Membre{}); !errors.Is(err, ErrNotFound) {
		t.Fatal("membre vide, gratuit :", err)
	}
}

// Fenêtre gratuite : 2 min par salon, ouverte par la première demande d'identifiants (celle de
// qui décroche : le site de l'appelant ne fait que sonder, campagne d'essais n° 8) ; la sonde
// n'ouvre rien ; un second membre y entre pour le temps qui reste ; trop près de la fin (moins
// de 10 s : finit), puis pendant 30 min : refus avec le délai exact ; ensuite une nouvelle
// fenêtre. Tout est compté sur l'horloge du serveur.
func TestAppelGratuitFenetre(t *testing.T) {
	b := nouveauBanc(t, 200)
	c := b.creer(t, 4)
	ea := b.entrer(t, c, false)
	eb := b.entrer(t, c, false)
	ma, _ := b.m.Membre(ea.Jeton[:])
	mbb, _ := b.m.Membre(eb.Jeton[:])

	// L'appelant sonde (sonnerie) : possible, rien d'ouvert, même longtemps après.
	for range 3 {
		ttl, attente, finit, err := b.m.AppelGratuitSonde(ma)
		if err != nil || ttl != AppelGratuitDuree || attente != 0 || finit {
			t.Fatalf("sonde : %v %v %v %v", ttl, attente, finit, err)
		}
		b.h.avancer(time.Minute)
	}
	if n := b.m.Stats().AppelsOuverts; n != 0 {
		t.Fatal("la sonde a ouvert la fenêtre :", n)
	}
	ttl, attente, nouveau, finit, err := b.m.AppelGratuit(ma)
	if err != nil || !nouveau || finit || ttl != AppelGratuitDuree || attente != AppelGratuitDuree+AttenteGratuite {
		t.Fatalf("ouverture : %v %v %v %v %v", ttl, attente, nouveau, finit, err)
	}
	if n := b.m.Stats().AppelsOuverts; n != 1 {
		t.Fatal("tableau de bord :", n)
	}
	b.h.avancer(90 * time.Second)
	if ttl, _, _, err := b.m.AppelGratuitSonde(mbb); err != nil || ttl != 30*time.Second {
		t.Fatalf("sonde, fenêtre ouverte : %v %v", ttl, err)
	}
	ttl, attente, nouveau, _, err = b.m.AppelGratuit(mbb)
	if err != nil || nouveau || ttl != 30*time.Second || attente != 30*time.Second+AttenteGratuite {
		t.Fatalf("second membre : %v %v %v %v", ttl, attente, nouveau, err)
	}
	b.h.avancer(25 * time.Second) // 5 s avant la fin : trop tard pour entrer
	ttl, attente, _, finit, err = b.m.AppelGratuit(mbb)
	if err != nil || ttl != 0 || !finit || attente != 5*time.Second+AttenteGratuite {
		t.Fatalf("trop tard : %v %v %v %v", ttl, attente, finit, err)
	}
	if _, _, finit, _ := b.m.AppelGratuitSonde(mbb); !finit {
		t.Fatal("sonde, trop tard : finit attendu")
	}
	b.h.avancer(5 * time.Second)
	if n := b.m.Stats().AppelsOuverts; n != 0 {
		t.Fatal("tableau de bord, fenêtre finie :", n)
	}
	b.h.avancer(AttenteGratuite - time.Second)
	ttl, attente, _, finit, err = b.m.AppelGratuit(ma)
	if err != nil || ttl != 0 || finit || attente != time.Second {
		t.Fatalf("attente : %v %v %v %v", ttl, attente, finit, err)
	}
	if ttl, attente, _, _ := b.m.AppelGratuitSonde(ma); ttl != 0 || attente != time.Second {
		t.Fatalf("sonde pendant l'attente : %v %v", ttl, attente)
	}
	b.h.avancer(time.Second)
	ttl, _, nouveau, _, err = b.m.AppelGratuit(mbb)
	if err != nil || !nouveau || ttl != AppelGratuitDuree {
		t.Fatalf("nouvelle fenêtre : %v %v %v", ttl, nouveau, err)
	}
}

// Les droits ne vont jamais au-delà de la fin du salon (un renouvellement peut la rapprocher) ;
// moins d'une seconde : rien à donner.
func TestAppelsBornesParLaFinDuSalon(t *testing.T) {
	b := nouveauBanc(t, 200)
	c := b.creer(t, 4)
	e := b.entrer(t, c, false)
	mb, err := b.m.Membre(e.Jeton[:])
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err := b.m.OuvrirAppelPaye(mb); err != nil {
		t.Fatal(err)
	}
	s := b.etat(t, c)
	sous(s, func() { s.expires = b.h.Now().Add(time.Hour) })
	if r, ok, err := b.m.AppelPaye(mb); err != nil || !ok || r != time.Hour {
		t.Fatalf("après raccourcissement : %v %v %v", r, ok, err)
	}
	if r, deja, err := b.m.OuvrirAppelPaye(mb); err != nil || !deja || r != time.Hour {
		t.Fatalf("seconde ouverture : %v %v %v", r, deja, err)
	}
	sous(s, func() { s.expires = b.h.Now().Add(time.Minute) })
	if ttl, _, _, _, err := b.m.AppelGratuit(mb); err != nil || ttl != time.Minute {
		t.Fatalf("gratuit borné : %v %v", ttl, err)
	}
	sous(s, func() { s.expires = b.h.Now().Add(500 * time.Millisecond) })
	if _, ok, err := b.m.AppelPaye(mb); ok || err != nil {
		t.Fatalf("moins d'une seconde : %v %v", ok, err)
	}
	if ttl, _, _, _, err := b.m.AppelGratuit(mb); ttl != 0 || err != nil {
		t.Fatalf("gratuit, moins d'une seconde : %v %v", ttl, err)
	}
}
