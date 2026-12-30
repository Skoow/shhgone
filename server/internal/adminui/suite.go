package adminui

import (
	"encoding/json"
	"hash/maphash"
	"io"
	"net/http"
	"reflect"
	"strconv"
)

// La page relit l'état 100 ms après chaque réponse : elle renvoie dans le corps l'empreinte de ce
// qu'elle a (suite) et ne reçoit que les parties changées, {} si rien n'a bougé. Rien n'est gardé ici par
// lecteur ; la graine est tirée au démarrage : après un redémarrage, tout est renvoyé.

const tailleEmpreinte = 13 // uint64 en base 36

var graine = maphash.MakeSeed()

// repondreSuite : les champs de v (structure aux noms JSON simples) absents de la suite reçue, et la nouvelle.
func repondreSuite(w http.ResponseWriter, r *http.Request, v any) {
	s := reflect.ValueOf(v)
	vu := make([]byte, s.NumField()*tailleEmpreinte+1)
	n, _ := io.ReadFull(r.Body, vu)
	connue := n == len(vu)-1
	var suite []byte
	change := map[string]any{}
	for i := range s.NumField() {
		b, err := json.Marshal(s.Field(i).Interface())
		if err != nil {
			write(w, http.StatusInternalServerError, []byte(`{"error":"internal"}`))
			return
		}
		e := strconv.FormatUint(maphash.Bytes(graine, b), 36)
		for len(e) < tailleEmpreinte {
			e = "0" + e
		}
		if !connue || string(vu[i*tailleEmpreinte:(i+1)*tailleEmpreinte]) != e {
			change[s.Type().Field(i).Tag.Get("json")] = json.RawMessage(b)
		}
		suite = append(suite, e...)
	}
	if len(change) != 0 {
		change["suite"] = string(suite)
	}
	writeJSON(w, change)
}
