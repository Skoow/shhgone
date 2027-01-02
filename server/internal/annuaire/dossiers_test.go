package annuaire

import (
	"bytes"
	"crypto/rand"
	"errors"
	"io"
	"path/filepath"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/blob"
	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/lecture"
)

func reponseScellee() []byte {
	o := make([]byte, compte.TailleReponse)
	rand.Read(o)
	return o
}

func (b *banc) ecrire1(t testing.TB, h [16]byte) [5]byte {
	t.Helper()
	n, _, err := b.a.EcrireDossier(b.courante(h), texteScelle(), false)
	if err != nil {
		t.Fatal(err)
	}
	return n
}

func (b *banc) dossier(t testing.TB, h [16]byte) *Dossier {
	t.Helper()
	d, err := b.a.LireDossier(b.courante(h))
	if err != nil {
		t.Fatal(err)
	}
	return d
}

// Un message par réponse, chacun son dossier, le même numéro jusqu'à la fermeture.
func TestDossierUnMessageParReponse(t *testing.T) {
	b := bancP(t)
	x, y := b.personne(t, "lea", 40).h, b.personne(t, "marc", 40).h
	if b.dossier(t, x) != nil {
		t.Fatal("dossier sans message")
	}
	texte := texteScelle()
	n, _, err := b.a.EcrireDossier(b.courante(x), texte, false)
	if err != nil {
		t.Fatal(err)
	}
	for range 3 {
		if _, _, err := b.a.EcrireDossier(b.courante(x), texteScelle(), false); !errors.Is(err, ErrAttend) {
			t.Fatal("rafale", err)
		}
	}
	if k, _, err := b.a.EcrireDossier(b.courante(x), texte, false); err != nil || k != n {
		t.Fatal("rejoué", err)
	}
	autre := b.ecrire1(t, y)
	l, total, err := b.a.Dossiers()
	if err != nil || total != 2 || len(l) != 2 || autre == n {
		t.Fatal(l, total, err)
	}
	r := reponseScellee()
	if err := b.a.RepondreDossier(n, r, reponseScellee(), false); err != nil {
		t.Fatal(err)
	}
	if err := b.a.RepondreDossier(n, r, r, false); !errors.Is(err, compte.ErrEtape) {
		t.Fatal("deux réponses", err)
	}
	if d := b.dossier(t, x); d.Etat != DossierRepondu || d.Numero != n || len(d.Reponses) != 1 || !bytes.Equal(d.Reponses[0].Scelle, r) {
		t.Fatalf("%+v", d)
	}
	if d := b.dossier(t, y); d.Etat != DossierAttend || len(d.Reponses) != 0 {
		t.Fatal("réponse chez un autre")
	}
	if k := b.ecrire1(t, x); k != n {
		t.Fatal("autre numéro")
	}
	c, err := b.a.Correspondance(n)
	if err != nil || len(c.Messages) != 3 || c.Messages[0].Nous || !c.Messages[1].Nous || bytes.Equal(c.Messages[1].Scelle, r) || !bytes.Equal(c.Messages[0].Scelle, texte) {
		t.Fatal(c, err)
	}
	if err := b.a.RepondreDossier(n, r, r, true); err != nil {
		t.Fatal(err)
	}
	if err := b.a.FermerDossier(n); !errors.Is(err, compte.ErrEtape) {
		t.Fatal("deux fermetures", err)
	}
	if d := b.dossier(t, x); d.Etat != DossierFerme || len(d.Reponses) != 2 {
		t.Fatalf("%+v", d)
	}
	if k := b.ecrire1(t, x); k == n {
		t.Fatal("dossier fermé rouvert")
	}
	if _, err := b.a.Correspondance(n); !errors.Is(err, compte.ErrEtape) {
		t.Fatal(err)
	}
	if err := b.a.FermerDossier(autre); err != nil {
		t.Fatal("fermé sans réponse", err)
	}
	if b.ecrire1(t, y) == autre {
		t.Fatal("numéro repris")
	}
	if m, err := b.a.LireModeration(); err != nil || m.Dossiers != 2 {
		t.Fatal(m, err)
	}
}

