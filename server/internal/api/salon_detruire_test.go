package api

import (
	"testing"

	"github.com/skoow/shhdrop/server/internal/share"
)

// ---- Destruction du salon (spec §39.3.9) ----

func (e *env) detruireSalon(hdr map[string]string, body string) int {
	return e.do(req{method: "POST", path: "/api/rooms/destroy", hdr: hdr, body: []byte(body)}).Code
}

// creerSalonAncienneOption : comme creerSalon, avec members_can_destroy = true (ancien
// réglage, accepté et ignoré depuis D42-62), puis la ligne remise à 1 en base comme un salon
// créé avant D42-62.
func (e *env) creerSalonAncienneOption(t *testing.T, k keys, maxMembers int) {
	t.Helper()
	alt, shown := e.captchaFor(t, "")
	b := k.salonBody(maxMembers, alt, shown)
	b["members_can_destroy"] = true
	expect(t, e.do(req{method: "POST", path: "/api/rooms", hdr: k.createHdr(), body: mustJSON(b)}), 201, "")
	var mcd int
	if err := e.db.QueryRow(`SELECT members_can_destroy FROM salons WHERE manage_v=?`, share.Verifier(k.gestion)).Scan(&mcd); err != nil || mcd != 0 {
		t.Fatal("members_can_destroy reçu à vrai, rangé :", mcd, err)
	}
	if _, err := e.db.Exec(`UPDATE salons SET members_can_destroy=1 WHERE manage_v=?`, share.Verifier(k.gestion)); err != nil {
		t.Fatal(err)
	}
}

// Créateur (X-Shh-Manage) : {} ; ensuite 404 not_found (salon détruit), meta aussi.
func TestDetruireCreateurHTTP(t *testing.T) {
	e, _ := salonEnv(t)
	k := newKeys()
	salonExclusion(t, e, k, 4, 1)
	expect(t, e.do(req{method: "POST", path: "/api/rooms/destroy", hdr: manage(k), body: []byte(`{}`)}), 200, `{}`)
	expect(t, e.do(req{method: "POST", path: "/api/rooms/destroy", hdr: manage(k), body: []byte(`{}`)}), 404, notFound)
	expect(t, e.do(req{method: "GET", path: "/api/rooms/meta", hdr: acces(k)}), 404, notFound)
}

// Membre (X-Shh-Membre) : toujours 403 forbidden (D42-62), même pour un salon créé avec
// l'ancien réglage members_can_destroy, dont seul le créateur vient à bout ; ni l'un ni l'autre :
// 403 ; les deux à la fois, corps ou raison invalides : 400 ; jeton inconnu : 404.
func TestDetruireMembreHTTP(t *testing.T) {
	e, _ := salonEnv(t)
	k := newKeys()
	ms := salonExclusion(t, e, k, 4, 1)
	membre := map[string]string{"X-Shh-Membre": ms[1].jeton}
	expect(t, e.do(req{method: "POST", path: "/api/rooms/destroy", hdr: membre, body: []byte(`{}`)}), 403,
		`{"error":"forbidden"}`)
	if c := e.detruireSalon(nil, `{}`); c != 403 {
		t.Fatal("sans authentification :", c)
	}
	deux := map[string]string{"X-Shh-Membre": ms[1].jeton, "X-Shh-Manage": manage(k)["X-Shh-Manage"]}
	for nom, c := range map[string]int{
		"deux en-têtes":   e.detruireSalon(deux, `{}`),
		"raison fausse":   e.detruireSalon(manage(k), `{"reason":"REPORT"}`),
		"raison nulle":    e.detruireSalon(manage(k), `{"reason":null}`),
		"clé inconnue":    e.detruireSalon(manage(k), `{"x":1}`),
		"jeton mal formé": e.detruireSalon(map[string]string{"X-Shh-Membre": "court"}, `{}`),
	} {
		if c != 400 {
			t.Errorf("%s : %d, attendu 400", nom, c)
		}
	}
	if c := e.detruireSalon(map[string]string{"X-Shh-Membre": enc.EncodeToString(rnd(32))}, `{}`); c != 404 {
		t.Fatal("jeton inconnu :", c)
	}
	expect(t, e.do(req{method: "GET", path: "/api/rooms/meta", hdr: acces(k)}), 200, "")

	kp := newKeys()
	e.creerSalonAncienneOption(t, kp, 4)
	var jetons []string
	for i := range 2 {
		w := e.rejoindre(kp, i == 0)
		expect(t, w, 200, "")
		r := jsonOf(t, w)
		if r["members_can_destroy"] != false {
			t.Fatal("members_can_destroy rendu :", r["members_can_destroy"])
		}
		jetons = append(jetons, r["member_token"].(string))
	}
	for _, j := range jetons {
		for _, corps := range []string{`{}`, `{"reason":"report"}`} {
			expect(t, e.do(req{method: "POST", path: "/api/rooms/destroy", hdr: map[string]string{"X-Shh-Membre": j},
				body: []byte(corps)}), 403, `{"error":"forbidden"}`)
		}
	}
	expect(t, e.do(req{method: "GET", path: "/api/rooms/meta", hdr: acces(kp)}), 200, "")
	expect(t, e.do(req{method: "POST", path: "/api/rooms/destroy", hdr: manage(kp), body: []byte(`{}`)}), 200, `{}`)
	expect(t, e.do(req{method: "GET", path: "/api/rooms/meta", hdr: acces(kp)}), 404, notFound)
}

