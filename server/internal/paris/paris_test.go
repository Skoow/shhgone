package paris

import (
	"testing"
	"time"
)

func utc(s string) time.Time {
	t, err := time.Parse(time.RFC3339, s)
	if err != nil {
		panic(err)
	}
	return t
}

// Minuit à Paris : 23 h UTC en hiver, 22 h UTC en été ; le jour change là, pas à minuit UTC.
func TestJourDeParis(t *testing.T) {
	for _, c := range []struct {
		instant, date string
	}{
		{"2026-12-05T22:59:59Z", "2026-12-05"}, // 23 h 59 à Paris (hiver)
		{"2026-12-05T23:00:00Z", "2026-12-06"}, // minuit à Paris
		{"2026-12-06T00:30:00Z", "2026-12-06"},
		{"2026-07-14T21:59:59Z", "2026-07-14"}, // 23 h 59 à Paris (été)
		{"2026-07-14T22:00:00Z", "2026-07-15"},
		{"2026-12-31T23:00:00Z", "2027-01-01"}, // changement d'année
		{"2028-02-28T23:00:00Z", "2028-02-29"}, // année bissextile
	} {
		e := Etiquette(utc(c.instant))
		if got := time.Unix(e, 0).UTC().Format("2006-01-02"); got != c.date {
			t.Errorf("%s : jour %s, attendu %s", c.instant, got, c.date)
		}
		if e%jourS != 0 || Jour(utc(c.instant)) != e/jourS {
			t.Errorf("%s : étiquette %d pas un multiple de 86 400", c.instant, e)
		}
		if !Minuit(e).After(utc(c.instant).Add(-25*time.Hour)) || Minuit(e).After(utc(c.instant)) {
			t.Errorf("%s : minuit %v hors du jour", c.instant, Minuit(e))
		}
	}
}

// Dernier dimanche de mars (29 mars 2026) : le jour dure 23 h ; dernier dimanche d'octobre
// (25 octobre 2026) : 25 h. Minuit reste minuit, avant et après le changement d'heure.
func TestChangementsDHeure(t *testing.T) {
	for _, c := range []struct {
		nom, avant, minuit string
		duree              time.Duration
	}{
		{"mars, veille", "2026-03-28T12:00:00Z", "2026-03-28T23:00:00Z", 0},                  // minuit du 29 en heure d'hiver
		{"mars, jour court", "2026-03-29T01:30:00Z", "2026-03-29T22:00:00Z", 23 * time.Hour}, // 3 h 30 d'été → minuit du 30 en heure d'été
		{"octobre, veille", "2026-10-24T12:00:00Z", "2026-10-24T22:00:00Z", 0},
		{"octobre, jour long", "2026-10-25T00:30:00Z", "2026-10-25T23:00:00Z", 25 * time.Hour},
		{"mars 2027", "2027-03-28T05:00:00Z", "2027-03-28T22:00:00Z", 23 * time.Hour},
		{"octobre 2027", "2027-10-31T05:00:00Z", "2027-10-31T23:00:00Z", 25 * time.Hour},
	} {
		at := utc(c.avant)
		m := ProchainMinuit(at)
		if !m.Equal(utc(c.minuit)) {
			t.Errorf("%s : prochain minuit %v, attendu %s", c.nom, m.UTC(), c.minuit)
		}
		if h, mi, s := m.In(Lieu).Clock(); h != 0 || mi != 0 || s != 0 {
			t.Errorf("%s : %v n'est pas minuit à Paris", c.nom, m.In(Lieu))
		}
		if JusquaMinuit(at) != m.Sub(at) || JusquaMinuit(at) <= 0 {
			t.Errorf("%s : délai %v", c.nom, JusquaMinuit(at))
		}
		if Jour(m)-Jour(at) != 1 || Jour(m.Add(-time.Nanosecond)) != Jour(at) {
			t.Errorf("%s : le jour ne change pas exactement à minuit", c.nom)
		}
		if c.duree != 0 {
			debut := Minuit(Etiquette(at))
			if d := m.Sub(debut); d != c.duree {
				t.Errorf("%s : jour de %v, attendu %v", c.nom, d, c.duree)
			}
		}
	}
}

// À minuit pile, le prochain minuit est celui du lendemain (strictement après).
func TestProchainMinuitStrict(t *testing.T) {
	m := utc("2026-12-05T23:00:00Z")
	if got := ProchainMinuit(m); !got.Equal(utc("2026-12-06T23:00:00Z")) {
		t.Fatalf("prochain minuit de minuit : %v", got.UTC())
	}
}
