package annuaire

import (
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/sha256"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/blob"
	"github.com/skoow/shhdrop/server/internal/boites"
	"github.com/skoow/shhdrop/server/internal/compte"
	"github.com/skoow/shhdrop/server/internal/lecture"
	"github.com/skoow/shhdrop/server/internal/segments"
)

type bancMoments struct {
	*banc
	st   *blob.Store
	gele bool
}

func bancM(t testing.TB) *bancMoments {
	t.Helper()
	b := &bancMoments{banc: bancSignale(t), st: &blob.Store{Dir: filepath.Join(t.TempDir(), "moments")}}
	b.a.momentsOuverts, b.a.places = true, placesFausses{}
	b.ouvrir(t, 1<<40)
	return b
}

func (b *bancMoments) ouvrir(t testing.TB, max int64) {
	t.Helper()
	if err := b.a.OuvrirMoments(b.st, max, func() bool { return b.gele }); err != nil {
		t.Fatal(err)
	}
}

// moment de x : ses segments et la demande signée, énoncés écrits à part.
func (b *bancMoments) moment(x identite, sorte uint8, morceaux int) (Moment, [][]byte) {
	m := Moment{IK: x.ik, Sorte: sorte, Morceaux: morceaux, Jour: b.a.jour()}
	rand.Read(m.M[:])
	segs := make([][]byte, segments.SegmentCount(max(morceaux, 1)))
	for n := range segs {
		segs[n] = make([]byte, segments.SegmentSize(max(morceaux, 1), n))
		rand.Read(segs[n])
	}
	m.Empreinte = sha256.Sum256(bytes.Join(segs, nil))
	signerMoment(&m, x)
	return m, segs
}

func signerMoment(m *Moment, x identite) {
	e := binary.BigEndian.AppendUint32([]byte("shhgone/v1/moment"), m.Jour)
	e = append(append(append(e, m.IK[:]...), m.M[:]...), m.Sorte)
	e = append(binary.BigEndian.AppendUint32(e, uint32(m.Morceaux)), m.Empreinte[:]...)
	m.Sig = [64]byte(ed25519.Sign(x.priv, e))
}

// geste signé par x : 0 lister, 1 supprimer, 2 contester, 3 publier.
func (b *bancMoments) geste(x identite, geste byte, m [16]byte, texte []byte) GesteMoment {
	g := GesteMoment{IK: x.ik, M: m, Jour: b.a.jour(), Texte: texte}
	h := sha256.Sum256(texte)
	e := append(binary.BigEndian.AppendUint32([]byte("shhgone/v1/geste-moment"), g.Jour), geste)
	e = append(append(append(e, x.ik[:]...), m[:]...), h[:]...)
	g.Sig = [64]byte(ed25519.Sign(x.priv, e))
	return g
}

func (b *bancMoments) demander(x identite, m Moment) error {
	return b.a.PublierMoment(m, b.geste(x, 3, m.M, m.Sig[:]).Sig)
}

// publier : un Moment visible de x.
func (b *bancMoments) publier(t testing.TB, x identite, sorte uint8, morceaux int) (Moment, [][]byte) {
	t.Helper()
	m, segs := b.moment(x, sorte, morceaux)
	if err := b.demander(x, m); err != nil {
		t.Fatal(err)
	}
	for n, s := range segs {
		if err := b.a.RecevoirMoment(m.M, n, s); err != nil {
			t.Fatal(err)
		}
	}
	return m, segs
}

// vus : la liste de x dans une fenêtre posée sans jeton.
func (b *bancMoments) vus(t testing.TB, x identite) []MomentVu {
	t.Helper()
	var f [16]byte
	rand.Read(f[:])
	b.a.fenetres.ouvertes[f] = &fenetre{fin: b.clk.Now().Add(FenetreRecherche)}
	l, err := b.a.MomentsDe(f, x.ik)
	if err != nil {
		t.Fatal(err)
	}
	return l
}

func (b *bancMoments) lire(d [32]byte, n int) ([]byte, error) {
	r, err := b.a.LireMoment(context.Background(), d, n)
	if err != nil {
		return nil, err
	}
	defer r.Close()
	return io.ReadAll(r)
}

func (b *bancMoments) signalerMoment(t testing.TB, m [16]byte, y identite, motif uint8) error {
	t.Helper()
	r := SignalementMoment{M: m, Auteur: y.ik, Jour: b.a.jour(), Motif: motif}
	e := binary.BigEndian.AppendUint32([]byte("shhgone/v1/signalement-moment"), r.Jour)
	r.Sig = [64]byte(ed25519.Sign(y.priv, append(append(append(e, y.ik[:]...), m[:]...), motif)))
	return b.a.SignalerMoment(r, b.jetonSignalement(t))
}

// masquer : n comptes de 40 jours signalent m.
func (b *bancMoments) masquer(t testing.TB, m [16]byte, n int) {
	t.Helper()
	for range n {
		var r [5]byte
		rand.Read(r[:])
		if err := b.signalerMoment(t, m, b.personne(t, fmt.Sprintf("m%x", r[:]), 40).id, 1); err != nil {
			t.Fatal(err)
		}
	}
}

func (b *bancMoments) mien(t testing.TB, x identite, m [16]byte) *MonMoment {
	t.Helper()
	l, err := b.a.MesMoments(b.geste(x, 0, [16]byte{}, nil))
	if err != nil {
		t.Fatal(err)
	}
	for i := range l {
		if l[i].M == m {
			return &l[i]
		}
	}
	return nil
}

func (b *bancMoments) dossiers(t testing.TB) []MomentSignale {
	t.Helper()
	l, n, err := b.a.MomentsADecider()
	if err != nil || n != len(l) {
		t.Fatal(n, len(l), err)
	}
	return l
}

// present : ligne et fichier, ensemble ; l'un sans l'autre est une erreur.
func (b *bancMoments) present(t testing.TB, m [16]byte) bool {
	t.Helper()
	ligne := b.compter(t, `SELECT count(*) FROM moments WHERE m=?`, m[:]) == 1
	noms, err := b.st.List()
	if err != nil {
		t.Fatal(err)
	}
	fichier := false
	for _, n := range noms {
		fichier = fichier || n == nomMoment(m[:])
	}
	if ligne != fichier {
		t.Fatalf("ligne %v, fichier %v", ligne, fichier)
	}
	return ligne
}

