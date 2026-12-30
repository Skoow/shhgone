package api

import (
	"fmt"
	"testing"

	"github.com/skoow/shhdrop/server/internal/limits"
)

// Sans proxy de confiance devant lui, le serveur ne lit ni X-Forwarded-For ni X-Shh-Client-IP
// envoyés par le client : les changer à chaque requête ne donne pas de nouvelles limites, et rien
// n'est compté aux adresses forgées.
func TestAuditAdresseForgee(t *testing.T) {
	e := newEnv(t, false, nil)
	const remote = "198.51.100.72:4444"
	faux := func(i int) map[string]string {
		return map[string]string{"X-Forwarded-For": fmt.Sprintf("203.0.113.%d", i%250), "X-Shh-Client-IP": fmt.Sprintf("192.0.2.%d", i%250)}
	}
	for i := range limits.RequestsPer48Min {
		expect(t, e.do(req{method: "GET", path: "/api/nope", remote: remote, hdr: faux(i)}), 404, notFound)
	}
	expect(t, e.do(req{method: "GET", path: "/api/nope", remote: remote, hdr: faux(251)}), 429, "")
	for _, a := range []string{"203.0.113.10:1", "192.0.2.10:1"} {
		expect(t, e.do(req{method: "GET", path: "/api/nope", remote: a}), 404, notFound)
	}
}
