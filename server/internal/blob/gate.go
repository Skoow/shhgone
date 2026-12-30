package blob

import "io"

// Gate borne les appels système de fichiers simultanés : une lecture ou une écriture de
// fichier en Go bloque un fil du système pendant l'appel, et le noyau compte chaque fil dans
// pids_limit. Sous un disque lent, des centaines de transferts créaient autant de fils,
// jusqu'à l'arrêt net du processus (« failed to create new OS thread »). Au-delà de la
// borne, les appels attendent leur tour (goroutines, pas de fils).
// Toujours pris en dernier, après les verrous du Store, et rendu sans rien prendre d'autre :
// aucune attente croisée possible. Un Gate nil ne borne rien.
//
// Règle pour tout appelant hors de ce paquet : ne jamais attendre une place en tenant un
// verrou qu'un entretien ou une lecture d'état prend aussi : une borne saturée par un disque lent
// figerait tout ce qui attend ce verrou.
type Gate struct{ c chan struct{} }

// NewGate : n appels au plus à la fois (n > 0).
func NewGate(n int) *Gate {
	if n <= 0 {
		panic("blob : Gate ≤ 0")
	}
	return &Gate{c: make(chan struct{}, n)}
}

// Do exécute f sous la borne, pour un appelant hors du paquet (dates du dossier de données).
// Un Gate nil ne borne rien.
func (g *Gate) Do(f func() error) error { return g.do(f) }

// do exécute f sous la borne.
func (g *Gate) do(f func() error) error {
	if g == nil {
		return f()
	}
	g.c <- struct{}{}
	defer func() { <-g.c }()
	return f()
}

// InUse : appels disque en cours sous la borne, à l'instant (tableau de bord d'administration) ;
// 0 pour un Gate nil. Un agrégat, sans rien d'autre.
func (g *Gate) InUse() int64 {
	if g == nil {
		return 0
	}
	return int64(len(g.c))
}

// Cap : borne du Gate (appels disque simultanés au plus) ; 0 pour un Gate nil.
func (g *Gate) Cap() int {
	if g == nil {
		return 0
	}
	return cap(g.c)
}

// gatedReaderAt : lectures de r sous la borne.
type gatedReaderAt struct {
	r io.ReaderAt
	g *Gate
}

func (r gatedReaderAt) ReadAt(p []byte, off int64) (n int, err error) {
	r.g.do(func() error { n, err = r.r.ReadAt(p, off); return nil })
	return n, err
}