func texteScelle() []byte {
	x := make([]byte, compte.TailleTexte)
	rand.Read(x)
	return x
}

// Publié, listé avec son énoncé signé, lu octet pour octet ; visible seulement au dernier segment ; effacé après trois
// jours.
func TestMomentPublie(t *testing.T) {
	b := bancM(t)
	x := b.personne(t, "lea", 5).id
	m, segs := b.moment(x, MomentVideo, 130)
	for range 2 { // réponse perdue
		if err := b.demander(x, m); err != nil {
			t.Fatal(err)
		}
	}
	for n, s := range segs {
		if l := b.vus(t, x); len(l) != 0 {
			t.Fatal("visible avant la fin")
		}
		if _, err := b.lire(DroitMoment(m.M), 0); !errors.Is(err, segments.ErrNotFound) {
			t.Fatal("lu avant la fin", err)
		}
		if err := b.a.RecevoirMoment(m.M, n, s); err != nil {
			t.Fatal(err)
		}
	}
	l := b.vus(t, x)
	if len(l) != 1 || l[0].Moment != m || l[0].Fin*3600 != b.clk.Now().Unix()/3600*3600+3*86400 {
		t.Fatalf("%+v", l)
	}
	d := DroitMoment(m.M)
	for n, s := range segs {
		if lu, err := b.lire(d, n); err != nil || !bytes.Equal(lu, s) {
			t.Fatal(n, err)
		}
	}
	if x := b.mien(t, x, m.M); x == nil || x.Etat != MomentVisible || x.Motif != 0 {
		t.Fatalf("%+v", x)
	}
	b.clk.Add(3*24*time.Hour - time.Second)
	if len(b.vus(t, x)) != 1 {
		t.Fatal("parti trop tôt")
	}
	b.clk.Add(time.Second)
	if _, err := b.lire(DroitMoment(m.M), 0); !errors.Is(err, segments.ErrNotFound) || len(b.vus(t, x)) != 0 {
		t.Fatal("échu et servi", err)
	}
	if err := b.a.PurgerMoments(); err != nil || b.present(t, m.M) {
		t.Fatal("reste", err)
	}
}

// Deux profils fixes, jamais un jetable, ni un introuvable, ni un inconnu, ni une identité bloquée.
func TestPublierRefus(t *testing.T) {
	b := bancM(t)
	x := b.personne(t, "lea", 5)
	fixe, _ := b.creer(t, "deux", 0, b.jetonIdentite(t, "qaaa"))
	jetable, _ := b.creer(t, "jete", 7, b.jetonIdentite(t, "qbbb"))
	cache := b.personne(t, "cache", 5)
	if _, err := b.a.EcrireEntree(b.courante(cache.h), cache.id.ecriture("cache", Introuvable)); err != nil {
		t.Fatal(err)
	}
	bloque := b.personne(t, "bloque", 5).id
	b.foule(t, bloque, seuil, parJour, 1)
	x.id, fixe = x.id.cleDu(b.a.jour()), fixe.cleDu(b.a.jour())
	var eb ErrBloque
	for _, c := range []struct {
		nom string
		x   identite
		f   func(*Moment)
		ok  func(error) bool
	}{
		{"compte", x.id, nil, func(e error) bool { return e == nil }},
		{"profil ajouté", fixe, nil, func(e error) bool { return e == nil }},
		{"jetable", jetable, nil, func(e error) bool { return errors.Is(e, ErrSansEntree) }},
		{"introuvable", cache.id, nil, func(e error) bool { return errors.Is(e, ErrSansEntree) }},
		{"inconnue", nouvelleIdentite(), nil, func(e error) bool { return errors.Is(e, ErrSansEntree) }},
		{"bloquée", bloque, nil, func(e error) bool { return errors.As(e, &eb) }},
		{"sorte", x.id, func(m *Moment) { m.Sorte = 3 }, nil},
		{"vide", x.id, func(m *Moment) { m.Morceaux = 0 }, nil},
		{"photo trop lourde", x.id, func(m *Moment) { m.Morceaux = 81 }, nil},
		{"vidéo trop lourde", x.id, func(m *Moment) { m.Sorte, m.Morceaux = MomentVideo, 801 }, nil},
		{"vieux", x.id, func(m *Moment) { m.Jour -= 2 }, nil},
	} {
		m, _ := b.moment(c.x, MomentPhoto, 1)
		if c.f != nil {
			c.f(&m)
			signerMoment(&m, c.x)
			c.ok = func(e error) bool { return errors.Is(e, ErrRequete) }
		}
		if err := b.demander(c.x, m); !c.ok(err) {
			t.Error(c.nom, err)
		}
	}
	m, _ := b.moment(x.id, MomentPhoto, 1)
	m.Empreinte[0]++
	if err := b.demander(x.id, m); !errors.Is(err, ErrRequete) {
		t.Error("énoncé modifié", err)
	}
	// Numéro déjà pris par un autre.
	m, _ = b.publier(t, x.id, MomentPhoto, 1)
	n, _ := b.moment(fixe, MomentPhoto, 1)
	n.M = m.M
	signerMoment(&n, fixe)
	if err := b.demander(fixe, n); !errors.Is(err, ErrRequete) {
		t.Error("numéro pris", err)
	}
}

