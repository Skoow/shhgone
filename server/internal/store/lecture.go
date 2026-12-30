package store

import (
	"database/sql"
	"runtime"
	"sync"
)

// Lecture : lectures d'une base sur leurs propres connexions, qui ne peuvent pas écrire. En WAL, elles voient
// tout ce qui est validé et n'attendent ni l'écriture en cours ni le disque. Pour des requêtes au texte fixe :
// chacune est préparée une fois par connexion et gardée.
type Lecture struct {
	db    *sql.DB
	mu    sync.RWMutex
	prets map[string]*sql.Stmt
}

// NewLecture : lectures de la base db (Ouvrir) ; à fermer avant elle.
func NewLecture(db *sql.DB) (*Lecture, error) {
	var chemin string
	if err := db.QueryRow(`SELECT file FROM pragma_database_list WHERE name='main'`).Scan(&chemin); err != nil {
		return nil, err
	}
	r, err := sql.Open("sqlite", "file:"+chemin+"?"+Pragmas+"&_pragma=query_only(ON)")
	if err != nil {
		return nil, err
	}
	n := max(2, runtime.GOMAXPROCS(0))
	r.SetMaxOpenConns(n)
	r.SetMaxIdleConns(n)
	return &Lecture{db: r, prets: map[string]*sql.Stmt{}}, nil
}

func (l *Lecture) Close() error { return l.db.Close() }

func (l *Lecture) pret(q string) (*sql.Stmt, error) {
	l.mu.RLock()
	s := l.prets[q]
	l.mu.RUnlock()
	if s != nil {
		return s, nil
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	if s := l.prets[q]; s != nil {
		return s, nil
	}
	s, err := l.db.Prepare(q)
	if err == nil {
		l.prets[q] = s
	}
	return s, err
}

func (l *Lecture) QueryRow(q string, args ...any) *sql.Row {
	s, err := l.pret(q)
	if err != nil {
		return l.db.QueryRow(q, args...) // rend la même erreur
	}
	return s.QueryRow(args...)
}

func (l *Lecture) Query(q string, args ...any) (*sql.Rows, error) {
	s, err := l.pret(q)
	if err != nil {
		return nil, err
	}
	return s.Query(args...)
}
