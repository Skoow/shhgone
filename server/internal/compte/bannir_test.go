package compte

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"errors"
	"regexp"
	"strings"
	"testing"
	"time"
)

// Bannissement (D42-60, D42-167), par compte seulement (conception du compte par passkey §7.4) :
// identifiant opaque B-…, salons effacés tout de suite, compte bloqué puis effacé, entrée minimale (passkeys :
// empreinte, clé publique, algorithme, BE ; jour, motif ; plus d'empreinte du pseudo, D42-61)
// gardée jusqu'à la levée à la main ; 20 par heure au plus.

// ban : bannissement réussi (échoue sinon).
func (b *banc) ban(t *testing.T, h [16]byte, motif uint8) Ban {
	t.Helper()
	r, err := b.s.Bannir(h, motif)
	if err != nil {
		t.Fatalf("Bannir : %v", err)
	}
	return r
}

func (b *banc) aujourdhui() int64 { return jourDe(b.clk.Now()) }

// lettres : pseudo de test sans « i » ni « m » (forme canonique inchangée par canonTest).
func lettres(i int) string {
	const a = "abcdefghjklnopqrstuvwxyz"
	s := "p"
	for {
		s += string(a[i%len(a)])
		if i /= len(a); i == 0 {
			return s
		}
	}
}

// compte : le compte n° i (pseudo distinct).
func (b *banc) compte(t *testing.T, i int) [16]byte {
	t.Helper()
	h, _, _ := b.inscrire(t, lettres(i))
	return h
}

// credsDe : identifiants des passkeys du compte h.
func (b *banc) credsDe(t *testing.T, h [16]byte) [][]byte {
	t.Helper()
	rows, err := b.db.Query(`SELECT cred_id FROM passkeys WHERE h=?`, h[:])
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	var out [][]byte
	for rows.Next() {
		var c []byte
		rows.Scan(&c)
		out = append(out, c)
	}
	return out
}

// effacerBans : les BlocageJours pleins passés, puis la passe quotidienne.
func (b *banc) effacerBans(t *testing.T) {
	t.Helper()
	b.clk.Add((BlocageJours + 1) * 24 * time.Hour)
	if _, err := b.s.Effacer(b.clk.Now()); err != nil {
		t.Fatal(err)
	}
}

