package api

import (
	"crypto/sha256"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
)

// lente : la réponse à r, dont le corps ne finit d'arriver qu'après pendant.
func (e envCompte) lente(r req, pendant func()) int {
	pr, pw := io.Pipe()
	hr := httptest.NewRequest(r.method, r.path, pr)
	hr.ContentLength, hr.RemoteAddr = int64(len(r.body)), "203.0.113.7:4444"
	hr.Header.Set("Content-Type", "application/json")
	for k, v := range r.hdr {
		hr.Header.Set(k, v)
	}
	w, fin := httptest.NewRecorder(), make(chan struct{})
	go func() { e.h.ServeHTTP(w, hr); pr.Close(); close(fin) }()
	pw.Write(r.body[:1]) // rendu quand la route lit le corps : session déjà vérifiée
	pendant()
	pw.Write(r.body[1:])
	pw.Close()
	<-fin
	return w.Code
}

// Une requête dont le corps traîne ne survit pas à la fermeture de sa session : ni le compte ni
// l'annuaire ne changent.
func TestSessionFermeePendantLeCorps(t *testing.T) {
	e, _ := newEnvAnnuaire(t)
	entree, _ := corpsEntree("lea", "trouvable")
	in := e.inscrire(t, remoteA, "lea")
	jeton, _ := enc.DecodeString(in.session)
	tv := sha256.Sum256(jeton)
	for _, c := range []struct {
		methode, route string
		corps          any
	}{
		{"PUT", "/api/directory/entry", entree},
		{"POST", "/api/directory/keypackages", map[string]any{"kps": []string{enc.EncodeToString(rnd(300))}, "dernier_recours": 0}},
		{"POST", "/api/directory/tokens", map[string]any{"recherche": []string{enc.EncodeToString(rnd(259))}}},
		{"POST", "/api/directory/passes", map[string]any{"periode": 0, "requetes": []string{}}},
		{"POST", "/api/directory/space", map[string]any{"jour": "2026-11-04", "requetes": []string{}}},
		{"POST", "/api/account/recovery/renew", map[string]any{"v_r": enc.EncodeToString(rnd(32)), "env_r": enc.EncodeToString(rnd(60))}},
		{"POST", "/api/account/username", map[string]any{"p_canon": "zoe", "pseudo": "zoe"}},
		{"PUT", "/api/account/vault/profile", map[string]any{"if_gen": 1, "blob": coffreB64("SHH-ACCT1", 2)}},
		{"POST", "/api/account/passkeys/rename", map[string]any{"cred_id": enc.EncodeToString(rnd(16)), "etiquette": enc.EncodeToString(rnd(64))}},
		{"POST", "/api/account/passkeys/remove", map[string]any{"cred_id": enc.EncodeToString(rnd(16))}},
		{"POST", "/api/account/passkeys/envelope", map[string]any{"env": enc.EncodeToString(rnd(60))}},
		{"POST", "/api/account/phone/code", map[string]any{}},
		{"POST", "/api/account/phone/close", map[string]any{"passkey": false}},
		{"POST", "/api/account/site/close", map[string]any{}},
		{"POST", "/api/account/delete", map[string]any{}},
	} {
		code := e.lente(req{method: c.methode, path: c.route, hdr: map[string]string{"X-Shh-Session": in.session}, body: mustJSON(c.corps)}, func() {
			if _, err := e.cdb.Exec(`UPDATE sessions SET t_v=zeroblob(32)`); err != nil {
				t.Fatal(err)
			}
		})
		if code != http.StatusUnauthorized {
			t.Errorf("%s : session fermée pendant le corps, réponse %d", c.route, code)
		}
		if _, err := e.cdb.Exec(`UPDATE sessions SET t_v=?`, tv[:]); err != nil {
			t.Fatal(err)
		}
	}
}
