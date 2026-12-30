package store

import (
	"database/sql"
	"errors"
	"sync"
)

// Lots : écritures d'une base validées ensemble. Chaque validation attend le disque (synchronous(FULL)) :
// les demandes arrivées pendant l'attente passent toutes dans la transaction suivante, une seule écriture
// du disque pour toutes. Tx ne rend qu'après cette écriture, comme une transaction à soi.
type Lots struct {
	db      *sql.DB
	tour    chan struct{} // capacité 1 : une transaction à la fois
	mu      sync.Mutex
	attente []*demande
	// prets : requêtes déjà vues, préparées une fois (préparer coûte autant qu'exécuter) ; vues : celles de
	// la transaction en cours, préparées après elle (la seule connexion est prise). Sous le tour.
	prets map[string]*sql.Stmt
	vues  []string
}

// Tx : transaction d'une demande.
type Tx struct {
	*sql.Tx
	l *Lots
}

// pret : la requête q préparée ; nil : pas encore.
func (t *Tx) pret(q string) *sql.Stmt {
	if s := t.l.prets[q]; s != nil {
		return t.Stmt(s)
	}
	t.l.vues = append(t.l.vues, q)
	return nil
}

func (t *Tx) Exec(q string, args ...any) (sql.Result, error) {
	if s := t.pret(q); s != nil {
		return s.Exec(args...)
	}
	return t.Tx.Exec(q, args...)
}

func (t *Tx) Query(q string, args ...any) (*sql.Rows, error) {
	if s := t.pret(q); s != nil {
		return s.Query(args...)
	}
	return t.Tx.Query(q, args...)
}

func (t *Tx) QueryRow(q string, args ...any) *sql.Row {
	if s := t.pret(q); s != nil {
		return s.QueryRow(args...)
	}
	return t.Tx.QueryRow(q, args...)
}

type demande struct {
	f    func(*Tx) error
	err  error
	fini chan struct{}
}

// lotMax : demandes d'une transaction au plus ; pretsMax : requêtes gardées préparées au plus.
const lotMax, pretsMax = 256, 64

// ErrPanique : panique récupérée dans une demande, dont rien n'est gardé.
var ErrPanique = errors.New("panique récupérée dans une transaction")

func NewLots(db *sql.DB) *Lots {
	return &Lots{db: db, tour: make(chan struct{}, 1), prets: map[string]*sql.Stmt{}}
}

// Tx : f dans une transaction, qu'elle peut partager avec d'autres demandes, l'une après l'autre ; son
// erreur ne défait que ses propres écritures. Transaction perdue (disque plein, par exemple) : toutes reçoivent son erreur.
func (l *Lots) Tx(f func(*Tx) error) error {
	d := &demande{f: f, fini: make(chan struct{})}
	l.mu.Lock()
	l.attente = append(l.attente, d)
	l.mu.Unlock()
	for {
		select {
		case <-d.fini:
			return d.err
		case l.tour <- struct{}{}:
			l.valider()
			<-l.tour
		}
	}
}

// valider : les premières demandes en attente, dans une transaction. Sous le tour.
func (l *Lots) valider() {
	l.mu.Lock()
	n := min(len(l.attente), lotMax)
	lot := l.attente[:n:n]
	l.attente = l.attente[n:]
	l.mu.Unlock()
	if n == 0 {
		return
	}
	if err := l.executer(lot); err != nil {
		for _, d := range lot {
			d.err = err // même un refus : il a pu être décidé sur une écriture du lot, perdue
		}
	}
	for _, d := range lot {
		close(d.fini)
	}
	l.preparer()
}

// preparer : les requêtes vues. Celles au texte variable passent par Tx.Tx, pour ne pas prendre les places.
func (l *Lots) preparer() {
	for _, q := range l.vues {
		if l.prets[q] != nil || len(l.prets) == pretsMax {
			continue
		}
		if s, err := l.db.Prepare(q); err == nil {
			l.prets[q] = s
		}
	}
	l.vues = l.vues[:0]
}

func (l *Lots) executer(lot []*demande) error {
	t, err := l.db.Begin()
	if err != nil {
		return err
	}
	tx := &Tx{Tx: t, l: l}
	defer tx.Rollback()
	if len(lot) == 1 {
		if lot[0].executer(tx); lot[0].err != nil {
			return lot[0].err
		}
		return tx.Commit()
	}
	for _, d := range lot {
		if _, err := tx.Exec(`SAVEPOINT demande`); err != nil {
			return err
		}
		if d.executer(tx); d.err != nil {
			if _, err := tx.Exec(`ROLLBACK TO demande`); err != nil {
				return err
			}
		}
		if _, err := tx.Exec(`RELEASE demande`); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (d *demande) executer(tx *Tx) {
	defer func() {
		if recover() != nil {
			d.err = ErrPanique
		}
	}()
	d.err = d.f(tx)
}