// Bannir (D42-167) : salons du compte fermés tout de suite (deux passes comme la suppression) ;
// compte bloqué (plus de session, de demande d'appareil, d'entrée d'annuaire ni de création de
// salon), mais gardé entier BlocageJours jours pleins ; puis effacé avec tout ce qui le touche : il ne
// reste qu'une ligne bannis (jour, motif, salons fermés) et ses passkeys (empreinte, clé publique,
// algorithme, BE) ; son pseudo exact reste pris, ses sosies redeviennent libres.
func TestBannirBloquePuisEfface(t *testing.T) {
	b := nouveauBanc(t)
	hLeo, _, _ := b.inscrire(t, "leo")
	h, j, _ := b.inscrire(t, "lea")
	b.connecter(h)
	pk2 := passkeyTest()
	if err := b.s.tx(func(tx *sql.Tx) error { return insererPasskeyTx(tx, h, pk2, b.clk.Now()) }); err != nil {
		t.Fatal(err)
	}
	creds := b.credsDe(t, h)
	cles := map[string]Passkey{}
	for _, c := range creds {
		_, p, err := b.s.passkeyDe(c)
		if err != nil {
			t.Fatal(err)
		}
		cles[string(c)] = p
	}
	if _, err := b.db.Exec(`INSERT INTO annuaire(id, h, ik, cle_demandes, cert_cle, boite, jour_cle) VALUES(?1,?1,?2,?3,?4,?5,0)`, h[:],
		make([]byte, 32), make([]byte, 1216), make([]byte, 64), make([]byte, 16)); err != nil {
		t.Fatal(err)
	}
	var vr, envr, pe, bp, bv []byte
	b.db.QueryRow(`SELECT v_r, env_r, p_empreinte, blob_profil, blob_prive FROM comptes WHERE h=?`, h[:]).Scan(
		&vr, &envr, &pe, &bp, &bv)
	var passes [][16]byte
	b.s.fermerSalons = func(x [16]byte) (int, error) {
		passes = append(passes, x)
		if len(passes) > 1 {
			return 1, nil // seconde passe : une création finie entre-temps
		}
		return 2, nil
	}
	auj := b.aujourdhui()
	r := b.ban(t, h, 6)
	if r.SalonsFermes != 3 || len(passes) != 2 || passes[0] != h || passes[1] != h {
		t.Fatalf("%+v %v", r, passes)
	}
	vue := BanVue{ID: r.Vue.ID, Debut: dateJour(auj), Motif: 6, SalonsFermes: 3, Efface: dateJour(auj + 8*jourS)}
	if r.Vue != vue || r.Vue.ID == "" {
		t.Fatalf("%+v", r.Vue)
	}
	// Bloqué.
	if _, err := b.s.Session(j); !errors.Is(err, ErrSession) {
		t.Fatal("session gardée :", err)
	}
	if _, err := b.s.Palier(h); !errors.Is(err, ErrSession) {
		t.Fatal("création permise :", err)
	}
	if v, err := b.s.VueCompte(h); err != nil || v.Existe {
		t.Fatal(v, err)
	}
	if n := lignes(t, b.db, `SELECT count(*) FROM annuaire`); n[0] != "0" {
		t.Fatal("banni encore dans l'annuaire")
	}
	if _, err := b.s.Bannir(h, 6); !errors.Is(err, ErrEtape) {
		t.Fatal("banni deux fois :", err)
	}
	// Gardé entier pendant BlocageJours jours pleins.
	b.clk.Add(BlocageJours * 24 * time.Hour)
	if _, err := b.s.Effacer(b.clk.Now()); err != nil {
		t.Fatal(err)
	}
	var vr2 []byte
	if b.db.QueryRow(`SELECT v_r FROM comptes WHERE h=?`, h[:]).Scan(&vr2); !bytes.Equal(vr, vr2) || len(b.credsDe(t, h)) != 2 {
		t.Fatal("compte bloqué effacé avant la fin du délai")
	}
	if got := b.notes(t); len(got) != 0 {
		t.Fatal("compte bloqué déjà noté comme effacé :", got)
	}
	// Effacé : rien de lisible du compte ne reste dans les fichiers (base et WAL, base encore
	// ouverte : la fermeture viderait le WAL d'elle-même). Seules restent les empreintes.
	b.clk.Add(24 * time.Hour)
	if n, err := b.s.Effacer(b.clk.Now()); err != nil || n != 1 {
		t.Fatal(n, err)
	}
	f := b.fichiers(t)
	vus := map[string][]byte{"h": h[:], "p_empreinte": pe, "v_r": vr, "env_r": envr, "blob_profil": bp[45:1045], "blob_prive": bv[45:1045]}
	for i, c := range creds {
		vus["cred_id "+string(rune('0'+i))] = c
	}
	for nom, v := range vus {
		if bytes.Contains(f, v) {
			t.Errorf("%s encore dans les fichiers", nom)
		}
	}
	b.exigerNote(t, h)
	vue.Efface = ""
	if l, _, err := b.s.ListeBans(0); err != nil || len(l) != 1 || l[0] != vue {
		t.Fatal(l, err)
	}
	for _, c := range creds {
		p, ban, err := b.s.passkeyBannie(c)
		if err != nil || !bytes.Equal(p.ClePub, cles[string(c)].ClePub) || p.Alg != cles[string(c)].Alg || p.BE != cles[string(c)].BE {
			t.Fatal("passkeyBannie :", p, err)
		}
		if *ban != vue {
			t.Fatal("bannissement de la passkey :", *ban)
		}
	}
	for _, table := range []string{"comptes", "sessions", "passkeys", "bannis"} {
		if n := lignes(t, b.db, `SELECT count(*) FROM `+table+` WHERE h=?`, h[:]); n[0] != "0" {
			t.Errorf("%s : %s lignes gardées", table, n[0])
		}
	}
	if n := lignes(t, b.db, `SELECT count(*) FROM enveloppes`); n[0] != "1" { // celle de leo seulement
		t.Errorf("enveloppes : %v", n)
	}
	if _, _, err := b.s.passkeyDe(creds[0]); !errors.Is(err, ErrIdentifiants) {
		t.Fatal("passkey du banni encore connue :", err)
	}
	// Pseudo du banni (« lea »), quelle que soit la casse : indisponible ; ses autres sosies
	// (« le_a ») : libres, sa forme canonique n'étant plus gardée par aucun compte.
	oLeo, err := b.connecter(hLeo)
	if err != nil {
		t.Fatal(err)
	}
	for exact, want := range map[string]bool{"lea": false, "Lea": false, "LEA": false, "le_a": true, "Le_a": true} {
		if libre, err := b.s.PseudoVerifier(b.session(t, oLeo.Jeton), []byte("lea"), []byte(exact)); err != nil || libre != want {
			t.Fatal("disponibilité de", exact, ":", libre, err)
		}
	}
	// Compte inconnu : rien n'est banni.
	if _, err := b.s.Bannir([16]byte{9}, 10); !errors.Is(err, ErrEtape) {
		t.Fatal(err)
	}
	if _, err := b.s.Bannir([16]byte{9}, 11); !errors.Is(err, ErrRequete) {
		t.Fatal("motif 11 :", err)
	}
}