// Signalement : le compteur horaire (entier sans identifiant, §9.5) prend +1 après une
// destruction réussie ; rien pour un refus.
func TestDetruireSignalement(t *testing.T) {
	e, _ := salonEnv(t)
	k := newKeys()
	ms := salonExclusion(t, e, k, 4, 1)
	n := func() int {
		e.srv.reports.mu.Lock()
		defer e.srv.reports.mu.Unlock()
		return e.srv.reports.n
	}
	if c := e.detruireSalon(map[string]string{"X-Shh-Membre": ms[1].jeton}, `{"reason":"report"}`); c != 403 || n() != 0 {
		t.Fatal("refus compté :", c, n())
	}
	if c := e.detruireSalon(manage(k), `{"reason":"report"}`); c != 200 || n() != 1 {
		t.Fatal("signalement :", c, n())
	}
}

// Un seul signalement par salon, « Quitter et signaler » et
// « Détruire et signaler » confondus (même booléen signale) : le membre signale (+1), puis le
// créateur détruit en signalant : 200, toujours 1.
func TestDetruireSignalementUneFoisParSalon(t *testing.T) {
	e, _ := salonEnv(t)
	k := newKeys()
	ms := salonExclusion(t, e, k, 4, 1)
	if r := e.signaler(map[string]string{"X-Shh-Membre": ms[1].jeton}, `{}`); r.code != 200 || e.signalements() != 1 {
		t.Fatal("quitter et signaler :", r.code, e.signalements())
	}
	if c := e.detruireSalon(manage(k), `{"reason":"report"}`); c != 200 || e.signalements() != 1 {
		t.Fatal("second signalement du même salon compté :", c, e.signalements())
	}
}

// members_can_destroy (D42-62) : absent ou null, accepté (clients à venir) ; jamais rangé à 1.
func TestCreerSansMembersCanDestroy(t *testing.T) {
	e, _ := salonEnv(t)
	for _, retirer := range []func(map[string]any){
		func(b map[string]any) { delete(b, "members_can_destroy") },
		func(b map[string]any) { b["members_can_destroy"] = nil },
	} {
		k := newKeys()
		alt, shown := e.captchaFor(t, "")
		b := k.salonBody(2, alt, shown)
		retirer(b)
		expect(t, e.do(req{method: "POST", path: "/api/rooms", hdr: k.createHdr(), body: mustJSON(b)}), 201, "")
		var mcd int
		if err := e.db.QueryRow(`SELECT members_can_destroy FROM salons WHERE manage_v=?`, share.Verifier(k.gestion)).Scan(&mcd); err != nil || mcd != 0 {
			t.Fatal(mcd, err)
		}
	}
}