func TestDossierRefus(t *testing.T) {
	b := bancP(t)
	x := b.personne(t, "lea", 40).h
	if _, _, err := b.a.EcrireDossier(b.courante(x), texteScelle()[1:], false); !errors.Is(err, ErrRequete) {
		t.Error("taille", err)
	}
	n := b.ecrire1(t, x)
	if err := b.a.RepondreDossier(n, reponseScellee()[1:], reponseScellee(), false); !errors.Is(err, ErrRequete) {
		t.Error("réponse", err)
	}
	if err := b.a.RepondreDossier([5]byte{1}, reponseScellee(), reponseScellee(), false); !errors.Is(err, compte.ErrEtape) {
		t.Error("inconnu", err)
	}
	y := b.personne(t, "marc", 40).h
	c := b.courante(y)
	if _, err := b.db.Exec(`DELETE FROM sessions WHERE h=?`, y[:]); err != nil {
		t.Fatal(err)
	}
	if _, _, err := b.a.EcrireDossier(c, texteScelle(), false); !errors.Is(err, compte.ErrSession) {
		t.Error("session fermée", err)
	}
}

// La capture : une, arrivée ou non, effacée avec le dossier ; la dernière moitié de la place reste aux signalements.
func TestDossierCapture(t *testing.T) {
	b := bancP(t)
	x := b.personne(t, "lea", 40)
	texte := texteScelle()
	n, p, err := b.a.EcrireDossier(b.courante(x.h), texte, true)
	if err != nil || p == [16]byte{} {
		t.Fatal(err)
	}
	if k, q, err := b.a.EcrireDossier(b.courante(x.h), texte, true); err != nil || k != n || q != p {
		t.Fatal("rejoué", err)
	}
	if c, _ := b.a.Correspondance(n); !bytes.Equal(c.Messages[0].Capture, p[:]) || c.Messages[0].Recue || b.lue(t, p, 0) != nil {
		t.Fatal("pas encore là")
	}
	o := photo()
	b.poser(t, p, 0, o)
	b.poser(t, p, 0, photo())
	b.poser(t, p, 1, photo())
	if c, _ := b.a.Correspondance(n); !c.Messages[0].Recue || !bytes.Equal(b.lue(t, p, 0), o) || b.lue(t, p, 1) != nil {
		t.Fatal("capture changée")
	}
	b.purger(t)
	if b.fichiers(t) != 1 || b.lue(t, p, 0) == nil {
		t.Fatal("ménage")
	}
	if _, err := b.db.Exec(`DELETE FROM comptes WHERE h=?`, x.h[:]); err != nil {
		t.Fatal(err)
	}
	b.purger(t)
	if b.fichiers(t) != 0 || b.lue(t, p, 0) != nil {
		t.Fatal("gardée après le compte")
	}
	if _, err := b.a.Correspondance(n); !errors.Is(err, compte.ErrEtape) {
		t.Fatal("dossier gardé après le compte")
	}

	b.ouvrir(t, 2*taillePhoto)
	y, z := b.personne(t, "marc", 40), b.personne(t, "zoe", 40)
	if _, p, err := b.a.EcrireDossier(b.courante(y.h), texteScelle(), true); err != nil || p == [16]byte{} {
		t.Fatal(err)
	}
	if _, p, err := b.a.EcrireDossier(b.courante(z.h), texteScelle(), true); err != nil || p != [16]byte{} {
		t.Fatal("moitié des signalements prise", err)
	}
	if b.avec(t, y.id, z.id, 1) == [16]byte{} {
		t.Fatal("signalement sans place")
	}
	b.clk.Add(48 * time.Hour)
	b.purger(t)
	if b.fichiers(t) != 0 {
		t.Fatal("jamais envoyées")
	}
}

// 90 jours après notre dernier mot, 180 sans réponse.
func TestPurgerDossiers(t *testing.T) {
	b := bancP(t)
	x, y := b.personne(t, "lea", 40).h, b.personne(t, "marc", 40).h
	n := b.ecrire1(t, x)
	b.ecrire1(t, y)
	if err := b.a.RepondreDossier(n, reponseScellee(), reponseScellee(), false); err != nil {
		t.Fatal(err)
	}
	restent := func(jours, n int) {
		t.Helper()
		b.clk.Add(time.Duration(jours) * 24 * time.Hour)
		if err := b.a.purgerDossiers(); err != nil {
			t.Fatal(err)
		}
		if l, _, err := b.a.Dossiers(); err != nil || len(l) != n {
			t.Fatal(jours, len(l), err)
		}
	}
	restent(89, 2)
	restent(1, 1)
	restent(89, 1)
	restent(1, 0)
	var k int
	if err := b.db.QueryRow(`SELECT count(*) FROM messages_dossier`).Scan(&k); err != nil || k != 0 {
		t.Fatal(k, err)
	}
}