// Compte bloqué : la clé de récupération, juste, dit le bannissement et n'ouvre rien, même depuis
// un appareil jamais vu (aucune demande posée) ; une demande d'appareil d'avant le bannissement, même
// acceptée, n'ouvre rien. Effacé : la clé est inconnue.
func TestBanniSansSession(t *testing.T) {
	b := nouveauBanc(t)
	h, _, _ := b.inscrire(t, "lea")
	aR := alea32()
	A, B, C := nouvelAppareil(), nouvelAppareil(), nouvelAppareil()
	if _, err := b.recupAvec(t, h, aR, A); err != nil {
		t.Fatal(err)
	}
	_, err := b.recupAvec(t, h, aR, B)
	at := attente(t, err)
	if _, err := b.db.Exec(`UPDATE demandes_appareil SET accepte=1`); err != nil {
		t.Fatal(err)
	}
	r := b.ban(t, h, 6)
	if _, err := b.s.Attendre(at.Jeton); !errors.Is(err, ErrAppareilRefuse) {
		t.Fatal("appareil accepté entré après le bannissement :", err)
	}
	for _, a := range []appareilTest{A, C} {
		var ban ErrBanni
		if _, err := b.recupAvec(t, h, aR, a); !errors.As(err, &ban) || ban.BanVue != r.Vue {
			t.Fatal("clé de récupération d'un compte bloqué :", err)
		}
	}
	for _, table := range []string{"sessions", "demandes_appareil"} {
		if n := lignes(t, b.db, `SELECT count(*) FROM `+table); n[0] != "0" {
			t.Fatal(table, n)
		}
	}
	b.effacerBans(t)
	if _, err := b.recupAvec(t, h, aR, A); !errors.Is(err, ErrIdentifiants) {
		t.Fatal("clé d'un compte effacé :", err)
	}
}

// Un échec du crochet des salons (première passe) arrête tout : le compte reste, rien n'est
// banni, l'action peut être refaite.
func TestBannirEchecSalons(t *testing.T) {
	b := nouveauBanc(t)
	h, j, _ := b.inscrire(t, "lea")
	b.s.fermerSalons = func([16]byte) (int, error) { return 0, errors.New("disque") }
	if _, err := b.s.Bannir(h, 10); err == nil {
		t.Fatal("bannissement sans fermer les salons")
	}
	if n := lignes(t, b.db, `SELECT count(*) FROM bannis`); n[0] != "0" {
		t.Fatal(n)
	}
	if _, err := b.s.Session(j); err != nil {
		t.Fatal("compte touché :", err)
	}
	b.s.fermerSalons = func([16]byte) (int, error) { return 0, nil }
	b.ban(t, h, 10)
}

// Le bannissement survit à tout : suppression d'un autre compte, passe quotidienne (inactifs,
// sessions échues), des années plus tard ; il n'a pas d'échéance.
func TestBannissementDefinitif(t *testing.T) {
	b := nouveauBanc(t)
	h := b.compte(t, 1)
	r := b.ban(t, b.compte(t, 2), 4)
	o, _ := b.connecter(h)
	b.s.rendreRecente(b.session(t, o.Jeton), nil)
	if _, err := b.s.Supprimer(b.session(t, o.Jeton)); err != nil {
		t.Fatal(err)
	}
	b.clk.Add(10 * 366 * 24 * time.Hour)
	if _, err := b.s.Effacer(b.clk.Now()); err != nil {
		t.Fatal(err)
	}
	r.Vue.Efface = ""
	l, tot, err := b.s.ListeBans(0)
	if err != nil || tot != 1 || len(l) != 1 || l[0] != r.Vue {
		t.Fatal(l, tot, err)
	}
	if n := lignes(t, b.db, `SELECT count(*) FROM bannis_passkeys`); n[0] != "1" {
		t.Fatal(n)
	}
	// Le pseudo exact du banni reste indisponible, à l'inscription comme pour un invité de salon ;
	// en majuscules aussi (même pseudo, autre casse : décision du propriétaire du 2 décembre).
	if libre, err := b.s.pseudoLibre([]byte(lettres(2)), []byte(lettres(2))); err != nil || libre {
		t.Fatal(libre, err)
	}
	if libre, err := b.s.pseudoLibre([]byte(lettres(2)), []byte(strings.ToUpper(lettres(2)))); err != nil || libre {
		t.Fatal(libre, err)
	}
}

