package annuaire

import (
	"bytes"
	"crypto/ed25519"
	"crypto/hpke"
	"crypto/rand"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"testing"

	"github.com/skoow/shhdrop/server/internal/blob"
	"github.com/skoow/shhdrop/server/internal/lecture"
)

// suspendus : canaux que l'annuaire fait suspendre.
type suspendus struct {
	cles, publications [][32]byte
	textes             [][]byte
}

func (s *suspendus) SuspendreCanal(cle, publication [32]byte, _ uint8, texte []byte) error {
	s.cles, s.publications, s.textes = append(s.cles, cle), append(s.publications, publication), append(s.textes, texte)
	return nil
}

func (s *suspendus) CanauxSuspendus() (int, error) { return len(s.cles), nil }

func (b *banc) ouvrirCanaux(t testing.TB) ([]byte, *suspendus) {
	t.Helper()
	s := &suspendus{}
	cle, err := b.a.OuvrirCanaux(s)
	if err != nil {
		t.Fatal(err)
	}
	return cle, s
}

// publication : ce que signe un administrateur d'un canal, écrit à part. certifie : l'identité qui signe le certificat.
func publication(t testing.TB, serveur []byte, nomme, certifie identite) (cle [32]byte, preuve []byte) {
	t.Helper()
	pub, priv, _ := ed25519.GenerateKey(rand.Reader)
	id := append(bytes.Repeat([]byte{7}, 32), pub...)
	clair := append(nomme.ik[:], ed25519.Sign(certifie.priv, append([]byte("shhgone/v1/canal/certificat"), id...))...)
	pk, err := hpke.MLKEM768X25519().NewPublicKey(serveur)
	if err != nil {
		t.Fatal(err)
	}
	bloc, err := hpke.Seal(pk, hpke.HKDFSHA384(), hpke.AES256GCM(), append([]byte("shhgone/v1/canal/auteur"), id...), clair)
	if err != nil {
		t.Fatal(err)
	}
	texte, h := sha256.Sum256([]byte("insulte")), sha256.Sum256(bloc)
	v := append(binary.BigEndian.AppendUint64(nil, 4), texte[:]...)
	sig := ed25519.Sign(priv, slices.Concat([]byte("shhgone/v1/canal/publie"), id[:32], v, h[:]))
	return [32]byte(pub), slices.Concat(id, v, sig, bloc)
}

// signalement d'une publication par y : la clé qui publie est visée, seule connue de l'app.
func (b *banc) signalerPublication(cle [32]byte, preuve []byte, y identite) Signalement {
	r := b.signalement(identite{ik: cle, priv: make([]byte, 64)}, y, 1)
	r.JourParle, r.Parle, r.Canal = 0, [64]byte{}, preuve
	return r
}

// Publication signalée : son auteur est trouvé par le bloc ; rien d'une preuve changée ne passe.
func TestSignalerUnePublication(t *testing.T) {
	b := bancSignale(t)
	x, y, z := b.personne(t, "xavier", 40), b.personne(t, "yann", 40), b.personne(t, "zoe", 40)
	cleF, preuveF := publication(t, mustCle(t).Publique(), x.id, x.id)
	j := b.jetonSignalement(t)
	if _, err := b.a.Signaler(b.signalerPublication(cleF, preuveF, y.id), j); !errors.Is(err, ErrRequete) {
		t.Fatal("canaux fermés :", err)
	}
	serveur, can := b.ouvrirCanaux(t)
	cle, preuve := publication(t, serveur, x.id, x.id)
	r := b.signalerPublication(cle, preuve, y.id)
	for i := range r.Canal {
		f := r
		f.Canal = bytes.Clone(r.Canal)
		f.Canal[i] ^= 1
		if _, err := b.a.Signaler(f, j); !errors.Is(err, ErrRequete) {
			t.Fatalf("octet %d changé : %v", i, err)
		}
	}
	court := r
	court.Canal = r.Canal[1:]
	for nom, f := range map[string]Signalement{"une autre identité": b.signalerPublication(z.id.ik, preuve, y.id),
		"l'auteur nommé par l'app": b.signalerPublication(x.id.ik, preuve, y.id), "courte": court} {
		if _, err := b.a.Signaler(f, j); !errors.Is(err, ErrRequete) {
			t.Errorf("%s : %v", nom, err)
		}
	}
	if _, err := b.a.Signaler(r, j); err != nil {
		t.Fatal(err)
	}
	if n := b.compter(t, `SELECT count(*) FROM signalements WHERE id=?`, x.h[:]); n != 1 || len(can.cles) != 0 {
		t.Fatal(n, can.cles)
	}
	// Le dossier n'apprend ni le canal, ni la clé, ni la preuve.
	if n := b.compter(t, `SELECT count(*) FROM signalements WHERE lien IN (?1, ?2) OR texte IN (?1, ?2)`, cle[:], preuve[:32]); n != 0 {
		t.Fatal("canal gardé")
	}
}