// Dix photos et dix vidéos par jour, chaque sorte à part ; une demande refusée ou rejouée ne compte pas.
func TestQuotaMoments(t *testing.T) {
	b := bancM(t)
	x := b.personne(t, "lea", 5).id
	for _, sorte := range []uint8{MomentPhoto, MomentVideo} {
		b.gele = true
		m, _ := b.moment(x, sorte, 1)
		if err := b.demander(x, m); !errors.Is(err, ErrMomentsPleins) {
			t.Fatal("pause", err)
		}
		b.gele = false
		for range 10 {
			m, _ = b.moment(x, sorte, 1)
			if err := errors.Join(b.demander(x, m), b.demander(x, m)); err != nil {
				t.Fatal(err)
			}
		}
		var lim compte.ErrLimit
		m, _ = b.moment(x, sorte, 1)
		if err := b.demander(x, m); !errors.As(err, &lim) {
			t.Fatal("onzième", err)
		}
	}
	b.clk.Add(24 * time.Hour)
	m, _ := b.moment(x, MomentPhoto, 1)
	if err := b.demander(x, m); err != nil {
		t.Fatal("lendemain", err)
	}
}

// Place pleine : rien d'écrit ; la place d'un Moment supprimé se libère.
func TestPlace(t *testing.T) {
	b := bancM(t)
	x := b.personne(t, "lea", 5).id
	b.ouvrir(t, segments.TotalSize(64)+10000)
	m, _ := b.publier(t, x, MomentPhoto, 64)
	n, _ := b.moment(x, MomentPhoto, 1)
	if err := b.demander(x, n); !errors.Is(err, ErrMomentsPleins) || b.present(t, n.M) {
		t.Fatal(err)
	}
	if err := b.a.SupprimerMoment(b.geste(x, 1, m.M, nil)); err != nil {
		t.Fatal(err)
	}
	if err := b.demander(x, n); err != nil {
		t.Fatal(err)
	}
}

// Octets autres que ceux signés : effacés, jamais visibles. Segment mal formé, ou après la fin : refusé.
func TestEmpreinteFausse(t *testing.T) {
	b := bancM(t)
	x := b.personne(t, "lea", 5).id
	m, segs := b.moment(x, MomentPhoto, 1)
	if err := b.demander(x, m); err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		n int
		s []byte
	}{{1, segs[0]}, {-1, segs[0]}, {0, segs[0][1:]}} {
		if err := b.a.RecevoirMoment(m.M, c.n, c.s); !errors.Is(err, segments.ErrBadRequest) {
			t.Fatal(c.n, err)
		}
	}
	segs[0][5]++
	if err := b.a.RecevoirMoment(m.M, 0, segs[0]); !errors.Is(err, segments.ErrBadRequest) || b.present(t, m.M) || len(b.vus(t, x)) != 0 {
		t.Fatal(err)
	}
	m, segs = b.publier(t, x, MomentPhoto, 1)
	if err := b.a.RecevoirMoment(m.M, 0, segs[0]); !errors.Is(err, segments.ErrNotFound) {
		t.Fatal("après la fin", err)
	}
}

// Dernière vérification manquée (disque) : le même segment renvoyé finit le Moment.
func TestFinReprise(t *testing.T) {
	b := bancM(t)
	x := b.personne(t, "lea", 5).id
	m, segs := b.moment(x, MomentPhoto, 1)
	if err := b.demander(x, m); err != nil {
		t.Fatal(err)
	}
	if err := b.st.WriteAtSync(nomMoment(m.M[:]), 0, segs[0]); err != nil {
		t.Fatal(err)
	}
	if _, err := b.db.Exec(`UPDATE moments SET masque=x'01' WHERE m=?`, m.M[:]); err != nil {
		t.Fatal(err)
	}
	if err := b.a.RecevoirMoment(m.M, 0, segs[0]); err != nil || len(b.vus(t, x)) != 1 {
		t.Fatal("resté bloqué", err)
	}
}

// Bloquée pendant l'envoi : rien ne devient visible.
func TestBloqueePendantEnvoi(t *testing.T) {
	b := bancM(t)
	x := b.personne(t, "lea", 5).id
	m, segs := b.moment(x, MomentPhoto, 1)
	if err := b.demander(x, m); err != nil {
		t.Fatal(err)
	}
	b.foule(t, x, seuil, parJour, 1)
	// La foule a pris un jour : l'envoi de deux heures n'a pas encore été purgé.
	var eb ErrBloque
	if err := b.a.RecevoirMoment(m.M, 0, segs[0]); !errors.As(err, &eb) || len(b.vus(t, x)) != 0 {
		t.Fatal(err)
	}
}

// Supprimé, puis rejoué par qui a lu l'énoncé signé : sans le geste « publier », refusé.
func TestRepublier(t *testing.T) {
	b := bancM(t)
	x, y := b.personne(t, "lea", 5).id, b.personne(t, "tim", 5).id
	m, _ := b.publier(t, x, MomentPhoto, 1)
	if err := b.a.SupprimerMoment(b.geste(x, 1, m.M, nil)); err != nil || b.present(t, m.M) {
		t.Fatal(err)
	}
	for nom, sig := range map[string][64]byte{"énoncé": m.Sig, "d'un autre": b.geste(y, 3, m.M, m.Sig[:]).Sig,
		"suppression": b.geste(x, 1, m.M, nil).Sig, "autre énoncé": b.geste(x, 3, m.M, make([]byte, 64)).Sig} {
		if err := b.a.PublierMoment(m, sig); !errors.Is(err, ErrRequete) {
			t.Error(nom, err)
		}
	}
}

// Gestes : seulement l'auteur, avec le bon geste.
func TestGestesDUnAutre(t *testing.T) {
	b := bancM(t)
	x, y := b.personne(t, "lea", 5).id, b.personne(t, "tim", 5).id
	m, _ := b.publier(t, x, MomentPhoto, 1)
	if err := b.a.SupprimerMoment(b.geste(y, 1, m.M, nil)); !errors.Is(err, ErrSansEntree) {
		t.Error("supprimé par un autre", err)
	}
	g := b.geste(y, 1, m.M, nil)
	g.IK = x.ik
	if err := b.a.SupprimerMoment(g); !errors.Is(err, ErrPreuve) {
		t.Error("signature d'un autre", err)
	}
	if err := b.a.SupprimerMoment(b.geste(x, 0, m.M, nil)); !errors.Is(err, ErrPreuve) {
		t.Error("autre geste", err)
	}
	vieux := b.geste(x, 1, m.M, nil)
	b.clk.Add(48 * time.Hour)
	if err := b.a.SupprimerMoment(vieux); !errors.Is(err, ErrPreuve) {
		t.Error("geste de la veille", err)
	}
	if _, err := b.a.MesMoments(b.geste(x, 1, [16]byte{}, nil)); !errors.Is(err, ErrPreuve) {
		t.Error("liste", err)
	}
	if b.mien(t, y, m.M) != nil || b.mien(t, x, m.M) == nil {
		t.Error("liste d'un autre")
	}
	b.masquer(t, m.M, seuilMoment)
	if _, err := b.a.ContesterMoment(b.geste(y, 2, m.M, texteScelle()), false); !errors.Is(err, ErrSansEntree) {
		t.Error("contesté par un autre", err)
	}
}