// Inscription et ajout d'une passkey : une passkey dont l'identifiant est banni est refusée
// (ErrRequete, la même réponse qu'une passkey déjà connue). Le pseudo exact du banni aussi
// (ErrPseudoPris, « pas disponible »), à l'inscription comme au changement de pseudo ; ses sosies
// sont libres (D42-61).
func TestPasskeyEtPseudoExactBannisRefuses(t *testing.T) {
	b := nouveauBanc(t)
	h, _, _ := b.inscrire(t, "lea")
	creds := b.credsDe(t, h)
	b.ban(t, h, 3)
	b.effacerBans(t)
	// Inscription (creerCompteTx, la transaction d'InscriptionFin) avec la passkey bannie.
	pk := passkeyTest()
	pk.CredID = creds[0]
	var h2 [16]byte
	h2[0] = 2
	err := b.s.tx(func(tx *sql.Tx) error {
		_, err := b.s.creerCompteTx(tx, h2, nouveauCompteTest("zoe"), pk, OptionsSession{}, b.clk.Now())
		return err
	})
	if !errors.Is(err, ErrRequete) {
		t.Fatal("inscription avec une passkey bannie :", err)
	}
	// Ajout d'une passkey (insererPasskeyTx, la transaction de PasskeysFin) à un autre compte.
	h3, j3, _ := b.inscrire(t, "zoe")
	err = b.s.tx(func(tx *sql.Tx) error { return insererPasskeyTx(tx, h3, pk, b.clk.Now()) })
	if !errors.Is(err, ErrRequete) {
		t.Fatal("ajout d'une passkey bannie :", err)
	}
	if err := b.s.tx(func(tx *sql.Tx) error { return insererPasskeyTx(tx, h3, passkeyTest(), b.clk.Now()) }); err != nil {
		t.Fatal("ajout d'une autre passkey refusé :", err)
	}
	// Inscription avec le pseudo exact banni : refusée.
	err = b.s.tx(func(tx *sql.Tx) error {
		_, err := b.s.creerCompteTx(tx, h2, nouveauCompteTest("lea"), passkeyTest(), OptionsSession{}, b.clk.Now())
		return err
	})
	if !errors.Is(err, ErrPseudoPris) {
		t.Fatal("inscription avec le pseudo exact d'un banni :", err)
	}
	// Changement vers le pseudo exact banni : refusé ; vérification : pas libre.
	if libre, err := b.s.PseudoVerifier(b.session(t, j3), []byte("lea"), []byte("lea")); err != nil || libre {
		t.Fatal(libre, err)
	}
	if err := b.s.ChangerPseudo(b.session(t, j3), []byte("lea"), []byte("lea")); !errors.Is(err, ErrPseudoPris) {
		t.Fatal("changement vers le pseudo exact d'un banni :", err)
	}
	// Vers le même pseudo dans une autre casse : refusé ; vers un autre sosie (« le_a ») : permis.
	if err := b.s.ChangerPseudo(b.session(t, j3), []byte("lea"), []byte("Lea")); !errors.Is(err, ErrPseudoPris) {
		t.Fatal("changement vers le pseudo banni, autre casse :", err)
	}
	// « - » : plus jamais choisi (D42-159).
	if err := b.s.ChangerPseudo(b.session(t, j3), []byte("lea"), []byte("le-a")); !errors.Is(err, ErrRequete) {
		t.Fatal("changement vers un pseudo avec un tiret :", err)
	}
	if err := b.s.ChangerPseudo(b.session(t, j3), []byte("lea"), []byte("le_a")); err != nil {
		t.Fatal("changement vers un sosie du pseudo banni :", err)
	}
	b.clk.Add(time.Duration(2*jourS) * time.Second) // après les corrections libres (décision n° 13)
	o3, err := b.connecter(h3)
	if err != nil {
		t.Fatal(err)
	}
	j3 = o3.Jeton
	if err := b.s.ChangerPseudo(b.session(t, j3), []byte("lea"), []byte("lea")); !errors.Is(err, ErrPseudoPris) {
		t.Fatal("même canon, pseudo exact banni :", err)
	}
	// Changement de casse vers le pseudo banni : refusé aussi.
	if err := b.s.ChangerPseudo(b.session(t, j3), []byte("lea"), []byte("LEA")); !errors.Is(err, ErrPseudoPris) {
		t.Fatal("changement de casse vers le pseudo banni :", err)
	}
	var px []byte
	b.db.QueryRow(`SELECT p_exact FROM comptes WHERE h=?`, h3[:]).Scan(&px)
	if want, _ := b.s.cles.EmpreinteExacte([]byte("Le_A")); !bytes.Equal(px, want[:]) {
		t.Fatal("p_exact non suivi, ou sensible à la casse")
	}
}

