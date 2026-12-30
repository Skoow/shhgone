package compte

import (
	"database/sql"
	"errors"
	"fmt"
	mrand "math/rand/v2"
	"strings"
	"testing"
	"time"
)

// Actions au hasard (graine fixe) sur des comptes qui se disputent six noms : inscrire, renommer, bannir, lever,
// supprimer, passe quotidienne, jours qui passent, redémarrage. Un nom n'a jamais deux porteurs, un compte vivant
// garde sa session, un compte bloqué ou effacé n'en a plus, et la base reste saine.
func TestCroisesComptesAleatoire(t *testing.T) {
	for g := uint64(1); g <= 15; g++ {
		t.Run(fmt.Sprint(g), func(t *testing.T) { comptesAleatoire(t, g) })
	}
}

func comptesAleatoire(t *testing.T, graine uint64) {
	r := mrand.New(mrand.NewPCG(graine, 11))
	b := nouveauBanc(t)
	noms := []string{"Alba", "Brune", "Cleo", "Dora", "Elsa", "Fanny"}
	type cpt struct {
		h      [16]byte
		tok    [32]byte
		nom    string
		ban    string
		banLe  int64
		efface bool
	}
	var cs []*cpt
	garde := map[string]int64{}   // nom → fin de garde
	bannis := map[string]string{} // nom banni → id
	jour := func() int64 { return b.clk.Now().Unix() / jourS * jourS }
	porteur := func(n string) bool {
		for _, c := range cs {
			if !c.efface && c.nom == n {
				return true
			}
		}
		return false
	}
	libre := func(n string) bool {
		return !porteur(n) && bannis[n] == "" && garde[n] <= jour()
	}
	choisir := func(bloque bool) *cpt {
		var l []*cpt
		for _, c := range cs {
			if !c.efface && (c.ban != "") == bloque {
				l = append(l, c)
			}
		}
		if len(l) == 0 {
			return nil
		}
		return l[r.IntN(len(l))]
	}
	for i := range 200 {
		nom := noms[r.IntN(len(noms))]
		casse := strings.ToUpper(nom)
		switch a := r.IntN(12); {
		case a < 3:
			var pris bool
			if err := b.s.tx(func(tx *sql.Tx) (err error) {
				px, _ := b.s.cles.EmpreinteExacte([]byte(casse))
				pris, err = pseudoPrisTx(tx, px, b.clk.Now())
				return err
			}); err != nil || pris == libre(nom) {
				t.Fatalf("pas %d : %s pris=%v, libre attendu %v (%v)", i, nom, pris, libre(nom), err)
			}
			if !pris {
				h, tok, _ := b.inscrire(t, nom)
				cs = append(cs, &cpt{h: h, tok: tok, nom: nom})
			}
		case a < 6:
			c := choisir(false)
			if c == nil {
				continue
			}
			err := b.s.ChangerPseudo(b.session(t, c.tok), []byte(canonServeur(casse)), []byte(casse))
			var lim ErrLimit
			switch {
			case errors.As(err, &lim):
			case err == nil:
				if c.nom != nom {
					if !libre(nom) {
						t.Fatalf("pas %d : %s donné alors qu'il est pris", i, nom)
					}
					garde[c.nom] = jour() + (PseudoGardeJours+1)*jourS
					c.nom = nom
				}
			case errors.Is(err, ErrPseudoPris):
				if libre(nom) || c.nom == nom {
					t.Fatalf("pas %d : %s refusé alors qu'il est libre", i, nom)
				}
			default:
				t.Fatal(i, err)
			}
		case a == 6:
			if c := choisir(false); c != nil {
				x, err := b.s.Bannir(c.h, 3)
				if err != nil {
					t.Fatal(i, err)
				}
				c.ban, c.banLe = x.ID, jour()
				bannis[c.nom] = c.ban
			}
		case a == 7 && len(bannis) > 0:
			for n, id := range bannis {
				if _, err := b.s.LeverBan(id); err != nil {
					t.Fatal(i, err)
				}
				delete(bannis, n)
				for _, c := range cs {
					if c.ban == id {
						c.ban = ""
						if !c.efface {
							o, err := b.connecter(c.h)
							if err != nil {
								t.Fatal(i, err)
							}
							c.tok = o.Jeton
						}
					}
				}
				break
			}
		case a == 8:
			if c := choisir(false); c != nil {
				o, err := b.connecter(c.h) // session récente
				if err != nil {
					t.Fatal(i, err)
				}
				c.tok = o.Jeton
				if err := b.s.Supprimer(b.session(t, c.tok)); err != nil {
					t.Fatal(i, err)
				}
				c.efface = true
				garde[c.nom] = jour() + (PseudoGardeJours+1)*jourS
			}
		case a < 11:
			b.clk.Add(time.Duration(1+r.IntN(200)) * time.Hour)
			if _, err := b.s.Effacer(b.clk.Now()); err != nil {
				t.Fatal(i, err)
			}
			for _, c := range cs {
				if c.ban != "" && c.banLe <= jourDebutEchu(b.clk.Now()) {
					c.efface = true
				}
				if !c.efface && c.ban == "" { // la personne revient
					o, err := b.connecter(c.h)
					if err != nil {
						t.Fatal(i, err)
					}
					c.tok = o.Jeton
				}
			}
		default:
			b.relancer(t)
		}
		vivants := 0
		for _, c := range cs {
			_, err := b.s.Session(c.tok)
			if ok := !c.efface && c.ban == ""; ok != (err == nil) {
				t.Fatalf("pas %d : %s effacé=%v ban=%q session : %v", i, c.nom, c.efface, c.ban, err)
			}
			if !c.efface {
				vivants++
			}
		}
		if n := b.nComptes(t); n != vivants {
			t.Fatalf("pas %d : %d comptes en base, %d attendus", i, n, vivants)
		}
	}
	b.clk.Add(500 * 24 * time.Hour)
	for range 2 {
		if _, err := b.s.Effacer(b.clk.Now()); err != nil {
			t.Fatal(err)
		}
		b.clk.Add(40 * 24 * time.Hour)
	}
	for _, q := range []string{"comptes", "sessions", "passkeys", "enveloppes", "appareils", "annuaire", "pseudos_liberes"} {
		var n int
		if err := b.db.QueryRow("SELECT count(*) FROM " + q).Scan(&n); err != nil || n != 0 {
			t.Errorf("%s : %d lignes à la fin (%v)", q, n, err)
		}
	}
	var ok string
	if err := b.db.QueryRow("PRAGMA integrity_check").Scan(&ok); err != nil || ok != "ok" {
		t.Error(ok, err)
	}
	if err := b.db.QueryRow("SELECT count(*) || '' FROM pragma_foreign_key_check").Scan(&ok); err != nil || ok != "0" {
		t.Error("liens orphelins :", ok, err)
	}
}

