package annuaire

import (
	"bytes"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/compte"
)

// bancSignale : un banc aux signalements ouverts.
func bancSignale(t testing.TB) *banc {
	t.Helper()
	db, err := compte.OuvrirBase(filepath.Join(t.TempDir(), "comptes.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	b := bancSur(t, db)
	rand.Read(b.cles.Signalements[:])
	b.a.cles, b.a.signalements = b.cles, true
	return b
}

// personne : un compte de l'âge donné (jours) et son identité publiée.
type personne struct {
	h  [16]byte
	id identite
	e  Ecriture
}

func (b *banc) personne(t testing.TB, nom string, age int) personne {
	t.Helper()
	h := b.compte(t, nom)
	if _, err := b.db.Exec(`UPDATE comptes SET cree_jour=? WHERE h=?`, (int64(b.a.jour())-int64(age))*jourS, h[:]); err != nil {
		t.Fatal(err)
	}
	id := nouvelleIdentite().cleDu(b.a.jour())
	e := id.ecriture(nom, Trouvable)
	if _, err := b.a.EcrireEntree(b.courante(h), e); err != nil {
		t.Fatal(err)
	}
	return personne{h, id, e}
}

// signalement de x par y, énoncés écrits à part.
func (b *banc) signalement(x, y identite, motif uint8) Signalement {
	r := Signalement{Vise: x.ik, Auteur: y.ik, JourParle: b.a.jour(), Jour: b.a.jour(), Motif: motif, Texte: make([]byte, compte.TailleTexte)}
	rand.Read(r.Texte)
	m := binary.BigEndian.AppendUint32([]byte("shhgone/v1/parle"), r.JourParle)
	r.Parle = [64]byte(ed25519.Sign(x.priv, append(append(m, x.ik[:]...), y.ik[:]...)))
	signer(&r, y)
	return r
}

func signer(r *Signalement, y identite) {
	m := binary.BigEndian.AppendUint32([]byte("shhgone/v1/signalement"), r.Jour)
	m = append(append(append(m, r.Vise[:]...), r.Auteur[:]...), r.Motif)
	t := sha256.Sum256(r.Texte)
	r.Sig = [64]byte(ed25519.Sign(y.priv, append(m, t[:]...)))
}

// Énoncés et signatures du moteur des apps (engine/vectors/signalement-v1.json).
func TestVecteursSignalement(t *testing.T) {
	o, err := os.ReadFile(filepath.Join("..", "..", "..", "engine", "vectors", "signalement-v1.json"))
	if err != nil {
		t.Fatal(err)
	}
	var v struct {
		IkX        string `json:"ik_x"`
		IkY        string `json:"ik_y"`
		Jour       uint32 `json:"jour"`
		Enonce     string `json:"enonce_signalement"`
		EnonceP    string `json:"enonce_parle"`
		Parle      string `json:"parle"`
		Sig        string `json:"signalement"`
		Motif      uint8  `json:"motif"`
		OctetTexte string `json:"octet_texte"`
		Taille     int    `json:"taille_texte"`
		EnonceL    string `json:"enonce_limite"`
		Limite     string `json:"limite"`
		EnonceC    string `json:"enonce_contestation"`
		Conteste   string `json:"contestation"`
	}
	if err := json.Unmarshal(o, &v); err != nil {
		t.Fatal(err)
	}
	if v.Taille != compte.TailleTexte {
		t.Fatalf("taille du texte : %d", v.Taille)
	}
	r := Signalement{
		Vise: [32]byte(unhex(t, v.IkX)), Auteur: [32]byte(unhex(t, v.IkY)), JourParle: v.Jour, Jour: v.Jour,
		Parle: [64]byte(unhex(t, v.Parle)), Sig: [64]byte(unhex(t, v.Sig)), Motif: v.Motif,
		Texte: bytes.Repeat(unhex(t, v.OctetTexte), v.Taille),
	}
	if p := enonceParle(r.Vise, r.Auteur, r.JourParle); !bytes.Equal(p, unhex(t, v.EnonceP)) || !signe(r.Vise[:], p, r.Parle[:]) {
		t.Error("attestation du moteur refusée")
	}
	if e := r.enonce(); !bytes.Equal(e, unhex(t, v.Enonce)) || !signe(r.Auteur[:], e, r.Sig[:]) {
		t.Error("signalement du moteur refusé")
	}
	if e := enonceLimite(r.Vise, r.Jour); !bytes.Equal(e, unhex(t, v.EnonceL)) || !signe(r.Vise[:], e, unhex(t, v.Limite)) {
		t.Error("lecture du blocage par le moteur refusée")
	}
	if e := enonceContestation(r.Vise, r.Jour, r.Texte); !bytes.Equal(e, unhex(t, v.EnonceC)) || !signe(r.Vise[:], e, unhex(t, v.Conteste)) {
		t.Error("contestation du moteur refusée")
	}
}

// jetonSignalement : un jeton d'un compte jetable du banc.
func (b *banc) jetonSignalement(t testing.TB) []byte {
	t.Helper()
	var h [16]byte
	rand.Read(h[:])
	nom := fmt.Sprintf("j%x", h[:6])
	return b.jetonsDe(t, b.compte(t, nom), SorteSignalement, 1)[0]
}

func (b *banc) signaler(t testing.TB, x, y identite, motif uint8) {
	t.Helper()
	if _, err := b.a.Signaler(b.signalement(x, y, motif), b.jetonSignalement(t)); err != nil {
		t.Fatal(err)
	}
}

// foule : n comptes de 40 jours signalent x, k par jour.
func (b *banc) foule(t testing.TB, x identite, n, k int, motif uint8) {
	t.Helper()
	for i := range n {
		if i > 0 && i%k == 0 {
			b.clk.Add(24 * time.Hour)
		}
		var r [5]byte
		rand.Read(r[:])
		b.signaler(t, x, b.personne(t, fmt.Sprintf("f%x", r[:]), 40).id, motif)
	}
}

func (b *banc) limite(t testing.TB, x identite) *Limite {
	t.Helper()
	l, err := b.a.LireLimite(x.ik, b.a.jour(), [64]byte(ed25519.Sign(x.priv, enonceLimite(x.ik, b.a.jour()))))
	if err != nil {
		t.Fatal(err)
	}
	return l
}

func (b *banc) contester(x identite) error {
	texte := make([]byte, compte.TailleTexte)
	rand.Read(texte)
	return b.a.Contester(x.ik, b.a.jour(), texte, [64]byte(ed25519.Sign(x.priv, enonceContestation(x.ik, b.a.jour(), texte))))
}

// finir : le blocage de x est fini.
func (b *banc) finir(t testing.TB, x identite) {
	b.clk.Add(time.Unix(b.limite(t, x).Fin, 0).Sub(b.clk.Now()))
}

// file : toutes les vues de la modération, à la suite.
func (b *banc) file(t testing.TB) (out []Personne) {
	t.Helper()
	for _, v := range []Vue{VueContestent, VueADecider, VueEnCours} {
		l, n, err := b.a.Personnes(v, nil)
		if err != nil || n != len(l) {
			t.Fatal(n, len(l), err)
		}
		out = append(out, l...)
	}
	return out
}

// L'échelle (D42-280, D42-285) : 24 h, 3 j, 7 j, 30 j à décider ; ce que chaque niveau retire ; jamais un bannissement.
func TestEchelle(t *testing.T) {
	b := bancSignale(t)
	x := b.personne(t, "xavier", 40)
	for i, d := range []struct {
		h    int64
		etat int
	}{{24, EnCours}, {72, EnCours}, {168, EnCours}, {720, ADecider}} {
		b.foule(t, x.id, seuil-1, 5, 1)
		if l := b.limite(t, x.id); i == 0 && l != nil || i > 0 && l.Niveau != i {
			t.Fatalf("neuf signalements : %+v", l)
		}
		b.foule(t, x.id, 1, 1, 1)
		now := b.clk.Now().Unix()
		l := b.limite(t, x.id)
		if l == nil || l.Niveau != i+1 || l.Etat != d.etat || l.Fin < now+d.h*3600 || l.Fin >= now+(d.h+1)*3600 || l.Fin%3600 != 0 {
			t.Fatalf("blocage %d : %+v", i+1, l)
		}
		var e ErrBloque
		for so, niveau := range map[Sorte]int{Recherche: 1, Demande: 1, Identite: 2, SorteSignalement: 5} {
			_, err := b.emettre(t, x.h, so, 1)
			if refuse := errors.As(err, &e); refuse != (i+1 >= niveau) || refuse && e.Fin != l.Fin || !refuse && err != nil {
				t.Fatal("jeton", so, "au blocage", i+1, err)
			}
		}
		for quoi, err := range map[string]error{"lien": b.a.PoserLien(Boite(x.e.SBoite), x.e.SBoite, [32]byte{1}, [TailleBloc]byte{}),
			"QR": b.a.PoserQR(Boite(x.e.SBoite), x.e.SBoite, [32]byte{1}, false)} {
			if refuse := errors.As(err, &e); refuse != (i >= 1) || !refuse && err != nil {
				t.Fatal(quoi, "au blocage", i+1, err)
			}
		}
		if n := b.compter(t, `SELECT count(*) FROM annuaire_liens`); i >= 1 && n != 0 {
			t.Fatal("lien resté au blocage", i+1)
		}
		b.finir(t, x.id)
		if err := b.a.PoserLien(Boite(x.e.SBoite), x.e.SBoite, [32]byte{1}, [TailleBloc]byte{}); err != nil {
			t.Fatal(err)
		}
		if _, err := b.emettre(t, x.h, Demande, 1); err != nil {
			t.Fatal(err)
		}
	}
	if n := b.compter(t, `SELECT count(*) FROM bannis`); n != 0 {
		t.Fatal("bannissement automatique")
	}
}

// Une identité ajoutée n'a aucun lien avec son compte : bloquée, elle perd son lien et son QR, mais le
// compte garde tous ses jetons. Limite voulue, pas un oubli.
func TestIdentiteAjouteeBloqueeJetonsDuCompte(t *testing.T) {
	b := bancSignale(t)
	x := b.personne(t, "xavier", 40)
	id, e := b.creer(t, "velo", 0, b.jetonsDe(t, x.h, Identite, 1)[0])
	b.clk.Add(40 * 24 * time.Hour)
	id = id.cleDu(b.a.jour())
	b.foule(t, id, seuil, 5, 1)
	b.finir(t, id)
	id = id.cleDu(b.a.jour())
	b.foule(t, id, seuil, 5, 1)
	if l := b.limite(t, id); l == nil || l.Niveau != 2 {
		t.Fatalf("identité ajoutée pas bloquée : %+v", l)
	}
	if err := b.a.PoserLien(Boite(e.SBoite), e.SBoite, [32]byte{1}, [TailleBloc]byte{}); !errors.As(err, new(ErrBloque)) {
		t.Fatal("lien posé pendant un blocage", err)
	}
	if err := b.a.PoserQR(Boite(e.SBoite), e.SBoite, [32]byte{1}, false); !errors.As(err, new(ErrBloque)) {
		t.Fatal("QR posé pendant un blocage", err)
	}
	for _, so := range []Sorte{Recherche, Demande, Identite, SorteSignalement} {
		if _, err := b.emettre(t, x.h, so, 1); err != nil {
			t.Fatal("jeton refusé au compte", so, err)
		}
	}
}

// Une décision : un état connu, sur une ligne qui l'attend, 20 par heure au plus.
func TestDeciderRefuse(t *testing.T) {
	b := bancSignale(t)
	x := b.personne(t, "xavier", 40)
	b.foule(t, x.id, seuil, 5, 1)
	n := b.file(t)[0].N
	for _, c := range []struct {
		n    int64
		etat int
		err  error
	}{{n, EnCours, ErrRequete}, {n, 9, ErrRequete}, {n, Garde, compte.ErrEtape}, {n + 1, Leve, compte.ErrEtape}} {
		if err := b.a.Decider(c.n, c.etat); !errors.Is(err, c.err) {
			t.Errorf("%d %d : %v", c.n-n, c.etat, err)
		}
	}
	b.finir(t, x.id)
	if err := b.a.Decider(n, Leve); !errors.Is(err, compte.ErrEtape) {
		t.Error("blocage fini, sans contestation :", err)
	}
	var l compte.ErrLimit
	for range 30 {
		if err := b.a.Decider(n, Leve); errors.As(err, &l) {
			return
		}
	}
	t.Error("aucune limite")
}

// Les trente jours glissent : un signalement de trente jours ne compte plus, un de vingt-neuf compte encore.
func TestFenetre(t *testing.T) {
	b := bancSignale(t)
	for nom, c := range map[string]struct {
		jours  int
		bloque bool
	}{"xavier": {fenetreJours - 1, false}, "yann": {fenetreJours - 2, true}} {
		x := b.personne(t, nom, 40)
		b.foule(t, x.id, 1, 1, 1)
		if _, err := b.db.Exec(`UPDATE signalements SET jour=jour-? WHERE id=?`, c.jours*jourS, x.h[:]); err != nil {
			t.Fatal(err)
		}
		b.foule(t, x.id, seuil-1, 5, 1) // le lendemain
		if l := b.limite(t, x.id); (l != nil) != c.bloque {
			t.Errorf("%s : %+v", nom, l)
		}
	}
}

// Une foule d'un seul jour ne bloque personne et n'ouvre aucun dossier ; une personne de plus un autre jour suffit.
func TestFouleDUnJour(t *testing.T) {
	b := bancSignale(t)
	x := b.personne(t, "xavier", 40)
	b.foule(t, x.id, seuil+2, seuil+2, 1)
	if l := b.limite(t, x.id); l != nil || len(b.file(t)) != 0 || b.compter(t, `SELECT count(*) FROM blocages`) != 0 {
		t.Fatalf("%+v", l)
	}
	b.clk.Add(24 * time.Hour)
	b.foule(t, x.id, 1, 1, 1)
	if l := b.limite(t, x.id); l == nil || l.Niveau != 1 || l.Etat != EnCours {
		t.Fatalf("%+v", l)
	}
	if m, err := b.a.LireModeration(); err != nil || m != (Moderation{EnCours: 1}) {
		t.Fatal("dossier à traiter au premier blocage", m, err)
	}
}

// « Danger pour un enfant » : un dossier dès le premier, sans mesure avant la décision, et un seul par personne.
func TestAlertes(t *testing.T) {
	b := bancSignale(t)
	x, y := b.personne(t, "xavier", 40), b.personne(t, "yann", 40)
	b.foule(t, x.id, 2, 2, MotifEnfant)
	b.signaler(t, y.id, x.id, MotifEnfant)
	if b.limite(t, x.id) != nil || b.limite(t, y.id) != nil {
		t.Fatal("blocage sans décision")
	}
	if n := b.compter(t, `SELECT count(*) FROM blocages`); n != 2 {
		t.Fatal("alerte ouverte deux fois", n)
	}
	f := b.file(t)
	if len(f) != 2 || f[0].Niveau != 0 || f[0].Etat != ADecider || f[1].Etat != ADecider || f[0].Motif != MotifEnfant {
		t.Fatalf("%+v", f)
	}
	// Garder : le premier blocage. Lever : plus rien, et ces signalements ne comptent plus.
	for _, p := range f {
		if err := b.a.Decider(p.N, map[string]int{"xavier": Garde, "yann": Leve}[p.Nom]); err != nil {
			t.Fatal(err)
		}
	}
	if l := b.limite(t, x.id); l == nil || l.Niveau != 1 || l.Etat != Garde {
		t.Fatalf("%+v", l)
	}
	if f = b.file(t); len(f) != 1 || f[0].Gens != 2 {
		t.Fatalf("%+v", f)
	}
	if n := b.compter(t, `SELECT count(*) FROM signalements WHERE blocage IS NULL`); n != 0 {
		t.Fatal(n)
	}
}

// Le dixième signalement est un « Danger pour un enfant » : bloqué, et un dossier quand même.
func TestAlerteAuSeuil(t *testing.T) {
	b := bancSignale(t)
	x := b.personne(t, "xavier", 40)
	b.foule(t, x.id, seuil-1, 5, 1)
	b.foule(t, x.id, 1, 1, MotifEnfant)
	if l, f := b.limite(t, x.id), b.file(t); l == nil || l.Niveau != 1 || len(f) != 1 || f[0].Etat != ADecider {
		t.Fatalf("%+v %+v", l, f)
	}
}

// Ce qui ne compte pas : compte de moins de 30 jours, identité ajoutée, même couple deux fois, soi-même.
func TestSignalementsQuiNeComptentPas(t *testing.T) {
	b := bancSignale(t)
	x := b.personne(t, "xavier", 40)
	b.foule(t, x.id, seuil-1, 5, 2)
	un := b.personne(t, "unan", 40)
	b.signaler(t, un.id, x.id, 1)
	for range 3 { // le même signale quelqu'un d'autre, trois fois
		b.signaler(t, un.id, x.id, 1)
	}
	if n := b.compter(t, `SELECT count(*) FROM signalements WHERE id=?`, un.h[:]); n != 1 {
		t.Fatal("un seul signalement par couple", n)
	}
	b.signaler(t, x.id, b.personne(t, "jeune", 29).id, 2)
	ajoutee, _ := b.creer(t, "ajoutee", 0, b.jetonIdentite(t, "porteur"))
	b.signaler(t, x.id, ajoutee, 2)
	if l := b.limite(t, x.id); l != nil {
		t.Fatalf("%+v", l)
	}
	if n := b.compter(t, `SELECT count(*) FROM signalements WHERE id=? AND auteur IS NULL`, x.h[:]); n != 2 {
		t.Fatal(n)
	}
	b.signaler(t, x.id, un.id, 2)
	if l := b.limite(t, x.id); l == nil || l.Niveau != 1 || l.Motif != 2 {
		t.Fatalf("%+v", l)
	}
}

// Dix signalements comptés en 30 jours, puis refus, jeton gardé.
func TestDixEn30Jours(t *testing.T) {
	b := bancSignale(t)
	y := b.personne(t, "yann", 40)
	for i := range signalementsPar30Jours {
		b.signaler(t, b.personne(t, fmt.Sprintf("xav%d", i), 1).id, y.id, 1)
	}
	x := b.personne(t, "dernier", 1)
	j := b.jetonSignalement(t)
	if _, err := b.a.Signaler(b.signalement(x.id, y.id, 1), j); !errors.Is(err, ErrSignalements) {
		t.Fatal(err)
	}
	if _, err := b.a.Signaler(b.signalement(x.id, b.personne(t, "zoe", 1).id, 1), j); err != nil {
		t.Fatal("jeton perdu", err)
	}
	b.clk.Add(30 * 24 * time.Hour)
	b.signaler(t, x.id, y.id, 1)
}

// Une app modifiée : attestation fausse ou d'un autre, signature d'un autre, champ changé, jeton rejoué ou d'une autre sorte.
func TestSignalementRefuse(t *testing.T) {
	b := bancSignale(t)
	x, y, z := b.personne(t, "xavier", 40), b.personne(t, "yann", 40), b.personne(t, "zoe", 40)
	j := b.jetonSignalement(t)
	for nom, f := range map[string]func(r *Signalement){
		"jamais parlé":        func(r *Signalement) { rand.Read(r.Parle[:]) },
		"attestation d'autre": func(r *Signalement) { r.Parle = b.signalement(x.id, z.id, 1).Parle },
		"signé par un autre":  func(r *Signalement) { signer(r, z.id) },
		"motif changé":        func(r *Signalement) { r.Motif = 2 },
		"texte changé":        func(r *Signalement) { r.Texte[0]++ },
		"motif inconnu":       func(r *Signalement) { r.Motif = 7; signer(r, y.id) },
		"motif nul":           func(r *Signalement) { r.Motif = 0; signer(r, y.id) },
		"texte court":         func(r *Signalement) { r.Texte = r.Texte[1:]; signer(r, y.id) },
		"vieux":               func(r *Signalement) { r.Jour -= 2; signer(r, y.id) },
		"parlé demain":        func(r *Signalement) { r.JourParle += 2 },
		"clé de petit ordre":  func(r *Signalement) { r.Vise = [32]byte{1}; r.Parle = [64]byte{1}; signer(r, y.id) },
	} {
		r := b.signalement(x.id, y.id, 1)
		f(&r)
		if _, err := b.a.Signaler(r, j); !errors.Is(err, ErrRequete) {
			t.Errorf("%s : %v", nom, err)
		}
	}
	r := b.signalement(x.id, y.id, 1)
	if _, err := b.a.Signaler(r, b.jetonsDe(t, z.h, Recherche, 1)[0]); !errors.Is(err, ErrJeton) {
		t.Fatal(err)
	}
	if _, err := b.a.Signaler(r, j); err != nil {
		t.Fatal(err)
	}
	if _, err := b.a.Signaler(b.signalement(y.id, x.id, 1), j); !errors.Is(err, ErrJeton) {
		t.Fatal("jeton rejoué", err)
	}
}

// Trois jetons par compte et par jour ; fermé : aucun.
func TestJetonsSignalement(t *testing.T) {
	b := bancSignale(t)
	h := b.compte(t, "lea")
	if _, err := b.emettre(t, h, SorteSignalement, 3); err != nil {
		t.Fatal(err)
	}
	if _, err := b.emettre(t, h, SorteSignalement, 1); !errors.As(err, new(compte.ErrLimit)) {
		t.Fatal(err)
	}
	f := nouveauBanc(t)
	if _, err := f.emettre(t, f.compte(t, "lea"), SorteSignalement, 1); !errors.Is(err, ErrRequete) {
		t.Fatal(err)
	}
}

// Contester : une fois par blocage, prouvé par la clé ; lever rend tout et efface le niveau.
func TestContester(t *testing.T) {
	b := bancSignale(t)
	x, y := b.personne(t, "xavier", 40), b.personne(t, "yann", 40)
	if err := b.contester(x.id); !errors.Is(err, ErrSansEntree) {
		t.Fatal(err)
	}
	b.foule(t, x.id, seuil, 5, 1)
	faux := x.id
	faux.priv = y.id.priv
	if err := b.contester(faux); !errors.Is(err, ErrPreuve) {
		t.Fatal(err)
	}
	if _, err := b.a.LireLimite(x.id.ik, b.a.jour(), [64]byte{}); !errors.Is(err, ErrPreuve) {
		t.Fatal(err)
	}
	if err := b.contester(x.id); err != nil {
		t.Fatal(err)
	}
	if err := b.contester(x.id); !errors.Is(err, ErrDejaContestee) {
		t.Fatal(err)
	}
	f := b.file(t)
	if len(f) != 1 || f[0].Conteste != Contestee || f[0].Nom != "xavier" || !f[0].Compte {
		t.Fatalf("%+v", f)
	}
	if m, err := b.a.LireModeration(); err != nil || m != (Moderation{Contestent: 1}) {
		t.Fatal(m, err)
	}
	if err := b.a.Decider(f[0].N, Leve); err != nil {
		t.Fatal(err)
	}
	if _, err := b.emettre(t, x.h, Demande, 1); err != nil {
		t.Fatal(err)
	}
	if l := b.limite(t, x.id); l.Etat != Leve || l.Contestation != Repondue || len(b.file(t)) != 0 {
		t.Fatalf("%+v", l)
	}
	if err := b.a.Decider(f[0].N, Garde); !errors.Is(err, compte.ErrEtape) {
		t.Fatal("deux décisions", err)
	}
	b.foule(t, x.id, seuil, 5, 1)
	if l := b.limite(t, x.id); l.Niveau != 1 {
		t.Fatalf("niveau gardé après une levée : %+v", l)
	}
}

// Décidé : levé ou banni, plus rien à contester ; gardé, une contestation déjà répondue ne se refait pas.
func TestContesterApresLaDecision(t *testing.T) {
	for etat, attendu := range map[int]error{Leve: ErrSansEntree, Banni: ErrSansEntree, Garde: ErrDejaContestee} {
		b := bancSignale(t)
		x := b.personne(t, "xavier", 40)
		b.foule(t, x.id, seuil, 5, 1)
		if err := b.contester(x.id); err != nil {
			t.Fatal(err)
		}
		if err := b.a.Decider(b.file(t)[0].N, etat); err != nil {
			t.Fatal(err)
		}
		if err := b.contester(x.id); !errors.Is(err, attendu) {
			t.Error(etat, err)
		}
	}
}

// Attaque : une lecture ou une contestation interceptée, rejouée plus tard, ou datée d'avance.
func TestBlocageSignatureDUnAutreJour(t *testing.T) {
	b := bancSignale(t)
	x := b.personne(t, "xavier", 40)
	b.foule(t, x.id, seuil, 5, 1)
	texte := make([]byte, compte.TailleTexte)
	for ecart, attendu := range map[int]error{-2: ErrPreuve, -1: nil, 2: ErrPreuve} {
		jour := uint32(int(b.a.jour()) + ecart)
		if _, err := b.a.LireLimite(x.id.ik, jour, [64]byte(ed25519.Sign(x.id.priv, enonceLimite(x.id.ik, jour)))); !errors.Is(err, attendu) {
			t.Error("lire", ecart, err)
		}
		if err := b.a.Contester(x.id.ik, jour, texte, [64]byte(ed25519.Sign(x.id.priv, enonceContestation(x.id.ik, jour, texte)))); !errors.Is(err, attendu) {
			t.Error("contester", ecart, err)
		}
	}
}

// 90 jours après la fin d'un blocage : niveau zéro et plus rien en base ; texte d'une contestation : 30 jours.
func TestOubliApres90Jours(t *testing.T) {
	b := bancSignale(t)
	x := b.personne(t, "xavier", 40)
	b.foule(t, x.id, seuil, 5, 1)
	if err := b.contester(x.id); err != nil {
		t.Fatal(err)
	}
	purger := func() {
		if err := b.a.Purger(); err != nil {
			t.Fatal(err)
		}
	}
	b.clk.Add(100 * 24 * time.Hour)
	purger()
	if b.compter(t, `SELECT count(*) FROM blocages`) != 1 {
		t.Fatal("contestation sans réponse effacée")
	}
	if err := b.a.Decider(b.file(t)[0].N, Garde); err != nil {
		t.Fatal(err)
	}
	b.clk.Add(31 * 24 * time.Hour)
	purger()
	if b.compter(t, `SELECT count(*) FROM contestations`) != 0 || b.compter(t, `SELECT count(*) FROM blocages`) != 1 {
		t.Fatal("durée du texte")
	}
	b.clk.Add(60 * 24 * time.Hour)
	purger()
	if n := b.compter(t, `SELECT (SELECT count(*) FROM blocages)+(SELECT count(*) FROM signalements)`); n != 0 {
		t.Fatal(n)
	}
	b.foule(t, x.id, seuil, 5, 1)
	if l := b.limite(t, x.id); l.Niveau != 1 {
		t.Fatalf("%+v", l)
	}
}

// Bannir : catégorie du motif ; une identité ajoutée n'est jamais bannie d'ici. Compte ou identité supprimés : rien ne reste.
func TestBannirEtSupprimer(t *testing.T) {
	b := bancSignale(t)
	x := b.personne(t, "xavier", 40)
	a, e := b.creer(t, "ajoutee", 0, b.jetonIdentite(t, "porteur"))
	b.foule(t, x.id, seuil, 5, 4)
	b.foule(t, a, seuil, 5, 1)
	for _, p := range b.file(t) {
		h, c, err := b.a.ABannir(p.N)
		if p.Nom == "ajoutee" {
			if !errors.Is(err, compte.ErrEtape) || p.Compte {
				t.Fatal(err)
			}
			continue
		}
		if err != nil || h != x.h || c != 3 {
			t.Fatal(h, c, err)
		}
		if _, err := b.c.Bannir(h, c); err != nil {
			t.Fatal(err)
		}
		if err := b.a.Decider(p.N, Banni); err != nil {
			t.Fatal(err)
		}
	}
	if f := b.file(t); len(f) != 1 || f[0].Nom != "ajoutee" {
		t.Fatalf("%+v", f)
	}
	if err := b.a.SupprimerIdentite(e.SBoite); err != nil {
		t.Fatal(err)
	}
	if _, err := b.db.Exec(`DELETE FROM comptes WHERE h=?`, x.h[:]); err != nil {
		t.Fatal(err)
	}
	// L'identité supprimée part à la passe quotidienne.
	if _, err := b.c.Effacer(b.clk.Now()); err != nil {
		t.Fatal(err)
	}
	if n := b.compter(t, `SELECT (SELECT count(*) FROM blocages)+(SELECT count(*) FROM signalements)`); n != 0 {
		t.Fatal(n, "lignes restées")
	}
}

// Une ligne montre les blocages d'avant et les signalements par motif, lus ou comptés.
func TestPersonnes(t *testing.T) {
	b := bancSignale(t)
	x := b.personne(t, "xavier", 40)
	b.foule(t, x.id, seuil, 5, 1)
	b.finir(t, x.id)
	if len(b.file(t)) != 0 {
		t.Fatal("blocage fini encore montré")
	}
	b.foule(t, x.id, seuil, 5, 2)
	b.signaler(t, x.id, b.personne(t, "jeune", 2).id, 3)
	l, n, err := b.a.Personnes(VueEnCours, nil)
	if err != nil || n != 1 || len(l) != 1 {
		t.Fatal(l, n, err)
	}
	if p := l[0]; p.Nom != "xavier" || p.Niveau != 2 || p.Gens != seuil || len(p.Avant) != 1 || p.Avant[0].Niveau != 1 ||
		len(p.Motifs) != 2 || p.Motifs[0] != (ParMotif{2, seuil, seuil}) || p.Motifs[1] != (ParMotif{3, 1, 0}) {
		t.Fatalf("%+v", p)
	}
	for _, x := range []struct {
		v       Vue
		nom     string
		combien int
		err     error
	}{{VueNom, "XAVIER", 1, nil}, {VueNom, "personne", 0, nil}, {VueNom, "é", 0, ErrRequete}, {VueNom, "", 0, ErrRequete},
		{VueEnCours, "xavier", 0, ErrRequete}, {"toutes", "", 0, ErrRequete}} {
		if _, n, err := b.a.Personnes(x.v, []byte(x.nom)); n != x.combien || !errors.Is(err, x.err) {
			t.Error(x.v, x.nom, n, err)
		}
	}
}

// Le dossier d'un compte banni (numéro « B-… » cherché) : son dernier blocage, même décidé, absent des trois vues.
func TestDuCompte(t *testing.T) {
	b := bancSignale(t)
	x := b.personne(t, "xavier", 40)
	if p, err := b.a.DuCompte(x.h); err != nil || p != nil {
		t.Fatal("jamais signalé", p, err)
	}
	b.foule(t, x.id, seuil, 5, 1)
	b.finir(t, x.id)
	b.foule(t, x.id, seuil, 5, 2)
	if _, err := b.db.Exec(`UPDATE blocages SET etat=? WHERE rang=2`, Banni); err != nil {
		t.Fatal(err)
	}
	if p, err := b.a.DuCompte(x.h); err != nil || p == nil || p.Niveau != 2 || p.Gens != seuil || len(p.Avant) != 1 || p.Etat != Banni {
		t.Fatalf("%+v %v", p, err)
	}
}

// Colonnes des trois tables : ni nom, ni clé d'identité de qui signale, ni attestation, ni heure ; la base ne porte aucun des
// octets qui les donneraient.
func TestBlocagesSansSecret(t *testing.T) {
	b := bancSignale(t)
	x, y := b.personne(t, "xavier", 40), b.personne(t, "yann", 40)
	r := b.signalement(x.id, y.id, MotifEnfant)
	if _, err := b.a.Signaler(r, b.jetonSignalement(t)); err != nil {
		t.Fatal(err)
	}
	for table, want := range map[string]string{
		"blocages":      "n:INTEGER,id:BLOB,rang:INTEGER,niveau:INTEGER,motif:INTEGER,debut_jour:INTEGER,fin:INTEGER,etat:INTEGER,conteste:INTEGER,decide_jour:INTEGER",
		"contestations": "n:INTEGER,texte:BLOB",
		"signalements":  "lien:BLOB,id:BLOB,jour:INTEGER,motif:INTEGER,auteur:BLOB,blocage:INTEGER,texte:BLOB,photos:BLOB,nb_photos:INTEGER,recues:INTEGER",
	} {
		var got string
		if err := b.db.QueryRow(`SELECT group_concat(name || ':' || type) FROM pragma_table_info(?)`, table).Scan(&got); err != nil || got != want {
			t.Errorf("%s : %s\nattendu %s (%v)", table, got, want, err)
		}
	}
	var ligne []byte
	if err := b.db.QueryRow(`SELECT lien || id || jour || motif || auteur || texte FROM signalements`).Scan(&ligne); err != nil {
		t.Fatal(err)
	}
	for nom, v := range map[string][]byte{"compte qui signale": y.h[:], "son ik": y.id.ik[:], "ik visée": x.id.ik[:], "attestation": r.Parle[:32], "signature": r.Sig[:32]} {
		if bytes.Contains(ligne, v) {
			t.Error(nom, "gardé")
		}
	}
}

func BenchmarkSignaler(bm *testing.B) {
	b := bancSignale(bm)
	x := b.personne(bm, "xavier", 40)
	for range bm.N {
		bm.StopTimer()
		r, j := b.signalement(x.id, nouvelleIdentite(), 1), b.jetonSignalement(bm)
		bm.StartTimer()
		if _, err := b.a.Signaler(r, j); err != nil {
			bm.Fatal(err)
		}
	}
}

func BenchmarkLireLimite(bm *testing.B) {
	b := bancSignale(bm)
	x := b.personne(bm, "xavier", 40)
	b.foule(bm, x.id, seuil, 5, 1)
	sig := [64]byte(ed25519.Sign(x.id.priv, enonceLimite(x.id.ik, b.a.jour())))
	bm.ResetTimer()
	for range bm.N {
		if l, err := b.a.LireLimite(x.id.ik, b.a.jour(), sig); err != nil || l == nil {
			bm.Fatal(err)
		}
	}
}

func BenchmarkPersonnes(bm *testing.B) {
	b := bancSignale(bm)
	for i := range 20 {
		x := b.personne(bm, fmt.Sprintf("xav%d", i), 40)
		b.signaler(bm, x.id, b.personne(bm, fmt.Sprintf("yan%d", i), 40).id, MotifEnfant)
	}
	bm.ResetTimer()
	for range bm.N {
		if l, _, err := b.a.Personnes(VueADecider, nil); err != nil || len(l) != 20 {
			bm.Fatal(err, len(l))
		}
	}
}

// Les textes d'une personne partent scellés tels que reçus, sa contestation d'abord, sans rien de qui a signalé.
func TestTextes(t *testing.T) {
	b := bancSignale(t)
	x, y := b.personne(t, "xavier", 40), b.personne(t, "yann", 40)
	b.foule(t, x.id, seuil, 5, 1)
	b.signaler(t, x.id, y.id, MotifEnfant)
	if err := b.contester(x.id); err != nil {
		t.Fatal(err)
	}
	n := b.file(t)[0].N
	d, err := b.a.Textes(n)
	if err != nil || d.Nom != "xavier" || !bytes.Equal(d.IK, x.id.ik[:]) || d.Restent != 0 || len(d.Textes) != seuil+2 {
		t.Fatal(d.Nom, len(d.Textes), err)
	}
	if c, s := d.Textes[0], d.Textes[1]; c.Motif != 0 || s.Motif == 0 || s.Jour != b.a.jour() || len(c.Scelle) != compte.TailleTexte || len(s.Scelle) != compte.TailleTexte {
		t.Fatal(c.Motif, s.Motif, s.Jour)
	}
	j, _ := json.Marshal(d)
	if qui := b.compter(t, `SELECT count(*) FROM signalements WHERE auteur IS NOT NULL`); qui == 0 || bytes.Contains(j, []byte("auteur")) {
		t.Fatal("auteur rendu")
	}
	if _, err := b.a.Textes(n + 1); !errors.Is(err, compte.ErrEtape) {
		t.Fatal(err)
	}
	// Au-delà de TextesMax : les plus récents, et le nombre qui reste.
	if _, err := b.db.Exec(`WITH RECURSIVE k(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM k WHERE i<?)
		INSERT INTO signalements(lien, id, jour, motif, texte) SELECT randomblob(32), ?, ?, 6, zeroblob(16384) FROM k`, TextesMax, x.h[:], int64(b.a.jour()-20)*jourS); err != nil {
		t.Fatal(err)
	}
	if d, err = b.a.Textes(n); err != nil || len(d.Textes) != TextesMax+1 || d.Restent != seuil+1 || d.Textes[1].Jour != b.a.jour() {
		t.Fatal(len(d.Textes), d.Restent, err)
	}
}

func BenchmarkTextes(bm *testing.B) {
	b := bancSignale(bm)
	x := b.personne(bm, "xavier", 40)
	b.foule(bm, x.id, seuil, 5, MotifEnfant)
	l, _, err := b.a.Personnes(VueADecider, nil)
	if err != nil {
		bm.Fatal(err)
	}
	bm.ResetTimer()
	for range bm.N {
		if d, err := b.a.Textes(l[0].N); err != nil || len(d.Textes) != seuil {
			bm.Fatal(err)
		}
	}
}

// publie : preuve d'une publication de x dans un canal, écrite à part.
func publie(x identite, texte string) []byte {
	canal := bytes.Repeat([]byte{7}, 32)
	pub, cle, _ := ed25519.GenerateKey(rand.Reader)
	id := slices.Concat(canal, pub)
	h := sha256.Sum256([]byte(texte))
	p := append(id, ed25519.Sign(x.priv, append([]byte("shhgone/v1/canal/certificat"), id...))...)
	p = append(binary.BigEndian.AppendUint64(p, 4), h[:]...)
	return append(p, ed25519.Sign(cle, append(append([]byte("shhgone/v1/canal/publie"), canal...), p[128:168]...))...)
}

// Publication de canal : signalée avec sa preuve, celle du moteur (canal-v1.json) comprise ; jamais contre un autre, ni changée.
func TestSignalerUnePublication(t *testing.T) {
	b := bancSignale(t)
	x, y, z := b.personne(t, "xavier", 40), b.personne(t, "yann", 40), b.personne(t, "zoe", 40)
	r := b.signalement(x.id, y.id, 1)
	r.JourParle, r.Parle, r.Canal = 0, [64]byte{}, publie(x.id, "insulte")
	j := b.jetonSignalement(t)
	for i := range r.Canal {
		f := r
		f.Canal = bytes.Clone(r.Canal)
		f.Canal[i] ^= 1
		if _, err := b.a.Signaler(f, j); !errors.Is(err, ErrRequete) {
			t.Fatalf("octet %d changé : %v", i, err)
		}
	}
	autre := b.signalement(z.id, y.id, 1)
	autre.Canal = r.Canal
	court := r
	court.Canal = r.Canal[1:]
	for nom, f := range map[string]Signalement{"un autre": autre, "courte": court} {
		if _, err := b.a.Signaler(f, j); !errors.Is(err, ErrRequete) {
			t.Errorf("%s : %v", nom, err)
		}
	}
	if _, err := b.a.Signaler(r, j); err != nil {
		t.Fatal(err)
	}
	var n int
	if err := b.db.QueryRow(`SELECT count(*) FROM signalements`).Scan(&n); err != nil || n != 1 {
		t.Fatal(n, err)
	}

	brut, err := os.ReadFile(filepath.Join("..", "..", "..", "engine", "vectors", "canal-v1.json"))
	if err != nil {
		t.Fatal(err)
	}
	var v struct{ Ik, Preuve string }
	if err := json.Unmarshal(brut, &v); err != nil {
		t.Fatal(err)
	}
	ik, _ := hex.DecodeString(v.Ik)
	preuve, _ := hex.DecodeString(v.Preuve)
	if s := (Signalement{Vise: [32]byte(ik), Canal: preuve}); !s.preuve(0) {
		t.Fatal("preuve du moteur refusée")
	}
}
