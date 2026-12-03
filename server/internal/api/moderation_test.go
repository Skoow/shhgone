package api

import (
	"encoding/json"
	"testing"
)

// moderated : réponse d'un lien détruit par l'administration (D42-77), de la même longueur
// que notFound (un observateur du trafic chiffré ne les distingue pas à la taille).
const moderated = `{"error":"moderated"}`

func TestModereMemeLongueurQueNotFound(t *testing.T) {
	if len(moderated) != len(notFound) {
		t.Fatal(len(moderated), len(notFound))
	}
}

// Partage détruit par l'administration (tableau de bord) : meta et unlock rendent 404
// moderated pour CE lien ; un lien inconnu, un partage supprimé par son expéditeur et un
// partage vivant gardent leurs réponses (aucun oracle). La réponse ne dit rien d'autre.
func TestModerationPartageHTTP(t *testing.T) {
	e := newEnv(t, false, nil)
	k, vivant, supprime := newKeys(), newKeys(), newKeys()
	const bucket = 80
	e.upload(t, e.create(t, "", k, bucket, 2), bucket)
	e.upload(t, e.create(t, "", vivant, bucket, 2), bucket)
	e.upload(t, e.create(t, "", supprime, bucket, 2), bucket)
	if err := e.svc.ModererAdmin(k.acces); err != nil {
		t.Fatal(err)
	}
	expect(t, e.do(req{method: "GET", path: "/api/shares/meta", hdr: access(k)}), 404, moderated)
	unlock := func(k keys) req {
		return req{method: "POST", path: "/api/shares/unlock", hdr: access(k), body: mustJSON(map[string]string{"proof": enc.EncodeToString(k.preuve)})}
	}
	expect(t, e.do(unlock(k)), 404, moderated)
	// Supprimé par l'expéditeur : réponse ordinaire.
	expect(t, e.do(req{method: "POST", path: "/api/manage/destroy", hdr: manage(supprime)}), 204, "")
	expect(t, e.do(req{method: "GET", path: "/api/shares/meta", hdr: access(supprime)}), 404, notFound)
	// Lien inconnu : réponse ordinaire ; partage vivant : 200.
	expect(t, e.do(req{method: "GET", path: "/api/shares/meta", hdr: access(newKeys())}), 404, notFound)
	expect(t, e.do(unlock(newKeys())), 404, notFound)
	expect(t, e.do(req{method: "GET", path: "/api/shares/meta", hdr: access(vivant)}), 200, "")
}

// Salon détruit par l'administration : meta et join rendent 404 moderated pour CE lien ;
// salon détruit par son créateur, lien inconnu : not_found ; autre salon : intact.
func TestModerationSalonHTTP(t *testing.T) {
	e, m := salonEnv(t)
	k, createur, autre := newKeys(), newKeys(), newKeys()
	salonExclusion(t, e, k, 4, 1)
	salonExclusion(t, e, createur, 4, 0)
	salonExclusion(t, e, autre, 4, 0)
	if complet, err := m.DetruireAdmin(k.acces); err != nil || !complet {
		t.Fatal(complet, err)
	}
	expect(t, e.do(req{method: "GET", path: "/api/rooms/meta", hdr: acces(k)}), 404, moderated)
	expect(t, e.rejoindre(k, false), 404, moderated)
	expect(t, e.rejoindre(k, true), 404, moderated)
	expect(t, e.do(req{method: "POST", path: "/api/rooms/destroy", hdr: manage(createur), body: []byte(`{}`)}), 200, `{}`)
	expect(t, e.do(req{method: "GET", path: "/api/rooms/meta", hdr: acces(createur)}), 404, notFound)
	expect(t, e.rejoindre(createur, false), 404, notFound)
	expect(t, e.do(req{method: "GET", path: "/api/rooms/meta", hdr: acces(newKeys())}), 404, notFound)
	expect(t, e.rejoindre(newKeys(), false), 404, notFound)
	w := e.do(req{method: "GET", path: "/api/rooms/meta", hdr: acces(autre)})
	expect(t, w, 200, "")
	var r map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &r); err != nil || r["expires_in_s"] == nil {
		t.Fatal(w.Body.String())
	}
}
