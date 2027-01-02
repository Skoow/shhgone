package compte

import (
	"bytes"
	"database/sql"
	"encoding/hex"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"
)

// Suppression du compte et effacements.

// Suppression : lignes du compte, de ses passkeys, de ses sessions et de son bannissement,
// coffres, v_r, Env_r, enveloppes, clés publiques et pseudo effacés (fichier et WAL, base encore
// ouverte) ; pseudo gardé 30 jours.
func TestSuppressionEfface(t *testing.T) {
	b := nouveauBanc(t)
	_, jLeo, _ := b.inscrire(t, "leo")
	h, j, _ := b.inscrire(t, "lea")
	var vr, envr, pe, bp, bv, cred, pub, env []byte
	if err := errors.Join(
		b.db.QueryRow(`SELECT v_r, env_r, p_exact, blob_profil, blob_prive FROM comptes WHERE h=?`, h[:]).Scan(
			&vr, &envr, &pe, &bp, &bv),
		b.db.QueryRow(`SELECT cred_id, cle_pub FROM passkeys WHERE h=?`, h[:]).Scan(&cred, &pub)); err != nil {
		t.Fatal(err)
	}
	if err := b.db.QueryRow(`SELECT env FROM enveloppes WHERE cred_id=?`, cred).Scan(&env); err != nil {
		t.Fatal(err)
	}
	// Entrée d'annuaire, KeyPackage et demande de contact : partent avec le compte.
	boite, kp := alea32(), bytes.Repeat([]byte{0xd7}, KPTailleMin)
	if _, err := b.db.Exec(`INSERT INTO annuaire(id, h, ik, cle_demandes, cert_cle, boite, jour_cle) VALUES(?1,?1,?2,?3,?4,?5,0);
		INSERT INTO kp(id, n, kp, dernier_recours) VALUES(?1, 0, ?6, 1);
		INSERT INTO demandes(boite, n, jour, blob) VALUES(?5, 1, 0, ?7)`, h[:], make([]byte, 32), make([]byte, 1216), make([]byte, 64),
		boite[:16], kp, make([]byte, TailleDemande)); err != nil {
		t.Fatal(err)
	}
	b.clk.Add(5 * time.Minute)
	if err := b.s.Supprimer(b.session(t, j)); !errors.Is(err, ErrRecent) {
		t.Fatal("non récente :", err)
	}
	b.s.rendreRecente(b.session(t, j), nil)
	if err := b.s.Supprimer(b.session(t, j)); err != nil {
		t.Fatal(err)
	}
	// Base encore ouverte : la fermeture viderait le WAL d'elle-même.
	f := b.fichiers(t)
	for nom, v := range map[string][]byte{"h": h[:], "v_r": vr, "env_r": envr, "cred_id": cred,
		"cle_pub": pub, "env": env, "blob_profil": bp[45:1045], "blob_prive": bv[45:1045], "boite": boite[:16], "kp": kp[:64]} {
		if bytes.Contains(f, v) {
			t.Errorf("%s encore dans les fichiers", nom)
		}
	}
	if st, err := os.Stat(b.chemin + "-wal"); err == nil && st.Size() != 0 {
		t.Errorf("WAL de %d octets", st.Size())
	}
	// Aucune ligne du compte dans aucune table (celles qui ont une colonne h, et les tables qui en
	// dépendent : enveloppes par la passkey, demandes par la boîte).
	for _, table := range lignes(t, b.db, `SELECT name FROM sqlite_schema WHERE type='table'`) {
		var k int
		var err error
		switch {
		case slices.Contains(lignes(t, b.db, `SELECT name FROM pragma_table_info('`+table+`')`), "h"):
			err = b.db.QueryRow(`SELECT count(*) FROM `+table+` WHERE h=?`, h[:]).Scan(&k)
		case table == "kp" || table == "kp_pris":
			err = b.db.QueryRow(`SELECT count(*) FROM `+table+` WHERE id=?`, h[:]).Scan(&k)
		case table == "enveloppes":
			err = b.db.QueryRow(`SELECT count(*) FROM enveloppes WHERE cred_id=?`, cred).Scan(&k)
		case table == "demandes" || table == "annuaire_liens":
			err = b.db.QueryRow(`SELECT count(*) FROM `+table+` WHERE boite=?`, boite[:16]).Scan(&k)
		}
		if err != nil {
			t.Fatal(table, err)
		}
		if k != 0 {
			t.Errorf("%s : %d lignes gardées", table, k)
		}
	}
	if b.nComptes(t) != 1 {
		t.Fatal("l'autre compte effacé")
	}
	b.exigerNote(t, h)
	if _, err := b.s.Session(j); !errors.Is(err, ErrSession) {
		t.Fatal(err)
	}
	// Pseudo gardé 30 jours (anti-usurpation), quelle que soit la casse, puis libre et oublié.
	for _, p := range []string{"lea", "Lea"} {
		if libre, err := b.s.PseudoVerifier(b.session(t, jLeo), []byte("lea"), []byte(p)); err != nil || libre {
			t.Fatal("pseudo libéré aussitôt :", p, err)
		}
	}
	b.clk.Add(PseudoGardeJours*24*time.Hour - time.Hour)
	if libre, _ := b.s.pseudoLibre([]byte("lea"), []byte("lea")); libre {
		t.Fatal("pseudo libéré avant 30 jours")
	}
	b.clk.Add(24 * time.Hour) // au jour près (la base ne garde que des jours) : 30 à 31 jours
	if libre, err := b.s.pseudoLibre([]byte("lea"), []byte("lea")); err != nil || !libre {
		t.Fatal("pseudo encore pris après 30 jours :", err)
	}
	if _, err := b.s.Effacer(b.clk.Now()); err != nil || lignes(t, b.db, `SELECT count(*) FROM pseudos_liberes`)[0] != "0" {
		t.Fatal("pseudo échu gardé :", err)
	}
	if bytes.Contains(b.fichiers(t), pe) {
		t.Error("empreinte du pseudo échu encore dans les fichiers")
	}
}