// Dix comptes différents de 30 jours : masqué, sans dossier. Une personne, même par deux profils, un compte neuf et
// l'auteur ne comptent pas.
func TestMasquer(t *testing.T) {
	b := bancM(t)
	x := b.personne(t, "lea", 40).id
	m, _ := b.publier(t, x, MomentPhoto, 1)
	y := b.personne(t, "tim", 40).id
	ajoutee, _ := b.creer(t, "tim2", 0, b.jetonIdentite(t, "qccc"))
	neuf := b.personne(t, "neuf", 5).id
	for _, qui := range []identite{y, y, ajoutee, neuf, x} {
		if err := b.signalerMoment(t, m.M, qui, 1); err != nil {
			t.Fatal(err)
		}
	}
	b.masquer(t, m.M, seuilMoment-2)
	if len(b.vus(t, x)) != 1 {
		t.Fatal("masqué à neuf")
	}
	b.masquer(t, m.M, 1)
	if len(b.vus(t, x)) != 0 {
		t.Fatal("visible à dix")
	}
	if e := b.mien(t, x, m.M); e == nil || e.Etat != MomentMasque || e.Motif != 1 || len(b.dossiers(t)) != 0 {
		t.Fatalf("%+v %+v", e, b.dossiers(t))
	}
	if x, err := b.a.LireModeration(); err != nil || x.Moments == nil || *x.Moments != 0 {
		t.Fatal(x, err)
	}
	// Contesté : un dossier, une seule fois.
	if _, err := b.a.ContesterMoment(b.geste(x, 2, m.M, []byte("court")), false); !errors.Is(err, ErrRequete) {
		t.Fatal(err)
	}
	if _, err := b.a.ContesterMoment(b.geste(x, 2, m.M, texteScelle()), false); err != nil {
		t.Fatal(err)
	}
	if _, err := b.a.ContesterMoment(b.geste(x, 2, m.M, texteScelle()), false); !errors.Is(err, ErrDejaContestee) {
		t.Fatal(err)
	}
	if l := b.dossiers(t); len(l) != 1 || l[0].Nom != "lea" || l[0].Conteste != Contestee || len(l[0].Motifs) != 1 || l[0].Motifs[0] != (ParMotif{1, 12, 10}) {
		t.Fatalf("%+v", l)
	}
	if x, err := b.a.LireModeration(); err != nil || *x.Moments != 1 {
		t.Fatal(x, err)
	}
	// Laissé en ligne : de nouveaux signalements ne le masquent plus.
	if err := b.a.DeciderMoment(m.M, LaisserMoment); err != nil {
		t.Fatal(err)
	}
	b.masquer(t, m.M, seuilMoment)
	if err := b.signalerMoment(t, m.M, neuf, MotifEnfant); err != nil {
		t.Fatal(err)
	}
	if len(b.vus(t, x)) != 1 || len(b.dossiers(t)) != 0 {
		t.Fatal("décision effacée")
	}
	if err := b.a.DeciderMoment(m.M, RetirerMoment); !errors.Is(err, compte.ErrEtape) {
		t.Fatal("décidé deux fois", err)
	}
}

// « Danger pour un enfant » : masqué et dossier au premier, même d'un compte neuf ou après d'autres motifs ; lecture en
// cours coupée.
func TestDangerMoment(t *testing.T) {
	b := bancM(t)
	x := b.personne(t, "lea", 40).id
	m, _ := b.publier(t, x, MomentVideo, 64)
	b.masquer(t, m.M, 2)
	r, err := b.a.LireMoment(context.Background(), DroitMoment(m.M), 0)
	if err != nil {
		t.Fatal(err)
	}
	defer r.Close()
	if err := b.signalerMoment(t, m.M, b.personne(t, "neuf", 1).id, MotifEnfant); err != nil {
		t.Fatal(err)
	}
	if _, err := io.ReadAll(r); !errors.Is(err, segments.ErrRevoked) {
		t.Error("lecture en cours", err)
	}
	if l := b.dossiers(t); len(l) != 1 || l[0].Motif != MotifEnfant || l[0].Etat != MomentMasque || !l[0].Video || len(b.vus(t, x)) != 0 {
		t.Fatalf("%+v", l)
	}
	// Dix autres signalements n'effacent pas ce motif.
	b.masquer(t, m.M, seuilMoment)
	if l := b.dossiers(t); len(l) != 1 || l[0].Motif != MotifEnfant {
		t.Fatalf("%+v", l)
	}
	// Supprimé par l'auteur ou échu : gardé pour la décision, jamais servi.
	if err := b.a.SupprimerMoment(b.geste(x, 1, m.M, nil)); err != nil {
		t.Fatal(err)
	}
	b.clk.Add(4 * 24 * time.Hour)
	if err := b.a.PurgerMoments(); err != nil || !b.present(t, m.M) || len(b.dossiers(t)) != 1 || b.mien(t, x, m.M) != nil {
		t.Fatal("dossier perdu", err)
	}
	if err := b.a.DeciderMoment(m.M, LaisserMoment); err != nil || b.present(t, m.M) {
		t.Fatal("décidé, supprimé : reste", err)
	}
}

