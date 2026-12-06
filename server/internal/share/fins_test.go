package share

import (
	"bytes"
	"fmt"
	"testing"
	"time"
)

// Causes de fin (décisions du propriétaire du 6 décembre 2026, campagne d'essais, n° 22 et
// réponses finales, n° 3) : pour chacune des quatre causes, le serveur ne garde que l'empreinte
// de V_gestion, le code de la cause et l'instant de fin, l'échéance prévue du partage à la
// seconde (plus le minuit UTC qui suivait) ; la cause reste lisible par le lien de gestion
// jusqu'à cette seconde exclue, n'est plus rendue dès cette seconde même avant le balayage, et
// le balayage suivant (Sweep → PurgerFins, toutes les 60 s en service) efface la ligne.
func TestFinsGardeesJusquALEcheancePuisEffacees(t *testing.T) {
	for _, tc := range []struct {
		nom   string
		cause int
		kill  func(t *testing.T, s *Service, k keys, id string)
	}{
		{"mots de passe faux", FinEssais, func(t *testing.T, s *Service, k keys, id string) {
			for i := 0; i < maxAttempts; i++ {
				s.UnlockGrantDe(id, k.acces, rnd(32), "", fmt.Sprintf("c%d", i/EssaisParConnexion))
			}
		}},
		{"destinataire", FinDestinataire, func(t *testing.T, s *Service, k keys, id string) {
			o, err := s.UnlockGrant(id, k.acces, k.preuve, "")
			if err != nil {
				t.Fatal(err)
			}
			if err := s.DestroyWithProof(k.acces, k.preuve, o.Grant); err != nil {
				t.Fatal(err)
			}
		}},
		{"signalement", FinSignalement, func(t *testing.T, s *Service, k keys, id string) {
			o, err := s.UnlockGrant(id, k.acces, k.preuve, "")
			if err != nil {
				t.Fatal(err)
			}
			if gone, _, err := s.ReportCat(k.acces, k.preuve, o.Grant, "a", true); err != nil || !gone {
				t.Fatal(gone, err)
			}
		}},
		{"expéditeur", FinExpediteur, func(t *testing.T, s *Service, k keys, _ string) {
			if err := s.DestroyManaged(k.gestion); err != nil {
				t.Fatal(err)
			}
		}},
	} {
		t.Run(tc.nom, func(t *testing.T) {
			s, c := newSvc(t)
			k := newKeys()
			id := ready(t, s, k, 1, 24, 1)
			var exp int64
			var manageV []byte
			if err := s.DB.QueryRow(`SELECT expires_at, manage_v FROM shares WHERE id=?`, id).Scan(&exp, &manageV); err != nil {
				t.Fatal(err)
			}
			tc.kill(t, s, k, id)
			gone(t, s, id)
			if got := s.CauseFin(k.gestion); got != tc.cause {
				t.Fatal("cause :", got)
			}

			// Rien d'autre que l'empreinte, la cause et l'instant de fin.
			var cols []string
			rows, err := s.DB.Query(`SELECT name FROM pragma_table_info('fins_partages') ORDER BY cid`)
			if err != nil {
				t.Fatal(err)
			}
			for rows.Next() {
				var n string
				rows.Scan(&n)
				cols = append(cols, n)
			}
			rows.Close()
			if fmt.Sprint(cols) != "[empreinte cause fin]" {
				t.Fatal("colonnes :", cols)
			}
			var emp []byte
			var cause int
			var fin int64
			if err := s.DB.QueryRow(`SELECT empreinte, cause, fin FROM fins_partages`).Scan(&emp, &cause, &fin); err != nil {
				t.Fatal(err)
			}
			if !bytes.Equal(emp, EmpreinteFin(manageV)) || bytes.Equal(emp, manageV) || cause != tc.cause {
				t.Fatal("ligne gardée :", cause)
			}
			if fin != exp {
				t.Fatal("instant de fin :", fin, "attendu l'échéance du partage", exp)
			}

			// Une seconde avant l'échéance : encore lisible et gardée.
			c.mu.Lock()
			c.t = time.Unix(fin-1, 0).UTC()
			c.mu.Unlock()
			if _, err := s.Sweep(); err != nil {
				t.Fatal(err)
			}
			if s.CauseFin(k.gestion) != tc.cause {
				t.Fatal("cause effacée avant l'échéance")
			}
			// À l'échéance même : plus lisible avant tout balayage, puis le balayage efface la ligne.
			c.mu.Lock()
			c.t = time.Unix(fin, 0).UTC()
			c.mu.Unlock()
			if s.CauseFin(k.gestion) != 0 {
				t.Fatal("cause encore lisible après l'échéance")
			}
			if _, err := s.Sweep(); err != nil {
				t.Fatal(err)
			}
			var n int
			if err := s.DB.QueryRow(`SELECT count(*) FROM fins_partages`).Scan(&n); err != nil || n != 0 {
				t.Fatal("ligne non effacée :", n, err)
			}
		})
	}
}
