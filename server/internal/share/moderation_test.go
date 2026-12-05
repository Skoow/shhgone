package share

import (
	"bytes"
	"errors"
	"strings"
	"testing"
	"time"
)

// D42-77 : destruction par l'administration, pierre tombale de ce seul partage (empreinte du
// vérificateur, jour de fin), réponse « modéré » pour lui seul, purge par Sweep après 30 à
// 31 jours ; rien d'autre n'est écrit.
func TestModerationPartage(t *testing.T) {
	s, c := newSvc(t)
	k, autre, parExpediteur := newKeys(), newKeys(), newKeys()
	id := ready(t, s, k, 1, 1, 1)
	ready(t, s, autre, 1, 1, 1)
	id3 := ready(t, s, parExpediteur, 1, 1, 1)
	if s.Modere(k.acces) {
		t.Fatal("modéré avant la destruction")
	}
	// Lien inconnu : ErrNotFound, aucune ligne posée.
	if err := s.ModererAdmin(rnd(32)); !errors.Is(err, ErrNotFound) {
		t.Fatal(err)
	}
	if n := compteModerations(t, s); n != 0 {
		t.Fatal("pierre tombale pour un lien inconnu :", n)
	}
	if err := s.ModererAdmin(k.acces); err != nil {
		t.Fatal(err)
	}
	gone(t, s, id)
	if _, err := s.Meta(k.acces); !errors.Is(err, ErrNotFound) {
		t.Fatal("Meta :", err)
	}
	if !s.Modere(k.acces) {
		t.Fatal("pierre tombale absente")
	}
	// Supprimé par son expéditeur : message ordinaire, pas de pierre tombale.
	if err := s.DestroyManaged(parExpediteur.gestion); err != nil {
		t.Fatal(err)
	}
	gone(t, s, id3)
	for _, x := range [][]byte{autre.acces, parExpediteur.acces, k.gestion, k.preuve, rnd(32), nil, k.acces[:31]} {
		if s.Modere(x) {
			t.Fatal("modéré à tort (oracle sur un autre lien)")
		}
	}
	// Seconde destruction du même lien : introuvable, la pierre tombale reste.
	if err := s.ModererAdmin(k.acces); !errors.Is(err, ErrNotFound) || !s.Modere(k.acces) {
		t.Fatal(err)
	}
	// ADMIN-19 : le jour de la suppression se relit (minuit UTC du jour même) ; rien pour un
	// autre lien.
	jour, ok := JourModeration(s.DB, Verifier(k.acces), s.Now())
	if n := s.Now().UTC(); !ok || jour != time.Date(n.Year(), n.Month(), n.Day(), 0, 0, 0, 0, time.UTC) {
		t.Fatal("jour de modération :", jour, ok, n)
	}
	if _, ok := JourModeration(s.DB, Verifier(autre.acces), s.Now()); ok {
		t.Fatal("jour de modération pour un autre lien")
	}

	// Rien d'autre que l'empreinte (≠ V_accès, ≠ K_accès) et le jour de fin (minuit UTC).
	var e []byte
	var fin int64
	if err := s.DB.QueryRow(`SELECT empreinte, fin FROM moderations`).Scan(&e, &fin); err != nil {
		t.Fatal(err)
	}
	if len(e) != 32 || bytes.Equal(e, Verifier(k.acces)) || bytes.Equal(e, k.acces) || !bytes.Equal(e, EmpreinteModeration(Verifier(k.acces))) {
		t.Fatal("empreinte gardée")
	}
	if fin%86400 != 0 || fin <= c.Now().Add(DureeModeration).Unix() || fin > c.Now().Add(DureeModeration+24*time.Hour).Unix() {
		t.Fatal("fin :", time.Unix(fin, 0).UTC())
	}
	cols := []string{}
	rows, err := s.DB.Query(`SELECT name FROM pragma_table_info('moderations') ORDER BY cid`)
	if err != nil {
		t.Fatal(err)
	}
	for rows.Next() {
		var n string
		rows.Scan(&n)
		cols = append(cols, n)
	}
	rows.Close()
	if strings.Join(cols, ",") != "empreinte,fin" {
		t.Fatal("colonnes :", cols)
	}

	// Purge : encore là la veille de la fin, effacée par la passe de nettoyage ensuite.
	c.Add(time.Unix(fin, 0).Sub(c.Now()) - time.Hour)
	if _, err := s.Sweep(); err != nil {
		t.Fatal(err)
	}
	if !s.Modere(k.acces) || compteModerations(t, s) != 1 {
		t.Fatal("purgée trop tôt")
	}
	c.Add(time.Hour)
	if s.Modere(k.acces) {
		t.Fatal("échue mais encore « modéré »")
	}
	if _, err := s.Sweep(); err != nil {
		t.Fatal(err)
	}
	if compteModerations(t, s) != 0 {
		t.Fatal("pierre tombale échue non purgée")
	}
}

func compteModerations(t *testing.T, s *Service) int {
	t.Helper()
	var n int
	if err := s.DB.QueryRow(`SELECT count(*) FROM moderations`).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}
