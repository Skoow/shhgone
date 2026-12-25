package api

import (
	"net/http"
	"time"
)

// security.txt (RFC 9116 ; spécification §« Pages ») : où signaler une faille. Servi seulement
// avec l'origine publique (Canonical) ; Expires à 180 jours de la date du jour, pour qu'il ne
// périme jamais tant que le site tourne. Contact : l'adresse unique des pages de contact.
// Policy : la page Contact, partie « Signaler une faille ».
const contactSecurite = "mailto:contact@shhgone.com"

func routeSecurityTxt(root *http.ServeMux, origin string) {
	if origin == "" {
		return
	}
	tete := "Contact: " + contactSecurite + "\nPolicy: " + origin + "/contact\nPreferred-Languages: fr, en\nCanonical: " + origin + "/.well-known/security.txt\nExpires: "
	root.HandleFunc("GET /.well-known/security.txt", func(w http.ResponseWriter, _ *http.Request) {
		jour := time.Now().UTC().Truncate(24 * time.Hour)
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		w.Write([]byte(tete + jour.AddDate(0, 0, 180).Format(time.RFC3339) + "\n"))
	})
}