// Lever pendant le blocage (contestation acceptée, D42-167) : le compte est rendu tel quel, ses
// passkeys et sa clé de récupération l'ouvrent de nouveau, et rien ne l'efface ensuite.
func TestLeverPendantLeBlocage(t *testing.T) {
	b := nouveauBanc(t)
	p := b.brancherPaiement()
	h, j, _ := b.inscrire(t, "lea")
	q := p.nouveau()
	if err := b.s.LierPass(b.session(t, j), q); err != nil {
		t.Fatal(err)
	}
	r := b.ban(t, h, 5)
	b.clk.Add(BlocageJours * 24 * time.Hour)
	if avant, err := b.s.LeverBan(r.Vue.ID); err != nil || avant != r.Vue {
		t.Fatal(avant, err)
	}
	b.effacerBans(t)
	if _, err := b.recupAvec(t, h, alea32(), nouvelAppareil()); err != nil {
		t.Fatal("compte pas rendu :", err)
	}
	if _, err := b.s.Palier(h); err != nil {
		t.Fatal(err)
	}
	if ok, err := b.s.PassRattache(q); !ok || err != nil || p.revoques[q] != 0 {
		t.Fatal("offre perdue :", ok, err, p.revoques)
	}
	if n := lignes(t, b.db, `SELECT count(*) FROM bannis_passkeys`); n[0] != "0" {
		t.Fatal(n)
	}
}

// Lever après l'effacement : ligne et passkeys bannies effacées ; les passkeys redeviennent
// disponibles ; le compte effacé ne revient pas. Identifiant inconnu ou mal formé : refus.
func TestLever(t *testing.T) {
	b := nouveauBanc(t)
	h, _, _ := b.inscrire(t, "lea")
	creds := b.credsDe(t, h)
	r := b.ban(t, h, 5)
	b.effacerBans(t)
	r.Vue.Efface = ""
	avant, err := b.s.LeverBan(r.Vue.ID)
	if err != nil || avant != r.Vue {
		t.Fatal(avant, err)
	}
	for _, table := range []string{"bannis", "bannis_passkeys"} {
		if n := lignes(t, b.db, `SELECT count(*) FROM `+table); n[0] != "0" {
			t.Fatalf("%s : %v", table, n)
		}
	}
	if b.nComptes(t) != 0 {
		t.Fatal("compte rendu")
	}
	pk := passkeyTest()
	pk.CredID = creds[0]
	err = b.s.tx(func(tx *sql.Tx) error {
		_, err := b.s.creerCompteTx(tx, [16]byte{4}, nouveauCompteTest("lea"), pk, OptionsSession{}, b.clk.Now())
		return err
	})
	if err != nil {
		t.Fatal("passkey toujours refusée après la levée :", err)
	}
	if _, err := b.s.LeverBan(r.Vue.ID); !errors.Is(err, ErrEtape) {
		t.Fatal("deux fois :", err)
	}
	if _, err := b.s.LeverBan("B-12"); !errors.Is(err, ErrRequete) {
		t.Fatal(err)
	}
}