// Ce que la base garde, et rien d'autre.
func TestDossiersSansSecret(t *testing.T) {
	b := bancP(t)
	for table, want := range map[string]string{
		"dossiers":         "h:BLOB,numero:BLOB,jour:INTEGER,etat:INTEGER",
		"messages_dossier": "n:INTEGER,h:BLOB,jour:INTEGER,scelle:BLOB,copie:BLOB",
		"captures":         "p:BLOB,jour:INTEGER,recue:INTEGER,message:INTEGER,moment:BLOB",
	} {
		var got string
		if err := b.db.QueryRow(`SELECT group_concat(name || ':' || type) FROM pragma_table_info(?)`, table).Scan(&got); err != nil || got != want {
			t.Errorf("%s : %s\nattendu %s (%v)", table, got, want, err)
		}
	}
	if compte.TailleReponse != lecture.TailleReponse {
		t.Error("tailles")
	}
}

// Contestation d'un Moment : sa capture arrive au programme du propriétaire, et part avec la décision.
func TestContesterMomentCapture(t *testing.T) {
	b := bancM(t)
	ph := &bancPhotos{banc: b.banc, st: &blob.Store{Dir: filepath.Join(t.TempDir(), "signalements")}}
	ph.ouvrir(t, 1<<40)
	x := b.personne(t, "lea", 40).id
	m, _ := b.publier(t, x, MomentPhoto, 1)
	if err := b.signalerMoment(t, m.M, b.personne(t, "marc", 40).id, MotifEnfant); err != nil {
		t.Fatal(err)
	}
	g := b.geste(x, 2, m.M, texteScelle())
	p, err := b.a.ContesterMoment(g, true)
	if err != nil || p == [16]byte{} {
		t.Fatal(err)
	}
	if _, err := b.a.ContesterMoment(g, true); !errors.Is(err, ErrDejaContestee) || ph.fichiers(t) != 1 {
		t.Fatal("deux fois", err)
	}
	lire := func() lecture.Moment {
		t.Helper()
		f, err := b.a.FichierMoment(m.M)
		if err != nil {
			t.Fatal(err)
		}
		defer f.Close()
		o, _ := io.ReadAll(f)
		l, err := lecture.LireMoment(o)
		if err != nil || int64(len(o)) != f.Taille || !bytes.Equal(l.Contestation, g.Texte) || !bytes.Equal(l.Capture, p[:]) {
			t.Fatal(err)
		}
		return l
	}
	if lire().Recue {
		t.Fatal("pas encore envoyée")
	}
	ph.poser(t, p, 0, photo())
	if !lire().Recue || ph.lue(t, p, 0) == nil {
		t.Fatal("arrivée")
	}
	if err := b.a.DeciderMoment(m.M, LaisserMoment); err != nil {
		t.Fatal(err)
	}
	ph.purger(t)
	if ph.fichiers(t) != 0 {
		t.Fatal("gardée après la décision")
	}
}

// Vues : une par droit de lecture servi, pour l'auteur seul, au ménage suivant dans la base ; jamais de qui.
func TestVuesMoment(t *testing.T) {
	b := bancM(t)
	x := b.personne(t, "lea", 40).id
	m, _ := b.publier(t, x, MomentPhoto, 1)
	vues := func(n int64) {
		t.Helper()
		if v := b.mien(t, x, m.M).Vues; v != n {
			t.Fatal(v, n)
		}
	}
	vues(0)
	for range 2 {
		d := DroitMoment(m.M)
		for range 3 {
			if _, err := b.lire(d, 0); err != nil {
				t.Fatal(err)
			}
		}
	}
	vues(2)
	for range 2 {
		if err := b.a.PurgerMoments(); err != nil {
			t.Fatal(err)
		}
		vues(2)
	}
	if len(b.a.mom.vues) != 0 {
		t.Fatal("recomptées")
	}
	if _, err := b.lire(DroitMoment([16]byte{1}), 0); err == nil || len(b.a.mom.vues) != 0 {
		t.Fatal("inconnu compté")
	}
	b.ouvrir(t, 1<<40)
	vues(2)
}

func BenchmarkEcrireDossier(bm *testing.B) {
	b := bancP(bm)
	x := b.personne(bm, "lea", 40).h
	c, texte := b.courante(x), texteScelle()
	bm.ResetTimer()
	for range bm.N {
		if _, err := b.db.Exec(`DELETE FROM dossiers`); err != nil {
			bm.Fatal(err)
		}
		if _, _, err := b.a.EcrireDossier(c, texte, false); err != nil {
			bm.Fatal(err)
		}
	}
}