// Masqué à dix pour autre chose, puis « Danger pour un enfant » d'une personne qui l'avait encore à l'écran : dossier.
func TestDangerDejaMasque(t *testing.T) {
	b := bancM(t)
	x := b.personne(t, "lea", 40).id
	m, _ := b.publier(t, x, MomentPhoto, 1)
	b.masquer(t, m.M, seuilMoment)
	if err := b.signalerMoment(t, m.M, b.personne(t, "neuf", 1).id, MotifEnfant); err != nil {
		t.Fatal(err)
	}
	if l := b.dossiers(t); len(l) != 1 || l[0].Motif != MotifEnfant {
		t.Fatalf("%+v", l)
	}
}

// Signalements refusés : motif, signature, jeton.
func TestSignalerMomentRefus(t *testing.T) {
	b := bancM(t)
	x, y := b.personne(t, "lea", 40).id, b.personne(t, "tim", 40).id
	m, _ := b.publier(t, x, MomentPhoto, 1)
	for _, motif := range []uint8{0, 9, 255} {
		if err := b.signalerMoment(t, m.M, y, motif); !errors.Is(err, ErrRequete) {
			t.Error(motif, err)
		}
	}
	r := SignalementMoment{M: m.M, Auteur: y.ik, Jour: b.a.jour(), Motif: 1}
	if err := b.a.SignalerMoment(r, b.jetonSignalement(t)); !errors.Is(err, ErrRequete) {
		t.Error("sans signature", err)
	}
	e := binary.BigEndian.AppendUint32([]byte("shhgone/v1/signalement-moment"), r.Jour)
	r.Sig = [64]byte(ed25519.Sign(y.priv, append(append(append(e, y.ik[:]...), m.M[:]...), 1)))
	j := b.jetonSignalement(t)
	if err := b.a.SignalerMoment(r, j); err != nil {
		t.Fatal(err)
	}
	for nom, j := range map[string][]byte{"rejoué": j, "d'une autre sorte": b.jetonsDe(t, b.compte(t, "qddd"), Recherche, 1)[0]} {
		if err := b.a.SignalerMoment(r, j); !errors.Is(err, ErrJeton) {
			t.Error("jeton", nom, err)
		}
	}
}

// Motifs propres aux Moments : au seuil, comme les autres, et sans dossier. « Retirer et bloquer » donne à la personne
// le plus proche des motifs d'un blocage. Ils ne visent
// pas une personne.
func TestMotifsDesMoments(t *testing.T) {
	b := bancM(t)
	y := b.personne(t, "zoe", 40).id
	for _, c := range [][2]int{{7, 1}, {MotifPhotoDeMoi, 6}} {
		x := b.personne(t, fmt.Sprintf("auteur%d", c[0]), 40).id
		m, _ := b.publier(t, x, MomentPhoto, 1)
		b.masquer(t, m.M, seuilMoment-1)
		if len(b.vus(t, x)) != 1 {
			t.Fatal("masqué à neuf")
		}
		if err := b.signalerMoment(t, m.M, y, uint8(c[0])); err != nil {
			t.Fatal(err)
		}
		if e := b.mien(t, x, m.M); e == nil || e.Etat != MomentMasque || e.Motif != c[0] || len(b.dossiers(t)) != c[0]-7 {
			t.Fatalf("%+v %+v", e, b.dossiers(t))
		}
		if _, err := b.a.ContesterMoment(b.geste(x, 2, m.M, texteScelle()), false); err != nil {
			t.Fatal(err)
		}
		if l := b.dossiers(t); len(l) != 1 || l[0].Motif != c[0] || len(l[0].Motifs) != 2 {
			t.Fatalf("%+v", l)
		}
		if err := b.a.DeciderMoment(m.M, RetirerBloquerMoment); err != nil {
			t.Fatal(err)
		}
		if l := b.limite(t, x); l == nil || l.Motif != c[1] {
			t.Fatalf("%+v", l)
		}
		r := b.signalement(x, y, uint8(c[0]))
		if b.a.valide(&r) {
			t.Fatal("une personne signalée pour le motif d'un Moment")
		}
	}
}

// « Photo de moi sans mon accord » : un dossier par Moment dès le premier signalement, toujours servi, et l'auteur n'en
// sait rien.
func TestPhotoDeMoi(t *testing.T) {
	b := bancM(t)
	x := b.personne(t, "lea", 40).id
	signaler := func(m [16]byte, motif uint8) {
		t.Helper()
		var r [5]byte
		rand.Read(r[:])
		if err := b.signalerMoment(t, m, b.personne(t, fmt.Sprintf("n%x", r[:]), 1).id, motif); err != nil {
			t.Fatal(err)
		}
	}
	m, _ := b.publier(t, x, MomentPhoto, 1)
	for range 3 {
		signaler(m.M, MotifPhotoDeMoi)
	}
	l := b.dossiers(t)
	if len(l) != 1 || l[0].Etat != MomentVisible || l[0].Motif != MotifPhotoDeMoi || l[0].Motifs[0].Total != 3 {
		t.Fatalf("%+v", l)
	}
	if e := b.mien(t, x, m.M); len(b.vus(t, x)) != 1 || e == nil || e.Etat != MomentVisible || e.Motif != 0 {
		t.Fatalf("%+v", e)
	}
	if err := b.a.DeciderMoment(m.M, LaisserMoment); err != nil {
		t.Fatal(err)
	}
	if signaler(m.M, MotifPhotoDeMoi); len(b.dossiers(t)) != 0 || len(b.vus(t, x)) != 1 {
		t.Fatal("rouvert après décision")
	}

	// Déjà masqué : un dossier s'ouvre, sous le motif qui l'a masqué.
	n, _ := b.publier(t, x, MomentPhoto, 1)
	b.masquer(t, n.M, seuilMoment)
	if signaler(n.M, MotifPhotoDeMoi); len(b.dossiers(t)) != 1 || b.mien(t, x, n.M).Motif != 1 {
		t.Fatalf("%+v", b.dossiers(t))
	}
	if err := b.a.DeciderMoment(n.M, RetirerMoment); err != nil || len(b.vus(t, x)) != 1 {
		t.Fatal(err)
	}
	// Retiré sans avoir été masqué : plus servi.
	signalerPuis := func(d DecisionMoment) {
		p, _ := b.publier(t, x, MomentPhoto, 1)
		signaler(p.M, MotifPhotoDeMoi)
		if err := b.a.DeciderMoment(p.M, d); err != nil || len(b.vus(t, x)) != 1 {
			t.Fatal(err)
		}
	}
	signalerPuis(RetirerMoment)
}