// Comptes sans connexion depuis 13 mois (vu_mois au mois : effacés au début du 14e mois, jamais
// avant 13 mois pleins), avec leurs passkeys ; sessions échues effacées.
func TestInactifs13Mois(t *testing.T) {
	b := nouveauBanc(t)
	h, _, _ := b.inscrire(t, "lea") // vu en novembre 2026
	h2, _, _ := b.inscrire(t, "leo")
	b.clk.Add(time.Date(2027, 12, 31, 23, 0, 0, 0, time.UTC).Sub(b.clk.Now()))
	// leo se connecte en décembre 2027 (vu_mois mis à jour par l'usage de la session).
	o, _ := b.connecter(h2)
	b.session(t, o.Jeton)
	if n, err := b.s.Effacer(b.clk.Now()); err != nil || n != 0 || b.nComptes(t) != 2 {
		t.Fatal("décembre 2027 :", n, err)
	}
	b.clk.Add(time.Hour)
	n, err := b.s.Effacer(b.clk.Now())
	if err != nil || n != 1 {
		t.Fatal("janvier 2028 :", n, err)
	}
	var x int
	for _, table := range []string{"comptes", "passkeys"} {
		if err := b.db.QueryRow(`SELECT 1 FROM `+table+` WHERE h=?`, h[:]).Scan(&x); !errors.Is(err, sql.ErrNoRows) {
			t.Fatal("inactif gardé :", table, err)
		}
	}
	if b.db.QueryRow(`SELECT 1 FROM comptes WHERE h=?`, h2[:]).Scan(&x) != nil {
		t.Fatal("actif effacé")
	}
	// Sessions échues (celles de 2026) effacées ; reste la session simple de décembre 2027.
	if ns := b.nSessions(t); ns != 1 {
		t.Fatal(ns, "sessions échues gardées")
	}
	b.exigerNote(t, h)
	if notes := b.notes(t); len(notes) != 1 {
		t.Fatal("file :", notes)
	}
}