func mustCle(t testing.TB) lecture.Cle {
	t.Helper()
	var g [32]byte
	rand.Read(g[:])
	c, err := lecture.NouvelleCle(g)
	if err != nil {
		t.Fatal(err)
	}
	return c
}

// Auteur introuvable : son canal est suspendu, le jeton est dépensé, et personne n'est signalé, surtout pas celui que le bloc
// prétend nommer.
func TestPublicationAuteurIntrouvable(t *testing.T) {
	b := bancSignale(t)
	if err := b.a.OuvrirPhotos(&blob.Store{Dir: t.TempDir()}, 1<<30, func() bool { return false }); err != nil {
		t.Fatal(err)
	}
	x, y, z := b.personne(t, "xavier", 40), b.personne(t, "yann", 40), b.personne(t, "zoe", 40)
	serveur, can := b.ouvrirCanaux(t)
	type pub struct {
		cle    [32]byte
		preuve []byte
	}
	de := func(serveur []byte, nomme, certifie identite) pub {
		c, p := publication(t, serveur, nomme, certifie)
		return pub{c, p}
	}
	partie := nouvelleIdentite()
	for nom, p := range map[string]pub{
		"certificat d'un autre":   de(serveur, z.id, x.id),
		"scellé vers une autre":   de(mustCle(t).Publique(), x.id, x.id),
		"sans entrée d'annuaire ": de(serveur, partie, partie),
	} {
		avant := len(can.cles)
		r, j := b.signalerPublication(p.cle, p.preuve, y.id), b.jetonSignalement(t)
		r.Photos = 2
		if envoi, err := b.a.Signaler(r, j); err != nil || envoi != [16]byte{} {
			t.Fatal(nom, err)
		}
		if len(can.cles) != avant+1 || can.cles[avant] != p.cle || can.publications[avant] != sha256.Sum256(p.preuve) || !bytes.Equal(can.textes[avant], r.Texte) {
			t.Error(nom, ": canal pas suspendu")
		}
		if _, err := b.a.Signaler(r, j); err == nil || len(can.cles) != avant+1 {
			t.Error(nom, ": jeton dépensé deux fois")
		}
	}
	if n := b.compter(t, `SELECT count(*) FROM signalements`); n != 0 {
		t.Error("quelqu'un est signalé :", n)
	}
	// L'auteur qui se signale lui-même : rien.
	cle, preuve := publication(t, serveur, y.id, y.id)
	avant := len(can.cles)
	if _, err := b.a.Signaler(b.signalerPublication(cle, preuve, y.id), b.jetonSignalement(t)); err != nil ||
		b.compter(t, `SELECT count(*) FROM signalements`) != 0 || len(can.cles) != avant {
		t.Error("se signaler soi-même :", err)
	}
	if m, err := b.a.LireModeration(); err != nil || m.Canaux == nil || *m.Canaux != avant {
		t.Error("file du propriétaire :", m, err)
	}
}

// Preuve et bloc du moteur des apps (canal-v1.json) : le serveur qui a la clé y trouve l'auteur.
func TestVecteursCanalSignale(t *testing.T) {
	brut, err := os.ReadFile(filepath.Join("..", "..", "..", "engine", "vectors", "canal-v1.json"))
	if err != nil {
		t.Fatal(err)
	}
	var v struct {
		Ik, Preuve    string
		GraineServeur string `json:"graine_serveur"`
	}
	if err := json.Unmarshal(brut, &v); err != nil {
		t.Fatal(err)
	}
	ik, _ := hex.DecodeString(v.Ik)
	preuve, _ := hex.DecodeString(v.Preuve)
	graine, _ := hex.DecodeString(v.GraineServeur)
	if r := (Signalement{Vise: [32]byte(preuve[32:64]), Canal: preuve}); !r.preuve(0) {
		t.Fatal("preuve du moteur refusée")
	}
	cle, err := lecture.NouvelleCle([32]byte(graine))
	if err != nil {
		t.Fatal(err)
	}
	s := &Service{cleAuteurs: cle}
	if qui, ok := s.auteurCanal(preuve); !ok || !bytes.Equal(qui[:], ik) {
		t.Fatalf("auteur : %x, %v", qui, ok)
	}
}

func BenchmarkSignalerUnePublication(bm *testing.B) {
	b := bancSignale(bm)
	x, y := b.personne(bm, "xavier", 40), b.personne(bm, "yann", 40)
	serveur, _ := b.ouvrirCanaux(bm)
	cle, preuve := publication(bm, serveur, x.id, x.id)
	r := b.signalerPublication(cle, preuve, y.id)
	for bm.Loop() {
		if !r.publie() {
			bm.Fatal("preuve")
		}
		if _, ok := b.a.auteurCanal(preuve); !ok {
			bm.Fatal("bloc")
		}
	}
}