// Une app modifiée ouvre des dossiers sans fin : ils passent après tous les autres, et ceux d'un Moment jamais masqué
// s'effacent après preuveJours.
func TestPhotoDeMoiNeNoiePas(t *testing.T) {
	b := bancM(t)
	y := b.personne(t, "zoe", 40).id
	var noyes [][16]byte
	for i := range PersonnesMax + 2 {
		m, _ := b.publier(t, b.personne(t, fmt.Sprintf("noye%d", i), 40).id, MomentPhoto, 1)
		if err := b.signalerMoment(t, m.M, y, MotifPhotoDeMoi); err != nil {
			t.Fatal(err)
		}
		noyes = append(noyes, m.M)
	}
	x := b.personne(t, "lea", 40).id
	conteste, _ := b.publier(t, x, MomentVideo, 1)
	b.masquer(t, conteste.M, seuilMoment)
	if _, err := b.a.ContesterMoment(b.geste(x, 2, conteste.M, texteScelle()), false); err != nil {
		t.Fatal(err)
	}
	danger, _ := b.publier(t, x, MomentVideo, 1)
	if err := b.signalerMoment(t, danger.M, y, MotifEnfant); err != nil {
		t.Fatal(err)
	}
	l, total, err := b.a.MomentsADecider()
	if err != nil || total != PersonnesMax+4 || len(l) != PersonnesMax || l[0].M != nomMoment(danger.M[:]) || l[1].M != nomMoment(conteste.M[:]) {
		t.Fatalf("%d %v %+v", total, err, l[:2])
	}
	b.clk.Add((preuveJours - 1) * 24 * time.Hour)
	if err := b.a.PurgerMoments(); err != nil || !b.present(t, noyes[0]) {
		t.Fatal("effacé trop tôt", err)
	}
	b.clk.Add(24 * time.Hour)
	if err := b.a.PurgerMoments(); err != nil || b.present(t, noyes[0]) || !b.present(t, danger.M) || !b.present(t, conteste.M) {
		t.Fatal(err)
	}
}

// Retiré : plus servi, gardé 30 jours pour contester, puis effacé ; « et bloquer » passe au niveau suivant.
func TestRetirerMoment(t *testing.T) {
	b := bancM(t)
	x, neuf := b.personne(t, "lea", 40).id, b.personne(t, "neuf", 1).id
	retirer := func(d DecisionMoment) Moment {
		m, _ := b.publier(t, x, MomentPhoto, 1)
		if err := b.signalerMoment(t, m.M, neuf, MotifEnfant); err != nil {
			t.Fatal(err)
		}
		if err := b.a.DeciderMoment(m.M, d); err != nil {
			t.Fatal(err)
		}
		return m
	}
	m := retirer(RetirerMoment)
	if b.limite(t, x) != nil || len(b.vus(t, x)) != 0 {
		t.Fatal("bloquée, ou servi")
	}
	n := retirer(RetirerBloquerMoment)
	if l := b.limite(t, x); l == nil || l.Niveau != 1 || l.Motif != MotifEnfant || l.Etat != Garde {
		t.Fatalf("%+v", l)
	}
	if g := b.file(t); len(g) != 1 || g[0].Niveau != 1 {
		t.Fatalf("%+v", g)
	}
	b.clk.Add(10 * 24 * time.Hour)
	if err := b.a.PurgerMoments(); err != nil || !b.present(t, m.M) {
		t.Fatal("effacé trop tôt", err)
	}
	if _, err := b.a.ContesterMoment(b.geste(x, 2, m.M, texteScelle()), false); err != nil || len(b.dossiers(t)) != 1 {
		t.Fatal(err)
	}
	b.clk.Add(20 * 24 * time.Hour)
	if err := b.a.PurgerMoments(); err != nil || !b.present(t, m.M) || b.present(t, n.M) {
		t.Fatal("contesté effacé, ou l'autre gardé", err)
	}
	if err := b.a.DeciderMoment(m.M, LaisserMoment); err != nil || b.present(t, m.M) {
		t.Fatal("échu depuis longtemps : reste", err)
	}
	if err := b.a.DeciderMoment(m.M, DecisionMoment(9)); !errors.Is(err, ErrRequete) {
		t.Fatal(err)
	}
}

// Masqué, supprimé, auteur introuvable : un droit gardé ne lit plus rien.
func TestPlusServi(t *testing.T) {
	b := bancM(t)
	p := b.personne(t, "lea", 40)
	x := p.id
	m, _ := b.publier(t, x, MomentPhoto, 1)
	n, _ := b.publier(t, x, MomentPhoto, 1)
	o, _ := b.publier(t, x, MomentPhoto, 1)
	b.masquer(t, m.M, seuilMoment)
	if err := b.a.SupprimerMoment(b.geste(x, 1, n.M, nil)); err != nil {
		t.Fatal(err)
	}
	if _, err := b.a.EcrireEntree(b.courante(p.h), x.ecriture("lea", Introuvable)); err != nil {
		t.Fatal(err)
	}
	for nom, m := range map[string]Moment{"masqué": m, "supprimé": n, "introuvable": o} {
		if _, err := b.lire(DroitMoment(m.M), 0); !errors.Is(err, segments.ErrNotFound) {
			t.Error(nom, err)
		}
	}
	if len(b.vus(t, x)) != 0 {
		t.Error("listé")
	}
}

