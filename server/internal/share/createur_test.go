package share

import (
	"context"
	"errors"
	"io"
	"testing"
)

// Ouverture du créateur (createur.go, décision du 5 décembre 2026) : lien, S_gestion et mot de
// passe ; aucune ouverture consommée, ni en « ready » ni en « draining » ; refus sans l'un des
// trois secrets ; un mot de passe faux compte un essai ; aucun segment de plus après
// la destruction.
func TestOuvertureCreateur(t *testing.T) {
	s, _ := newSvc(t)
	k := newKeys()
	id := ready(t, s, k, 1, 1, 1)

	m, err := s.MetaCreateur(k.acces, k.gestion)
	if err != nil || m.ID != id || m.OpensLeft != 1 {
		t.Fatalf("meta du créateur : %+v %v", m, err)
	}
	for i := 0; i < 3; i++ {
		o, err := s.UnlockCreateur(id, k.acces, k.gestion, k.preuve)
		if err != nil || o.N != ouvertureCreateur || o.Grant != "" || len(o.Envelope) != EnvelopeLen {
			t.Fatalf("ouverture du créateur %d : %+v %v", i, o, err)
		}
	}
	if st, _ := s.Status(k.gestion); st.OpensUsed != 0 || st.State != "ready" {
		t.Fatalf("une ouverture du créateur a compté : %+v", st)
	}
	// Lecture d'un segment avec l'ouverture 0 ; « done » sans effet.
	seg, err := s.OpenSegmentCtx(context.Background(), id, 0, ouvertureCreateur)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := io.Copy(io.Discard, seg); err != nil {
		t.Fatal(err)
	}
	seg.Close()
	if err := s.Done(id, ouvertureCreateur); err != nil {
		t.Fatal(err)
	}

	// Secrets manquants ou d'un autre partage : introuvable, aucun essai compté.
	autre := newKeys()
	if _, err := s.MetaCreateur(k.acces, autre.gestion); !errors.Is(err, ErrNotFound) {
		t.Fatal("meta sans le bon S_gestion :", err)
	}
	if _, err := s.UnlockCreateur(id, k.acces, autre.gestion, k.preuve); !errors.Is(err, ErrNotFound) {
		t.Fatal("ouverture sans le bon S_gestion :", err)
	}
	if _, err := s.UnlockCreateur(id, autre.acces, k.gestion, k.preuve); !errors.Is(err, ErrNotFound) {
		t.Fatal("ouverture sans le bon K_accès :", err)
	}
	// Mot de passe faux : un essai, comme pour tout le monde.
	var bp *BadPassword
	if _, err := s.UnlockCreateur(id, k.acces, k.gestion, autre.preuve); !errors.As(err, &bp) || bp.AttemptsLeft != EssaisParConnexion-1 {
		t.Fatal("mot de passe faux :", err)
	}

	// Toutes les ouvertures prises (« draining ») : le créateur vérifie encore.
	if _, _, err := s.Unlock(id, k.acces, k.preuve); err != nil {
		t.Fatal(err)
	}
	if _, err := s.MetaCreateur(k.acces, k.gestion); err != nil {
		t.Fatal("meta du créateur en draining :", err)
	}
	if o, err := s.UnlockCreateur(id, k.acces, k.gestion, k.preuve); err != nil || o.OpensLeft != 0 {
		t.Fatalf("créateur en draining : %+v %v", o, err)
	}
	if st, _ := s.Status(k.gestion); st.OpensUsed != 1 {
		t.Fatalf("ouvertures : %+v", st)
	}

	// Détruit par le créateur : plus rien, l'ouverture 0 non plus (aucune grâce).
	if err := s.DestroyManaged(k.gestion); err != nil {
		t.Fatal(err)
	}
	if _, err := s.OpenSegmentCtx(context.Background(), id, 0, ouvertureCreateur); err == nil {
		t.Fatal("ouverture du créateur servie après la destruction")
	}
	if _, err := s.UnlockCreateur(id, k.acces, k.gestion, k.preuve); !errors.Is(err, ErrNotFound) {
		t.Fatal("créateur après destruction :", err)
	}
}

// Le créateur revérifie son partage autant de fois qu'un destinataire y revient : lu en entier à
// chaque entrée, puis borné.
func TestCreateurRelit(t *testing.T) {
	s, _ := newSvc(t)
	k := newKeys()
	id := ready(t, s, k, 1, 1, 1)
	for i := range MaxReopens + 1 {
		if _, err := s.UnlockCreateur(id, k.acces, k.gestion, k.preuve); err != nil {
			t.Fatal(i, err)
		}
		if _, err := readSegment(s, id, 0, ouvertureCreateur); err != nil {
			t.Fatal("lecture", i, ":", err)
		}
	}
	var err error
	for i := 0; i < 10 && err == nil; i++ {
		if _, err = s.UnlockCreateur(id, k.acces, k.gestion, k.preuve); err != nil {
			t.Fatal(err)
		}
		_, err = readSegment(s, id, 0, ouvertureCreateur)
	}
	if !errors.Is(err, ErrBudget) {
		t.Fatal("lecture du créateur sans borne :", err)
	}
}
