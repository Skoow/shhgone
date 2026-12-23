package paiement

import (
	"errors"
	"testing"
	"time"
)

// OFFRES-4 (campagne d'essais du 6 décembre) : un pass dont la limite du jour ou la réserve du
// mois est atteinte est refusé AVANT toute signature. Preuve : un lot dont toutes les demandes
// porteraient un mauvais octet de token_key_id (refusé par la validation, qui précède la
// signature) reçoit l'erreur du pass, pas ErrJeton : la vérification du pass vient en premier.
func TestEmettreRefuseAvantSignature(t *testing.T) {
	b, j := bancJetons(t)
	c := b.commander(t, passN(1), plusMois)
	b.webhook(t, confirme(c, "pi_1", 1000))
	spki := clePour(t, j, Plus, 0)
	r, _ := client(t, spki, "shhgone.test")
	faux := append([]byte(nil), r...)
	faux[2] ^= 0xff
	lot := make([][]byte, MaxRequetes)
	for i := range lot {
		lot[i] = faux
	}
	// Pass valable : la validation refuse le lot (rien n'est décompté).
	if _, _, err := j.Emettre(b.s, passN(1), lot); err != ErrJeton {
		t.Fatal("lot invalide :", err)
	}
	// Limite du jour atteinte (réserve du mois suffisante) : ErrLimiteJour, avant la validation.
	if _, err := b.db.Exec(`UPDATE passes SET emis_jour=?, emis_n=?`, jourDe(b.now), EmisParJour(Plus)); err != nil {
		t.Fatal(err)
	}
	if _, _, err := j.Emettre(b.s, passN(1), lot); !errors.Is(err, ErrLimiteJour) {
		t.Fatal("limite du jour vérifiée après la validation (ou la signature) :", err)
	}
	// Réserve du mois vide : ErrPasDeJetons (prime sur la limite du jour), avant la validation.
	if _, err := b.db.Exec(`UPDATE passes SET jetons=0`); err != nil {
		t.Fatal(err)
	}
	if _, _, err := j.Emettre(b.s, passN(1), lot); !errors.Is(err, ErrPasDeJetons) {
		t.Fatal("réserve du mois vérifiée après la validation :", err)
	}
	// Pass inconnu : ErrPasDeJetons, avant la validation.
	if _, _, err := j.Emettre(b.s, passN(9), lot); !errors.Is(err, ErrPasDeJetons) {
		t.Fatal("pass inconnu :", err)
	}
	// Le lendemain (minuit à Paris), la limite du jour repart, la réserve du mois reste vide.
	if _, err := b.db.Exec(`UPDATE passes SET jetons=?`, reserve(Plus)); err != nil {
		t.Fatal(err)
	}
	b.now = b.now.Add(24 * time.Hour)
	r2, _ := client(t, clePour(t, j, Plus, 0), "shhgone.test")
	if _, _, err := j.Emettre(b.s, passN(1), [][]byte{r2}); err != nil {
		t.Fatal("lendemain :", err)
	}
}

// OFFRES-4 : au plus LotsParMinute demandes d'émission par pass et par minute (ErrTrop au-delà,
// même pour un lot invalide), compteur propre à chaque pass, remis à zéro à la minute suivante.
func TestEmettreLotsParMinute(t *testing.T) {
	b, j := bancJetons(t)
	b.now = time.Date(2026, 11, 19, 15, 4, 0, 0, time.UTC)
	for _, n := range []byte{1, 2} {
		c := b.commander(t, passN(n), plusMois)
		b.webhook(t, confirme(c, "pi_"+string('0'+rune(n)), 1000))
	}
	invalide := [][]byte{make([]byte, 3)}
	for i := 0; i < LotsParMinute; i++ {
		if _, _, err := j.Emettre(b.s, passN(1), invalide); err != ErrJeton {
			t.Fatal(i, err)
		}
	}
	if _, _, err := j.Emettre(b.s, passN(1), invalide); !errors.Is(err, ErrTrop) {
		t.Fatal("au-delà de la limite par minute :", err)
	}
	// Un autre pass n'est pas touché.
	if _, _, err := j.Emettre(b.s, passN(2), invalide); err != ErrJeton {
		t.Fatal("autre pass :", err)
	}
	b.now = b.now.Add(time.Minute)
	if _, _, err := j.Emettre(b.s, passN(1), invalide); err != ErrJeton {
		t.Fatal("minute suivante :", err)
	}
}

// OFFRES-4 : au plus placesEmission signatures en même temps ; une demande qui n'obtient pas de
// place dans attentePlace reçoit ErrOccupe, sans rien décompter.
func TestEmettrePlaces(t *testing.T) {
	b, j := bancJetons(t)
	c := b.commander(t, passN(1), plusMois)
	b.webhook(t, confirme(c, "pi_1", 1000))
	r, _ := client(t, clePour(t, j, Plus, 0), "shhgone.test")
	for range placesEmission {
		j.places <- struct{}{}
	}
	if _, _, err := j.Emettre(b.s, passN(1), [][]byte{r}); !errors.Is(err, ErrOccupe) {
		t.Fatal("places pleines :", err)
	}
	for range placesEmission {
		<-j.places
	}
	if e := b.etat(t, passN(1)); e.Reste != reserve(Plus) {
		t.Fatal("décompté sans signature :", e.Reste)
	}
	if _, _, err := j.Emettre(b.s, passN(1), [][]byte{r}); err != nil {
		t.Fatal(err)
	}
}

// Une place libre est toujours prise, même si le délai est déjà passé quand la demande reprend la
// main (machine très chargée) : select choisissait au hasard entre la place et le délai.
func TestPlaceLibrePriseApresLeDelai(t *testing.T) {
	p := NouvellesPlaces()
	for i := range 200 {
		if err := p.prendre(0); err != nil {
			t.Fatalf("essai %d : place libre refusée : %v", i, err)
		}
		p.Rendre()
	}
}

// Jeton d'appel : plafond du jour vérifié avant la validation, donc avant toute signature ; et la
// signature attend une place, comme Emettre.
func TestEmettreAppelRefuseAvantSignature(t *testing.T) {
	b, j := bancJetons(t)
	c := b.commander(t, passN(1), plusMois)
	b.webhook(t, confirme(c, "pi_1", 1000))
	cles, err := j.ClesAppel()
	if err != nil {
		t.Fatal(err)
	}
	r, _ := client(t, cles[0].SPKI, "shhgone.test")
	for range placesEmission {
		j.places <- struct{}{}
	}
	if _, err := j.EmettreAppel(b.s, passN(1), r); !errors.Is(err, ErrOccupe) {
		t.Fatal("places pleines :", err)
	}
	for range placesEmission {
		<-j.places
	}
	if _, err := j.EmettreAppel(b.s, passN(1), r); err != nil {
		t.Fatal(err)
	}
	faux := append([]byte(nil), r...)
	faux[2] ^= 0xff
	if _, err := j.EmettreAppel(b.s, passN(1), faux); err != ErrJeton {
		t.Fatal("demande invalide :", err)
	}
	if _, err := b.db.Exec(`UPDATE appels_jour SET n=?`, AppelsParJour(Plus)); err != nil {
		t.Fatal(err)
	}
	if _, err := j.EmettreAppel(b.s, passN(1), faux); !errors.Is(err, ErrLimiteAppels) {
		t.Fatal("plafond vérifié après la validation (ou la signature) :", err)
	}
}