// Dix recherches par fenêtre ; deux lectures entières par droit, et de quoi reprendre.
func TestBudget(t *testing.T) {
	b := bancM(t)
	x := b.personne(t, "lea", 40).id
	m, _ := b.publier(t, x, MomentPhoto, 1)
	f := b.fenetre(t)
	for range RecherchesParFenetre {
		if l, err := b.a.MomentsDe(f, x.ik); err != nil || len(l) != 1 {
			t.Fatal(err)
		}
	}
	if _, err := b.a.MomentsDe(f, x.ik); !errors.Is(err, ErrFenetre) {
		t.Error(err)
	}
	d, lues := DroitMoment(m.M), 0
	for range 10 {
		if _, err := b.lire(d, 0); err == nil {
			lues++
		} else if !errors.Is(err, segments.ErrBudget) {
			t.Fatal(err)
		}
	}
	if lues != 4 { // segments.ReadBudget d'un seul segment
		t.Error("lectures", lues)
	}
	if _, err := b.lire(d, 1); !errors.Is(err, segments.ErrBadRequest) {
		t.Error(err)
	}
}

// Envoi abandonné, fichier sans ligne, ligne sans fichier, identité supprimée : tout part au passage suivant, rien
// d'autre.
func TestPurger(t *testing.T) {
	b := bancM(t)
	x := b.personne(t, "lea", 40)
	y := b.personne(t, "tim", 40).id
	garde, _ := b.publier(t, y, MomentPhoto, 1)
	abandon, _ := b.moment(y, MomentPhoto, 1)
	if err := b.demander(y, abandon); err != nil {
		t.Fatal(err)
	}
	parti, _ := b.publier(t, x.id, MomentPhoto, 1)
	if err := b.signalerMoment(t, parti.M, y, MotifEnfant); err != nil {
		t.Fatal(err)
	}
	if _, err := b.db.Exec(`DELETE FROM comptes WHERE h=?`, x.h[:]); err != nil {
		t.Fatal(err)
	}
	if b.compter(t, `SELECT (SELECT count(*) FROM moments WHERE m=?) + (SELECT count(*) FROM signalements_moments)`, parti.M[:]) != 0 {
		t.Fatal("lignes d'un compte supprimé")
	}
	perdu, _ := b.publier(t, y, MomentPhoto, 1)
	if err := b.st.Delete(nomMoment(perdu.M[:])); err != nil {
		t.Fatal(err)
	}
	b.clk.Add(time.Hour)
	if err := b.a.PurgerMoments(); err != nil {
		t.Fatal(err)
	}
	if b.present(t, parti.M) || b.present(t, perdu.M) || !b.present(t, abandon.M) || !b.present(t, garde.M) {
		t.Fatal("premier passage")
	}
	b.clk.Add(time.Hour)
	if err := b.a.PurgerMoments(); err != nil || b.present(t, abandon.M) || !b.present(t, garde.M) {
		t.Fatal("deuxième passage", err)
	}
}

// Une passe pendant qu'un Moment se crée ne l'efface pas.
func TestPurgerPendantCreation(t *testing.T) {
	b := bancM(t)
	x := b.personne(t, "lea", 40).id
	fin := make(chan struct{})
	passes := make(chan error, 1)
	go func() {
		for {
			select {
			case <-fin:
				passes <- nil
				return
			default:
				if err := b.a.PurgerMoments(); err != nil {
					passes <- err
					return
				}
			}
		}
	}()
	for range 10 {
		m, segs := b.moment(x, MomentPhoto, 1)
		if err := b.demander(x, m); err != nil {
			t.Fatal(err)
		}
		if err := b.a.RecevoirMoment(m.M, 0, segs[0]); err != nil {
			t.Fatal("effacé pendant sa création", err)
		}
	}
	close(fin)
	if err := <-passes; err != nil {
		t.Fatal(err)
	}
}

// Le fichier du propriétaire : énoncé, signature, octets reçus ; seulement d'un dossier.
func TestFichierMoment(t *testing.T) {
	b := bancM(t)
	x, neuf := b.personne(t, "lea", 40).id, b.personne(t, "neuf", 1).id
	m, segs := b.publier(t, x, MomentVideo, 513)
	if _, err := b.a.FichierMoment(m.M); !errors.Is(err, compte.ErrEtape) {
		t.Fatal("sans dossier", err)
	}
	if err := b.signalerMoment(t, m.M, neuf, MotifEnfant); err != nil {
		t.Fatal(err)
	}
	f, err := b.a.FichierMoment(m.M)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	o, err := io.ReadAll(f)
	e := len("shhgone/v1/moment") + 4 + 32 + 16 + 1 + 4 + 32
	if err != nil || int64(len(o)) != f.Taille || !ed25519.Verify(x.priv.Public().(ed25519.PublicKey), o[:e], o[e:e+64]) ||
		!bytes.Equal(o[e+64:], append(make([]byte, 4), bytes.Join(segs, nil)...)) {
		t.Fatal("fichier", len(o), f.Taille, err)
	}
	if l, err := lecture.LireMoment(o); err != nil || l.IK != x.ik || l.M != m.M || !l.Video || len(l.Contestation) != 0 {
		t.Fatal("lu par le programme du propriétaire", err)
	}
	texte := texteScelle()
	if _, err := b.a.ContesterMoment(b.geste(x, 2, m.M, texte), false); err != nil {
		t.Fatal(err)
	}
	g, err := b.a.FichierMoment(m.M)
	if err != nil {
		t.Fatal(err)
	}
	defer g.Close()
	if o, err := io.ReadAll(g); err != nil || int64(len(o)) != g.Taille || binary.BigEndian.Uint32(o[e+64:]) != uint32(len(texte)) || !bytes.Equal(o[e+68:e+68+len(texte)], texte) {
		t.Fatal("contestation", err)
	}
}