// Effacer avance par lots : jamais plus de effacerLot lignes par transaction, et chaque pseudo d'inactif reste pris.
func TestEffacerParLots(t *testing.T) {
	b := nouveauBanc(t)
	const n = 2*effacerLot + 50
	vieux := moisDe(b.clk.Now().AddDate(-2, 0, 0))
	for range n {
		if _, err := b.db.Exec(`INSERT INTO comptes(rowid, h, p_exact, v_r, env_r, blob_profil, gen_profil, blob_prive, gen_prive, cree_jour, vu_mois)
			VALUES(random(), randomblob(16), randomblob(32), randomblob(32), zeroblob(60), zeroblob(4141), 1, zeroblob(4141), 1, ?1, ?1)`, vieux); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := b.db.Exec(`INSERT INTO sessions(t_v, h, cree_mois, expire_jour, site) SELECT randomblob(32), h, ?1, ?1, 0 FROM comptes LIMIT 1`, vieux); err != nil {
		t.Fatal(err)
	}
	restes := []int{n}
	crochetEffacer = func() { restes = append(restes, b.nComptes(t)) }
	t.Cleanup(func() { crochetEffacer = nil })
	if x, err := b.s.Effacer(b.clk.Now()); err != nil || x != n || b.nSessions(t) != 0 {
		t.Fatal(x, err)
	}
	for i := range len(restes) - 1 {
		if restes[i]-restes[i+1] > effacerLot {
			t.Fatal(restes)
		}
	}
	if len(restes) < 4 || restes[len(restes)-1] != 0 || lignes(t, b.db, `SELECT count(*) FROM pseudos_liberes`)[0] != strconv.Itoa(n) || len(b.notes(t)) != n {
		t.Fatal(restes)
	}
}

// File des comptes effacés (README §12.4) : un fichier vide, 0600, nommé par h, dans un dossier
// 0700 ; file impossible à écrire : rien n'est effacé, rien n'est noté, on peut réessayer.
func TestFileSupprimes(t *testing.T) {
	b := nouveauBanc(t)
	h, j, _ := b.inscrire(t, "lea")
	if err := os.WriteFile(b.s.supprimes, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := b.s.Supprimer(b.session(t, j)); err == nil || b.nComptes(t) != 1 {
		t.Fatal("effacé sans être noté :", err)
	}
	os.Remove(b.s.supprimes)
	if err := b.s.Supprimer(b.session(t, j)); err != nil || b.nComptes(t) != 0 {
		t.Fatal(err)
	}
	b.exigerNote(t, h)
	d, _ := os.Stat(b.s.supprimes)
	f, _ := os.Stat(filepath.Join(b.s.supprimes, hex.EncodeToString(h[:])))
	if d.Mode().Perm() != 0o700 || f.Mode().Perm() != 0o600 || f.Size() != 0 {
		t.Fatal(d.Mode(), f.Mode(), f.Size())
	}
	// Sans dossier configuré (tests, ligne de commande sans base) : rien n'est noté.
	h2, j2, _ := b.inscrire(t, "leo")
	b.s.supprimes = ""
	if err := b.s.Supprimer(b.session(t, j2)); err != nil {
		t.Fatal(err)
	}
	b.s.supprimes = filepath.Join(filepath.Dir(b.chemin), DossierSupprimes)
	if notes := b.notes(t); len(notes) != 1 || slices.Contains(notes, hex.EncodeToString(h2[:])) {
		t.Fatal(notes)
	}
}

func alea8() []byte { k := alea32(); return k[:8] }

// Pseudo changé : l'ancien reste pris 30 jours, même pour son ancien titulaire ; compte inactif effacé : pareil.
func TestPseudoLibereGarde(t *testing.T) {
	b := nouveauBanc(t)
	_, j, _ := b.inscrire(t, "lea")
	if err := b.s.ChangerPseudo(b.session(t, j), []byte("lou"), []byte("lou")); err != nil {
		t.Fatal(err)
	}
	if libre, err := b.s.pseudoLibre([]byte("lea"), []byte("lea")); err != nil || libre {
		t.Fatal("ancien pseudo libre aussitôt :", err)
	}
	// Sans la limite de l'année, c'est bien le nom qui est refusé.
	b.db.Exec(`UPDATE comptes SET pseudo_jour=0`)
	if err := b.s.ChangerPseudo(b.session(t, j), []byte("lea"), []byte("lea")); !errors.Is(err, ErrPseudoPris) {
		t.Fatal("ancien pseudo repris :", err)
	}
	b.clk.Add((PseudoGardeJours + 1) * 24 * time.Hour)
	if libre, err := b.s.pseudoLibre([]byte("lea"), []byte("lea")); err != nil || !libre {
		t.Fatal("ancien pseudo encore pris :", err)
	}
	b.clk.Add(time.Date(2028, 3, 1, 0, 0, 0, 0, time.UTC).Sub(b.clk.Now()))
	if n, err := b.s.Effacer(b.clk.Now()); err != nil || n != 1 {
		t.Fatal(n, err)
	}
	if libre, err := b.s.pseudoLibre([]byte("lou"), []byte("lou")); err != nil || libre {
		t.Fatal("pseudo d'un compte inactif libre aussitôt :", err)
	}
}

// Identité ajoutée échue : effacée à efface_jour, jamais avant, avec ses KeyPackages et ses demandes ; notée dans la
// file ; son pseudo pris tant qu'elle est là (inscription, changement de pseudo, quelle que soit la casse), puis
// gardé 30 jours.
func TestIdentiteEchue(t *testing.T) {
	b := nouveauBanc(t)
	_, j, _ := b.inscrire(t, "lea")
	r := alea32()
	id, autre := [16]byte(r[:16]), [16]byte(r[16:])
	px := func(p string) []byte {
		e, err := b.s.cles.EmpreinteExacte([]byte(p))
		if err != nil {
			t.Fatal(err)
		}
		return e[:]
	}
	fin := jourDe(b.clk.Now()) + 7*jourS
	insIdentite(t, b.db, id, px("velo"), 1, fin)
	insIdentite(t, b.db, autre, px("lou"), 0, fin+jourS)
	b.db.Exec(`UPDATE annuaire SET efface_jour=fin_jour`)
	pris := func(quand string) {
		t.Helper()
		for _, p := range []string{"velo", "Velo"} {
			if libre, err := b.s.pseudoLibre([]byte("velo"), []byte(p)); err != nil || libre {
				t.Fatal(quand, ": pseudo libre :", p, err)
			}
		}
	}
	pris("identité ouverte")
	if err := b.s.ChangerPseudo(b.session(t, j), []byte("velo"), []byte("velo")); !errors.Is(err, ErrPseudoPris) {
		t.Fatal("pseudo d'une identité repris par un compte :", err)
	}
	b.clk.Add(time.Unix(fin, 0).Sub(b.clk.Now()) - time.Second)
	if n, err := b.s.Effacer(b.clk.Now()); err != nil || n != 0 || len(b.notes(t)) != 0 ||
		lignes(t, b.db, `SELECT count(*) FROM annuaire`)[0] != "2" {
		t.Fatal("effacée avant sa fin :", n, err)
	}
	b.clk.Add(time.Second)
	if n, err := b.s.Effacer(b.clk.Now()); err != nil || n != 0 || b.nComptes(t) != 1 {
		t.Fatal(n, err)
	}
	if got := lignes(t, b.db, `SELECT (SELECT group_concat(hex(id)) FROM annuaire) || ' ' || (SELECT count(*) FROM kp) || ' ' ||
		(SELECT count(*) FROM kp_pris) || ' ' || (SELECT count(*) FROM demandes) || ' ' || (SELECT count(*) FROM annuaire_liens)`)[0]; got != strings.ToUpper(hex.EncodeToString(autre[:]))+" 1 1 1 1" {
		t.Fatal("après la fin :", got)
	}
	b.exigerNote(t, id)
	pris("identité effacée")
	b.clk.Add(PseudoGardeJours * 24 * time.Hour)
	pris("30 jours")
	b.clk.Add(24 * time.Hour)
	if libre, err := b.s.pseudoLibre([]byte("velo"), []byte("velo")); err != nil || !libre {
		t.Fatal("pseudo encore pris après 30 jours :", err)
	}
}
