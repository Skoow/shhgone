package compte

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"errors"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"
)

// État du compte et export (conception du compte §8.6, §12.4, §21.6.2 ; conception du compte par
// passkey §3.6, §6.4 : plus de TOTP, d'attente de récupération ni d'adresse).

// État (GET /api/account) : dates au jour, limites gratuites quel que soit l'âge (D42-94).
func TestEtatCompte(t *testing.T) {
	b := nouveauBanc(t)
	h, j, _ := b.inscrire(t, "lea")
	et, err := b.s.Etat(b.session(t, j))
	if err != nil {
		t.Fatal(err)
	}
	want := Etat{H: h, CreeLe: "2026-11-14", Limites: Limites{Salons: 1, Places: 20, Heures: 24}}
	if et != want {
		t.Fatalf("%+v", et)
	}
	b.clk.Add(7 * 24 * time.Hour)
	ov, _ := b.connecter(h)
	et, err = b.s.Etat(b.session(t, ov.Jeton))
	if err != nil || et != want {
		t.Fatalf("%+v %v", et, err)
	}
	// Banni : le compte est bloqué, sa session ne sert plus (D42-167).
	b.ban(t, h, 6)
	if _, err := b.s.Session(ov.Jeton); !errors.Is(err, ErrSession) {
		t.Fatal(err)
	}
}

// L'état ne porte plus rien du compte par e-mail.
func TestEtatSansTOTPNiAttente(t *testing.T) {
	for _, ty := range []reflect.Type{reflect.TypeFor[Etat](), reflect.TypeFor[Export]()} {
		for i := range ty.NumField() {
			n := strings.ToLower(ty.Field(i).Name)
			for _, mot := range []string{"totp", "recup", "retrait", "email", "adresse", "attente", "mdp"} {
				if strings.Contains(n, mot) {
					t.Errorf("%s.%s", ty.Name(), ty.Field(i).Name)
				}
			}
		}
	}
}

// Export : données du serveur seulement (jours, mois, appareils, passkeys au mois avec BE et PRF,
// clé publique pour la portabilité), sans empreinte, h, coffre ni enveloppe.
func TestExport(t *testing.T) {
	b := nouveauBanc(t)
	h, j, _ := b.inscrire(t, "lea")
	b.db.Exec(`UPDATE sessions SET persistante=1, etiquette=?`, bytes.Repeat([]byte{7}, 64))
	b.connecterAncienne(h)
	b.db.Exec(`UPDATE passkeys SET sign_count=7`)
	b.db.Exec(`UPDATE comptes SET pseudo_jour=cree_jour, refus_fin=cree_jour+?`, 5*jourS)
	b.db.Exec(`INSERT INTO comptes_pass(q, h) VALUES(?,?)`, bytes.Repeat([]byte{9}, 32), h[:])
	x, err := b.s.Export(b.session(t, j))
	if err != nil {
		t.Fatal(err)
	}
	if x.CreeLe != "2026-11-14" || x.VuMois != "2026-11" ||
		len(x.Sessions) != 2 || x.Sessions[0].Ajoutee != "2026-11" || len(x.Passkeys) != 1 ||
		x.Passkeys[0].Ajoutee != "2026-11" || !x.Passkeys[0].BE || !x.Passkeys[0].PRF ||
		x.Passkeys[0].Compteur != 7 || x.Sessions[0].Passkey == x.Sessions[1].Passkey || x.Pass != 1 ||
		!slices.Equal(x.PseudoChanges, []string{"2026-11-14"}) || x.PauseAppareil != "2026-11-19" {
		t.Fatalf("%+v", x)
	}
	var pub, env, vr, envr, cred, pe, bp, bv []byte
	b.db.QueryRow(`SELECT cle_pub, cred_id FROM passkeys`).Scan(&pub, &cred)
	b.db.QueryRow(`SELECT env FROM enveloppes`).Scan(&env)
	b.db.QueryRow(`SELECT v_r, env_r, p_empreinte, blob_profil, blob_prive FROM comptes`).Scan(&vr, &envr, &pe, &bp, &bv)
	if !bytes.Equal(x.Passkeys[0].ClePub, pub) {
		t.Fatal("clé publique de l'export")
	}
	js, _ := json.Marshal(x)
	// La clé publique est exportée exprès (tirée au hasard, son base64 peut contenir « lea ») :
	// retirée avant de chercher les valeurs qui ne doivent pas sortir.
	js = bytes.ReplaceAll(js, []byte(base64.StdEncoding.EncodeToString(pub)), nil)
	for _, s := range [][]byte{[]byte("lea"), h[:], env, vr, envr, cred, pe, bp[:64], bv[:64]} {
		for _, f := range [][]byte{s, []byte(base64.StdEncoding.EncodeToString(s)), []byte(base64.RawURLEncoding.EncodeToString(s))} {
			if len(f) > 0 && bytes.Contains(js, f) {
				t.Fatalf("export : %q contient une valeur du compte", js)
			}
		}
	}
}