// Créateur d'un salon signalé (décision du propriétaire du 6 décembre, campagne d'essais,
// réponse finale sur ADMIN-3) : le tableau de bord n'apprend que l'existence du compte, ni son
// âge ni son ancienneté.
func TestVueCompteSansAnciennete(t *testing.T) {
	b := nouveauBanc(t)
	h, _, _ := b.inscrire(t, "lea")
	b.clk.Add(20 * 24 * time.Hour)
	v, err := b.s.VueCompte(h)
	if err != nil || v != (CompteVue{Existe: true}) {
		t.Fatal(v, err)
	}
	if j, _ := json.Marshal(v); string(j) != `{"existe":true}` {
		t.Fatal("vue du créateur :", string(j))
	}
	if v, err := b.s.VueCompte([16]byte{3}); err != nil || v.Existe {
		t.Fatal("compte inconnu :", v, err)
	}
}

// Garde-fou d'un jeton d'administration volé : 20 bannissements ou levées par heure au plus.
func TestVingtBannissementsParHeure(t *testing.T) {
	b := nouveauBanc(t)
	b.clk.Add(-10 * time.Minute) // 9 h 50 : la fenêtre change à 10 h
	var hs [21][16]byte
	for i := range hs {
		hs[i] = b.compte(t, i)
	}
	var ids []string
	for i := range 12 {
		ids = append(ids, b.ban(t, hs[i], 10).Vue.ID)
	}
	for _, id := range ids[:8] { // 12 bannissements + 8 levées = 20
		if _, err := b.s.LeverBan(id); err != nil {
			t.Fatal(err)
		}
	}
	var lim ErrLimit
	if _, err := b.s.Bannir(hs[20], 10); !errors.As(err, &lim) || lim.Retry <= 0 {
		t.Fatal("21e accepté :", err)
	}
	if _, err := b.s.LeverBan(ids[8]); !errors.As(err, &lim) {
		t.Fatal("levée au-delà de 20 par heure :", err)
	}
	b.clk.Add(11 * time.Minute)
	b.ban(t, hs[20], 10)
	if _, err := b.s.LeverBan(ids[8]); err != nil {
		t.Fatal("heure suivante :", err)
	}
}

// Liste : pages de 50, du plus récent au plus ancien, sans échéance ni filtre.
func TestListeBans(t *testing.T) {
	b := nouveauBanc(t)
	auj := b.aujourdhui()
	for i := range 53 {
		if _, err := b.db.Exec(`INSERT INTO bannis VALUES(?,?,10,0,NULL,NULL,0)`, alea8(), auj-int64(i)*jourS); err != nil {
			t.Fatal(err)
		}
	}
	for _, c := range []struct{ page, n int }{{0, 50}, {1, 3}, {2, 0}} {
		l, tot, err := b.s.ListeBans(c.page)
		if err != nil || len(l) != c.n || tot != 53 {
			t.Errorf("%+v : %d %d %v", c, len(l), tot, err)
		}
	}
	l, _, _ := b.s.ListeBans(0)
	if l[0].Debut != dateJour(auj) || l[1].Debut != dateJour(auj-jourS) {
		t.Fatal("ordre : du plus récent au plus ancien", l[0], l[1])
	}
	for _, p := range []int{-1, 100001} {
		if _, _, err := b.s.ListeBans(p); !errors.Is(err, ErrRequete) {
			t.Errorf("%d : %v", p, err)
		}
	}
}

// Identifiant montré : les 8 octets en base32 de Crockford, « B-XXXX-XXXX-XXXXX » ; relu
// exactement (minuscules acceptées), rien d'autre.
func TestIDBan(t *testing.T) {
	re := regexp.MustCompile(`^B-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{5}$`)
	for range 200 {
		var k [8]byte
		copy(k[:], alea8())
		s := idBan(k)
		if !re.MatchString(s) {
			t.Fatal(s)
		}
		if got, ok := lireIDBan(s); !ok || got != k {
			t.Fatal(s, got)
		}
		if got, ok := lireIDBan(strings.ToLower(s)); !ok || got != k {
			t.Fatal("minuscules :", s, got)
		}
	}
	for _, non := range []string{"", "B-", "B-0000-0000-0000", "B-0000-0000-000000", "X-0000-0000-00000", "B-0000-0000-0000U",
		"B00000000000000", "B-0000-0000-0000Z"} {
		if _, ok := lireIDBan(non); ok {
			t.Errorf("%q accepté", non)
		}
	}
}