// Connexion dont la transaction échoue après la fermeture en base des sessions d'avant : rien n'a changé, la
// session d'avant doit rester telle qu'elle était (récente, liée à son dernier usage).
func TestCroisesConnexionRateeGardeActivite(t *testing.T) {
	b := nouveauBanc(t)
	b.clk.Add(3 * time.Hour) // démarrage il y a plus de 2 h
	h, tok, _ := b.inscrire(t, "lea")
	b.session(t, tok)
	rate := errors.New("écriture ratée")
	if err := b.s.tx(func(tx *sql.Tx) error {
		if _, err := b.s.creerSessionTx(tx, h, optionsTest, b.clk.Now()); err != nil {
			return err
		}
		return rate
	}); err != rate {
		t.Fatal(err)
	}
	if _, err := b.s.Session(tok); err != nil {
		t.Errorf("session active fermée par une connexion ratée : %v", err)
	}
}

// Le sien dans une autre casse ne compte pas parmi les changements de l'année : permis même après le dernier.
func TestCroisesCasseApresLimite(t *testing.T) {
	b := nouveauBanc(t)
	_, tok, _ := b.inscrire(t, "lea")
	for i := range PseudoChangementsAn {
		if err := b.s.ChangerPseudo(b.session(t, tok), []byte(lettres(i)), []byte(lettres(i))); err != nil {
			t.Fatal(err)
		}
	}
	nom := lettres(PseudoChangementsAn - 1)
	if err := b.s.ChangerPseudo(b.session(t, tok), []byte(nom), []byte(strings.ToUpper(nom))); err != nil {
		t.Fatal("autre casse :", err)
	}
	var lim ErrLimit
	if err := b.s.ChangerPseudo(b.session(t, tok), []byte("autre"), []byte("autre")); !errors.As(err, &lim) {
		t.Fatal("autre nom :", err)
	}
}
