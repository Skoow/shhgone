package api

import (
	"errors"
	"io"
	"net/http"
	"sync"
)

// Outils des segments envoyés et servis (messagerie, partages, salons) ; débit minimal et places : api.go.

// checkToken : jeton Bearer du type attendu ; rend l'id interne qu'il désigne (signé par le
// serveur : aucun id dans le chemin, spec §32) et le n° d'ouverture.
func (s *server) checkToken(r *http.Request, kind byte) (string, int, error) {
	tok, err := bearer(r)
	if err != nil {
		return "", 0, err
	}
	return s.sig.Subject(tok, kind)
}

// refuseUnread : 404 uniforme sans lire le corps, connexion fermée ensuite (net/http lirait
// sinon jusqu'à 256 Kio du corps restant pour réutiliser la connexion).
func refuseUnread(w http.ResponseWriter) {
	w.Header().Set("Connection", "close")
	writeErr(w, http.StatusNotFound, "not_found")
}

// readBody lit le corps d'un segment dans buf (maxSegmentLen octets, repris de segBufs : pas
// de tampon de 4 Mio alloué par envoi) et rend sa longueur. Longueur annoncée
// (Content-Length, déjà plafonnée par l'appelant) : un corps plus court est une erreur, et
// net/http ne livre jamais plus que l'annonce. Longueur inconnue (envoi par blocs) : borné
// par le lecteur reçu (MaxBytesReader), un octet de plus est une erreur. En cas d'erreur, la
// longueur rendue est celle des octets déjà lus.
func readBody(r io.Reader, announced int64, buf []byte) (int, error) {
	if announced >= 0 {
		return io.ReadFull(r, buf[:announced])
	}
	n, err := io.ReadFull(r, buf)
	switch {
	case errors.Is(err, io.EOF), errors.Is(err, io.ErrUnexpectedEOF):
		return n, nil
	case err != nil:
		return n, err
	}
	var one [1]byte
	if _, err := io.ReadFull(r, one[:]); !errors.Is(err, io.EOF) {
		return n, errBadRequest
	}
	return n, nil
}

// segBufs : tampons des segments reçus (un par envoi en cours, ulTotal au plus). Le contenu
// est du chiffré, écrit tel quel : un tampon repris n'a pas à être effacé ; seuls les octets
// lus pour la requête en cours sont utilisés.
var segBufs = sync.Pool{New: func() any { b := make([]byte, maxSegmentLen); return &b }}

// copyBufs : tampons de copie des segments servis (un par téléchargement en cours).
var copyBufs = sync.Pool{New: func() any { b := make([]byte, 256<<10); return &b }}