// Le serveur ne voit rien de plus : ni jeton, ni signature d'un geste ou d'un signalement, ni qui signale. L'énoncé
// signé est le témoin.
func TestMomentsRienVu(t *testing.T) {
	b := bancM(t)
	x, y := b.personne(t, "lea", 40).id, nouvelleIdentite()
	m, _ := b.moment(x, MomentPhoto, 1)
	publier := b.geste(x, 3, m.M, m.Sig[:]).Sig
	if err := b.a.PublierMoment(m, publier); err != nil {
		t.Fatal(err)
	}
	m, _ = b.publier(t, x, MomentPhoto, 1)
	r := SignalementMoment{M: m.M, Auteur: y.ik, Jour: b.a.jour(), Motif: MotifEnfant}
	e := binary.BigEndian.AppendUint32([]byte("shhgone/v1/signalement-moment"), r.Jour)
	r.Sig = [64]byte(ed25519.Sign(y.priv, append(append(append(e, y.ik[:]...), m.M[:]...), MotifEnfant)))
	j := b.jetonSignalement(t)
	if err := b.a.SignalerMoment(r, j); err != nil {
		t.Fatal(err)
	}
	var base string
	if err := b.db.QueryRow(`SELECT file FROM pragma_database_list WHERE name='main'`).Scan(&base); err != nil {
		t.Fatal(err)
	}
	var o []byte
	for _, s := range []string{"", "-wal"} {
		f, err := os.ReadFile(base + s)
		if err != nil {
			t.Fatal(err)
		}
		o = append(o, f...)
	}
	if !bytes.Contains(o, m.Sig[:]) {
		t.Fatal("témoin absent")
	}
	for nom, v := range map[string][]byte{"geste": publier[:], "signature": r.Sig[:], "qui signale": y.ik[:], "jeton": j[:64]} {
		if bytes.Contains(o, v) {
			t.Error(nom, "gardé")
		}
	}
}

// La place d'un Moment est celle d'un fichier : réservée avec lui, rendue à sa fin ou à sa suppression, même signalé.
func TestMomentPlace(t *testing.T) {
	b := bancM(t)
	db, err := boites.OuvrirBase(filepath.Join(t.TempDir(), "messagerie.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	s, err := boites.NewService(db, func([]byte) error { return nil }, b.clk.Now, 1<<40, 1<<40, nil)
	if err != nil {
		t.Fatal(err)
	}
	b.a.places = s
	x, y := b.personne(t, "lea", 40), b.personne(t, "tim", 40)
	lot, err := b.espaceDe(t, x.h, b.auj())
	if err != nil {
		t.Fatal(err)
	}
	demander := func(p identite, sorte uint8, morceaux int, jetons ...[]byte) (Moment, error) {
		m, _ := b.moment(p, sorte, morceaux)
		return m, b.a.PublierMoment(m, b.geste(p, 3, m.M, m.Sig[:]).Sig, jetons...)
	}
	sans := func(voulu int, p identite, sorte uint8, morceaux int) {
		t.Helper()
		var n boites.EspaceManque
		if _, err := demander(p, sorte, morceaux); !errors.As(err, &n) || int(n) != voulu {
			t.Fatal(err)
		}
	}
	sans(1, x.id, MomentPhoto, 80)
	// Un jeton porte dix photos, ou une vidéo ; un refus ne prend rien du nombre du jour.
	var photos []Moment
	for i := range 10 {
		jetons := lot[:1]
		if i > 0 {
			jetons = nil
		}
		m, err := demander(x.id, MomentPhoto, 80, jetons...)
		if err != nil {
			t.Fatal(i, err)
		}
		photos = append(photos, m)
	}
	sans(1, x.id, MomentVideo, 800)
	if _, err := demander(y.id, MomentPhoto, 1, lot[0]); !errors.Is(err, ErrJeton) {
		t.Fatal("jeton d'un autre", err)
	}
	sort := func() boites.SortPlace {
		t.Helper()
		if err := b.a.PurgerMoments(); err != nil {
			t.Fatal(err)
		}
		l, err := s.RendrePlaces([]boites.Rendu{{Jeton: sha256.Sum256(lot[0])}})
		if err != nil {
			t.Fatal(err)
		}
		return l[0]
	}
	for i, m := range photos {
		if sort() != boites.PlacePrise {
			t.Fatal("rendue avec", i, "Moments effacés")
		}
		if i == 0 { // gardé pour le dossier
			if _, err := b.db.Exec(`UPDATE moments SET dossier=1, etat=1 WHERE m=?`, m.M[:]); err != nil {
				t.Fatal(err)
			}
		}
		if err := b.a.SupprimerMoment(b.geste(x.id, 1, m.M, nil)); err != nil {
			t.Fatal(err)
		}
	}
	if sort() != boites.PlaceRendue || !b.present(t, photos[0].M) {
		t.Fatal("place gardée, ou preuve effacée")
	}
	// Jamais fini : échu, sa place revient aussi.
	if _, err := demander(x.id, MomentVideo, 800, lot[1]); err != nil {
		t.Fatal(err)
	}
	b.clk.Add((envoiMoment + 1) * time.Hour)
	sort()
	if l, err := s.RendrePlaces([]boites.Rendu{{Jeton: sha256.Sum256(lot[1])}}); err != nil || l[0] != boites.PlaceRendue {
		t.Fatal(l, err)
	}
}

func BenchmarkPublierMoment(bm *testing.B) {
	b := bancM(bm)
	x := b.personne(bm, "lea", 40).id
	for bm.Loop() {
		bm.StopTimer()
		b.clk.Add(3 * time.Hour)
		m, segs := b.moment(x, MomentPhoto, 80)
		g := b.geste(x, 3, m.M, m.Sig[:]).Sig
		bm.StartTimer()
		if err := errors.Join(b.a.PublierMoment(m, g), b.a.RecevoirMoment(m.M, 0, segs[0])); err != nil {
			bm.Fatal(err)
		}
	}
}

// Liste de 60 Moments (trois jours pleins) parmi 2 000.
func BenchmarkMomentsDe(bm *testing.B) {
	b := bancM(bm)
	x := b.personne(bm, "lea", 40)
	y := b.personne(bm, "tim", 40)
	for i := range 2000 {
		h := x.h
		if i >= 60 {
			h = y.h
		}
		var m [16]byte
		rand.Read(m[:])
		if _, err := b.db.Exec(`INSERT INTO moments(m, id, sorte, morceaux, jour, empreinte, sig, fin) VALUES(?,?,1,1,1,zeroblob(32),zeroblob(64),?)`,
			m[:], h[:], b.a.heure()+50); err != nil {
			bm.Fatal(err)
		}
	}
	for bm.Loop() {
		if len(b.vus(bm, x.id)) != 60 {
			bm.Fatal("liste")
		}
	}
}
