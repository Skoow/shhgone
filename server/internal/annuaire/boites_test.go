package annuaire

import (
	"bytes"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/binary"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/skoow/shhdrop/server/internal/compte"
)

// Boîte = SHA-256(« shhgone/v1/boite-demandes » ‖ s_boite)[:16] : section boites de
// engine/vectors/demande-v3.json.
func TestBoiteVecteurs(t *testing.T) {
	raw, err := os.ReadFile(filepath.Join("..", "..", "..", "engine", "vectors", "demande-v3.json"))
	if err != nil {
		t.Fatal(err)
	}
	var v struct {
		Boites []struct {
			Boite  string `json:"boite"`
			SBoite string `json:"s_boite"`
		} `json:"boites"`
	}
	if err := json.Unmarshal(raw, &v); err != nil || len(v.Boites) == 0 {
		t.Fatal(err)
	}
	for _, c := range v.Boites {
		if got := Boite([32]byte(unhex(t, c.SBoite))); !bytes.Equal(got[:], unhex(t, c.Boite)) {
			t.Errorf("%s : %x", c.SBoite, got)
		}
	}
}

func demande() []byte {
	d := make([]byte, compte.TailleDemande)
	rand.Read(d)
	return d
}

// boite : compte inscrit (entrée, un KeyPackage) ; rend son s_boite.
func (b *banc) boite(t testing.TB, p string) [32]byte {
	t.Helper()
	_, e, _ := b.inscrit(t, p, Introuvable, 1)
	return e.SBoite
}

func (b *banc) releve(t testing.TB, sb [32]byte) []Depot {
	t.Helper()
	d, err := b.a.Relever(Boite(sb), sb, nil)
	if err != nil {
		t.Fatal(err)
	}
	return d
}

// Relevé par curseur : 70 dépôts sur trois jours, laissés sans acquittement, rendus en trois lots
// (32, 32, 6), chacun après le dernier dépôt du lot précédent, dans l'ordre (jour, n), sans doublon.
func TestReleverCurseur(t *testing.T) {
	b := nouveauBanc(t)
	sb := b.boite(t, "lea")
	bx := Boite(sb)
	for n := range 70 {
		if _, err := b.db.Exec(`INSERT INTO demandes(boite, n, blob, jour) VALUES(?,?,?,?)`, bx[:], 1000-n, demande(), (20000+n%3)*jourS); err != nil {
			t.Fatal(err)
		}
	}
	var lots []int
	var vus []Depot
	var apres *Curseur
	for {
		d, err := b.a.Relever(bx, sb, apres)
		if err != nil {
			t.Fatal(err)
		}
		lots = append(lots, len(d))
		vus = append(vus, d...)
		if len(d) < LotDemandes {
			break
		}
		apres = &Curseur{d[len(d)-1].Jour, d[len(d)-1].N}
	}
	if len(lots) != 3 || lots[0] != 32 || lots[1] != 32 || lots[2] != 6 {
		t.Fatal(lots)
	}
	for i := 1; i < len(vus); i++ {
		a, c := vus[i-1], vus[i]
		if a.Jour > c.Jour || a.Jour == c.Jour && a.N >= c.N {
			t.Fatalf("%d : (%d, %d) puis (%d, %d)", i, a.Jour, a.N, c.Jour, c.N)
		}
	}
	if d := b.releve(t, sb); len(d) != LotDemandes || d[0].N != vus[0].N {
		t.Fatal("sans curseur : premier lot attendu")
	}
}

// Corps de 16 384 octets exactement ; sinon refusé sans dépenser le jeton.
func TestDepotTailleFixe(t *testing.T) {
	b := nouveauBanc(t)
	sb := b.boite(t, "lea")
	j := b.jetonsDe(t, b.compte(t, "moi"), Demande, 1)[0]
	for _, n := range []int{0, 1, compte.TailleDemande - 1, compte.TailleDemande + 1} {
		if err := b.a.Deposer(Boite(sb), make([]byte, n), j); !errors.Is(err, ErrRequete) {
			t.Errorf("%d octets : %v", n, err)
		}
	}
	d := demande()
	if err := b.a.Deposer(Boite(sb), d, j); err != nil {
		t.Fatal(err)
	}
	if r := b.releve(t, sb); len(r) != 1 || !bytes.Equal(r[0].Blob, d) {
		t.Fatal(len(r))
	}
}

// Chaque dépôt relevé porte le jour de son dépôt (jours depuis 1970 UTC, un jour et non une heure),
// pas celui du relevé : 10 jours plus tard, le même jour revient.
func TestReleveJourDuDepot(t *testing.T) {
	b := nouveauBanc(t)
	sb := b.boite(t, "lea")
	j := b.jetonsDe(t, b.compte(t, "moi"), Demande, 1)[0]
	b.clk.Add(13*time.Hour + 17*time.Minute)
	jour := uint32(b.clk.Now().Unix() / 86400)
	if err := b.a.Deposer(Boite(sb), demande(), j); err != nil {
		t.Fatal(err)
	}
	b.clk.Add(10 * 24 * time.Hour)
	if r := b.releve(t, sb); len(r) != 1 || r[0].Jour != jour {
		t.Fatalf("%+v, attendu le jour %d", r, jour)
	}
}

// Sans jeton, jeton de recherche, jeton déjà dépensé : refusé, rien n'est gardé. Boîte inconnue :
// jeton dépensé, même réponse qu'une boîte connue, rien n'est gardé.
func TestDepotSansJetonRefuse(t *testing.T) {
	b := nouveauBanc(t)
	sb := b.boite(t, "lea")
	moi := b.compte(t, "moi")
	jr := b.jetonsDe(t, moi, Recherche, 1)[0]
	jd := b.jetonsDe(t, moi, Demande, 2)
	for nom, j := range map[string][]byte{"sans": nil, "recherche": jr} {
		if err := b.a.Deposer(Boite(sb), demande(), j); !errors.Is(err, ErrJeton) {
			t.Errorf("%s : %v", nom, err)
		}
	}
	var inconnue [16]byte
	rand.Read(inconnue[:])
	if err := b.a.Deposer(inconnue, demande(), jd[0]); err != nil {
		t.Fatal(err)
	}
	if err := b.a.Deposer(Boite(sb), demande(), jd[0]); !errors.Is(err, ErrJeton) {
		t.Error("rejoué :", err)
	}
	if n := b.compter(t, `SELECT count(*) FROM demandes`); n != 0 {
		t.Fatalf("%d demandes gardées", n)
	}
	if err := b.a.Deposer(Boite(sb), demande(), jd[1]); err != nil || len(b.releve(t, sb)) != 1 {
		t.Fatal(err)
	}
}

// DemandesParBoite au plus : au-delà, le dépôt est perdu sans le dire (jeton dépensé).
func TestDepotPlafond(t *testing.T) {
	b := nouveauBanc(t)
	sb := b.boite(t, "lea")
	bx := Boite(sb)
	for n := range compte.DemandesParBoite {
		if _, err := b.db.Exec(`INSERT INTO demandes(boite, n, blob, jour) VALUES(?,?,?,0)`, bx[:], n, demande()); err != nil {
			t.Fatal(err)
		}
	}
	j := b.jetonsDe(t, b.compte(t, "moi"), Demande, 1)[0]
	if err := b.a.Deposer(bx, demande(), j); err != nil {
		t.Fatal(err)
	}
	if n := b.compter(t, `SELECT count(*) FROM demandes`); n != compte.DemandesParBoite {
		t.Fatalf("%d demandes", n)
	}
}

// Relevé et effacement : seulement avec le s_boite de la boîte ; un autre, ou la boîte d'un
// autre, est refusé (ErrPreuve) sans rien lire ni effacer.
func TestReleveSansSecretRefusee(t *testing.T) {
	b := nouveauBanc(t)
	sa, sz := b.boite(t, "lea"), b.boite(t, "zoe")
	j := b.jetonsDe(t, b.compte(t, "moi"), Demande, 1)[0]
	if err := b.a.Deposer(Boite(sa), demande(), j); err != nil {
		t.Fatal(err)
	}
	n := b.releve(t, sa)[0].N
	var faux [32]byte
	rand.Read(faux[:])
	for nom, c := range map[string]struct {
		boite [16]byte
		s     [32]byte
	}{"secret faux": {Boite(sa), faux}, "autre boîte": {Boite(sa), sz}, "chemin d'une autre": {Boite(sz), sa}} {
		if d, err := b.a.Relever(c.boite, c.s, nil); !errors.Is(err, ErrPreuve) || d != nil {
			t.Errorf("%s : relevé %v", nom, err)
		}
		if err := b.a.Acquitter(c.boite, c.s, []int64{n}); !errors.Is(err, ErrPreuve) {
			t.Errorf("%s : effacement %v", nom, err)
		}
	}
	// Titulaire de l'autre boîte, avec le numéro du dépôt : rien n'est effacé ailleurs que chez lui.
	if err := b.a.Acquitter(Boite(sz), sz, []int64{n}); err != nil {
		t.Fatal(err)
	}
	if len(b.releve(t, sa)) != 1 || len(b.releve(t, sz)) != 0 {
		t.Fatal("demande effacée ou montrée ailleurs")
	}
}

// Effacement des dépôts nommés seulement ; un numéro inconnu ne fait rien ; 1 à LotDemandes.
func TestAckEfface(t *testing.T) {
	b := nouveauBanc(t)
	sb := b.boite(t, "lea")
	for _, j := range b.jetonsDe(t, b.compte(t, "moi"), Demande, 3) {
		if err := b.a.Deposer(Boite(sb), demande(), j); err != nil {
			t.Fatal(err)
		}
	}
	r := b.releve(t, sb)
	if len(r) != 3 {
		t.Fatal(len(r))
	}
	if err := b.a.Acquitter(Boite(sb), sb, []int64{r[0].N, r[2].N, r[0].N ^ 1}); err != nil {
		t.Fatal(err)
	}
	if got := b.releve(t, sb); len(got) != 1 || got[0].N != r[1].N || !bytes.Equal(got[0].Blob, r[1].Blob) {
		t.Fatal(got)
	}
	for _, ns := range [][]int64{nil, make([]int64, LotDemandes+1)} {
		if err := b.a.Acquitter(Boite(sb), sb, ns); !errors.Is(err, ErrRequete) {
			t.Errorf("%d numéros : %v", len(ns), err)
		}
	}
}

// Relevé par lots de LotDemandes, du plus ancien jour au plus récent.
func TestReleveParLots(t *testing.T) {
	b := nouveauBanc(t)
	sb := b.boite(t, "lea")
	bx := Boite(sb)
	for n := range LotDemandes + 8 {
		if _, err := b.db.Exec(`INSERT INTO demandes(boite, n, blob, jour) VALUES(?,?,?,?)`, bx[:], n, demande(),
			int64(LotDemandes+8-n)*86400); err != nil {
			t.Fatal(err)
		}
	}
	r := b.releve(t, sb)
	if len(r) != LotDemandes || r[0].N != LotDemandes+7 {
		t.Fatal(len(r), r[0].N)
	}
	ns := make([]int64, len(r))
	for i, d := range r {
		ns[i] = d.N
	}
	if err := b.a.Acquitter(bx, sb, ns); err != nil || len(b.releve(t, sb)) != 8 {
		t.Fatal(err)
	}
}

// La purge et le relevé ne lisent pas les dépôts pour les trier ou les choisir : index
// demandes_jour pour la purge (et annuaire_depenses_jour pour celle des jetons), ordre de la clé primaire pour le relevé (aucun tri).
func TestDemandesIndex(t *testing.T) {
	b := nouveauBanc(t)
	for q, attendu := range map[string]string{
		`DELETE FROM demandes WHERE jour<=0`: "SEARCH demandes USING INDEX demandes_jour (jour<?)",
		sqlDepensesEchues:                    "SEARCH annuaire_depenses USING COVERING INDEX annuaire_depenses_jour (jour<?)",
		sqlReleve:                            "SEARCH demandes USING PRIMARY KEY (boite=?",
	} {
		rows, err := b.db.Query(`EXPLAIN QUERY PLAN `+q, make([]any, strings.Count(q, "?"))...)
		if err != nil {
			t.Fatal(err)
		}
		var plan []string
		for rows.Next() {
			var id, parent, x int
			var d string
			if err := rows.Scan(&id, &parent, &x, &d); err != nil {
				t.Fatal(err)
			}
			plan = append(plan, d)
		}
		rows.Close()
		if p := strings.Join(plan, " ; "); !strings.Contains(p, attendu) || strings.Contains(p, "TEMP B-TREE") {
			t.Errorf("%s : %s", q, p)
		}
	}
}

// Purge quotidienne du compte (janitor.Comptes) : un dépôt vit 30 jours.
func TestPurge30Jours(t *testing.T) {
	b := nouveauBanc(t)
	sb := b.boite(t, "lea")
	j := b.jetonsDe(t, b.compte(t, "moi"), Demande, 1)[0]
	if err := b.a.Deposer(Boite(sb), demande(), j); err != nil {
		t.Fatal(err)
	}
	b.clk.Add(29 * 24 * time.Hour)
	if _, err := b.c.Effacer(b.clk.Now()); err != nil || len(b.releve(t, sb)) != 1 {
		t.Fatal("effacé avant 30 jours", err)
	}
	b.clk.Add(24 * time.Hour)
	if _, err := b.c.Effacer(b.clk.Now()); err != nil || len(b.releve(t, sb)) != 0 {
		t.Fatal("gardé après 30 jours", err)
	}
}

// Le serveur garde le dépôt tel quel avec sa boîte et son jour, rien d'autre ; jamais s_boite.
// Les dépôts suivent la boîte du compte (nouvelle boîte) et partent avec son entrée.
func TestServeurNeLitPasLeContenu(t *testing.T) {
	b := nouveauBanc(t)
	h, e, _ := b.inscrit(t, "lea", Trouvable, 1)
	j := b.jetonsDe(t, b.compte(t, "moi"), Demande, 1)[0]
	d := demande()
	if err := b.a.Deposer(Boite(e.SBoite), d, j); err != nil {
		t.Fatal(err)
	}
	var cols []string
	rows, err := b.db.Query(`SELECT name || ':' || type FROM pragma_table_info('demandes') ORDER BY cid`)
	if err != nil {
		t.Fatal(err)
	}
	for rows.Next() {
		var s string
		if err := rows.Scan(&s); err != nil {
			t.Fatal(err)
		}
		cols = append(cols, s)
	}
	rows.Close()
	if got := strings.Join(cols, ","); got != "boite:BLOB,n:INTEGER,jour:INTEGER,blob:BLOB" {
		t.Fatal(got)
	}
	var blob, ligne []byte
	var jour int64
	if err := b.db.QueryRow(`SELECT blob, jour FROM demandes`).Scan(&blob, &jour); err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(blob, d) || jour != b.clk.Now().Unix()/86400*86400 {
		t.Fatal("dépôt changé ou jour faux")
	}
	if err := b.db.QueryRow(`SELECT h || ik || cle_demandes || cert_cle || boite || jour_cle FROM annuaire WHERE h=?`, h[:]).
		Scan(&ligne); err != nil || bytes.Contains(ligne, e.SBoite[:]) {
		t.Fatal("s_boite gardé", err)
	}
	e2 := nouvelleIdentite().ecriture("lea", Trouvable)
	if _, err := b.a.EcrireEntree(b.courante(h), e2); err != nil || len(b.releve(t, e2.SBoite)) != 1 || len(b.releve(t, e.SBoite)) != 0 {
		t.Fatal("dépôt resté sur l'ancienne boîte", err)
	}
	if err := b.a.EffacerEntree(b.courante(h)); err != nil || b.compter(t, `SELECT count(*) FROM demandes`) != 0 {
		t.Fatal("dépôt resté après l'entrée", err)
	}
}

// Clés de jetons signées par la clé de l'annuaire : « shhgone/v1/cle-jetons » ‖ sorte ‖ jour
// (u32 BE, jours depuis 1970) ‖ spki.
func TestClesJetonsSignees(t *testing.T) {
	b := nouveauBanc(t)
	cl, err := b.a.Cles(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	pub := b.a.Cle()
	for _, c := range cl {
		m := append([]byte(EtiquetteCleJetons), byte(c.Sorte))
		m = append(binary.BigEndian.AppendUint32(m, uint32(c.Jour/86400)), c.SPKI...)
		if !ed25519.Verify(pub[:], m, c.Sig) {
			t.Errorf("jour %d, sorte %d : signature fausse", c.Jour, c.Sorte)
		}
	}
}

// Aucune étiquette signée ou hachée de l'annuaire n'est le préfixe d'une autre.
func TestEtiquettesSansPrefixe(t *testing.T) {
	e := []string{EtiquetteAnnuaire, EtiquetteCleDemandes, EtiquetteBoite, EtiquetteCleJetons}
	for i, a := range e {
		for j, b := range e {
			if i != j && strings.HasPrefix(b, a) {
				t.Errorf("%q préfixe de %q", a, b)
			}
		}
	}
}

// BenchmarkDepot : un dépôt (jeton vérifié et dépensé, demande écrite) dans une boîte connue.
func BenchmarkDepot(bm *testing.B) {
	b := nouveauBanc(bm)
	bx := Boite(b.boite(bm, "lea"))
	var j [][]byte
	for k := 0; k < bm.N; k += 20 {
		j = append(j, b.jetonsDe(bm, b.compte(bm, nom("dep", k)), Demande, 20)...)
	}
	d := demande()
	bm.ResetTimer()
	for i := range bm.N {
		if i%compte.DemandesParBoite == 0 {
			bm.StopTimer()
			if _, err := b.db.Exec(`DELETE FROM demandes`); err != nil {
				bm.Fatal(err)
			}
			bm.StartTimer()
		}
		if err := b.a.Deposer(bx, d, j[i]); err != nil {
			bm.Fatal(err)
		}
	}
}

// BenchmarkReleve : relevé d'un lot plein (LotDemandes dépôts de 16 Kio).
func BenchmarkReleve(bm *testing.B) {
	b := nouveauBanc(bm)
	sb := b.boite(bm, "lea")
	bx := Boite(sb)
	for n := range LotDemandes {
		if _, err := b.db.Exec(`INSERT INTO demandes(boite, n, blob, jour) VALUES(?,?,?,0)`, bx[:], n, demande()); err != nil {
			bm.Fatal(err)
		}
	}
	bm.ResetTimer()
	for range bm.N {
		if d, err := b.a.Relever(bx, sb, nil); err != nil || len(d) != LotDemandes {
			bm.Fatal(err)
		}
	}
}

// BenchmarkReleveSuite : second lot plein, après le curseur du premier (2 × LotDemandes dépôts).
func BenchmarkReleveSuite(bm *testing.B) {
	b := nouveauBanc(bm)
	sb := b.boite(bm, "lea")
	bx := Boite(sb)
	for n := range 2 * LotDemandes {
		if _, err := b.db.Exec(`INSERT INTO demandes(boite, n, blob, jour) VALUES(?,?,?,0)`, bx[:], n, demande()); err != nil {
			bm.Fatal(err)
		}
	}
	c := &Curseur{0, LotDemandes - 1}
	bm.ResetTimer()
	for range bm.N {
		if d, err := b.a.Relever(bx, sb, c); err != nil || len(d) != LotDemandes || d[0].N != LotDemandes {
			bm.Fatal(err)
		}
	}
}

// BenchmarkCles : les clés de jetons publiées, signées (GET /api/directory/token-keys).
func BenchmarkCles(bm *testing.B) {
	b := nouveauBanc(bm)
	if _, err := b.a.Cles(bm.Context()); err != nil {
		bm.Fatal(err)
	}
	bm.ResetTimer()
	for range bm.N {
		if _, err := b.a.Cles(bm.Context()); err != nil {
			bm.Fatal(err)
		}
	}
}

// BenchmarkAcquitter : effacement d'un lot plein (LotDemandes dépôts de 16 Kio).
func BenchmarkAcquitter(bm *testing.B) {
	b := nouveauBanc(bm)
	sb := b.boite(bm, "lea")
	bx := Boite(sb)
	d := demande()
	ns := make([]int64, LotDemandes)
	for i := range ns {
		ns[i] = int64(i)
	}
	bm.ResetTimer()
	for range bm.N {
		bm.StopTimer()
		for _, n := range ns {
			if _, err := b.db.Exec(`INSERT INTO demandes(boite, n, blob, jour) VALUES(?,?,?,0)`, bx[:], n, d); err != nil {
				bm.Fatal(err)
			}
		}
		bm.StartTimer()
		if err := b.a.Acquitter(bx, sb, ns); err != nil {
			bm.Fatal(err)
		}
	}
}

// DepenserJeton (boîtes de conversation, étape 2) : un jeton de la sorte demandée, une fois.
func TestDepenserJeton(t *testing.T) {
	b := nouveauBanc(t)
	moi := b.compte(t, "moi")
	jd := b.jetonsDe(t, moi, Demande, 1)[0]
	jr := b.jetonsDe(t, moi, Recherche, 1)[0]
	if err := b.a.DepenserJeton(Demande, jr); !errors.Is(err, ErrJeton) {
		t.Fatal("recherche :", err)
	}
	if err := b.a.DepenserJeton(Demande, jd); err != nil {
		t.Fatal(err)
	}
	if err := b.a.DepenserJeton(Demande, jd); !errors.Is(err, ErrJeton) {
		t.Fatal("rejoué :", err)
	}
}

// Jetons dépensés : ceux d'avant la veille partent par lots, par l'index du jour ; ceux de la veille restent.
func TestPurgerJetons(t *testing.T) {
	b := nouveauBanc(t)
	jour := b.clk.Now().Unix() / jourS * jourS
	for _, x := range []struct{ jour, n int64 }{{jour - 2*jourS, purgeLot + 1}, {jour - jourS, 3}, {jour, 2}} {
		if _, err := b.db.Exec(`WITH RECURSIVE x(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM x WHERE i<?)
			INSERT INTO annuaire_depenses SELECT randomblob(32), ? FROM x`, x.n, x.jour); err != nil {
			t.Fatal(err)
		}
	}
	if err := b.a.Purger(); err != nil {
		t.Fatal(err)
	}
	if n := b.compter(t, `SELECT count(*) FROM annuaire_depenses`); n != 5 {
		t.Fatal(n)
	}
}

// Jour nouveau, 200 000 jetons dépensés l'avant-veille à effacer et autant la veille à garder : premier jeton
// dépensé par une demande, et passage du janitor.
func BenchmarkJetonsNouveauJour(bm *testing.B) {
	for nom, f := range map[string]func(b *banc, jeton []byte) error{
		"demande": func(b *banc, j []byte) error { _, err := b.a.OuvrirFenetre(j); return err },
		"janitor": func(b *banc, _ []byte) error { return b.a.Purger() },
	} {
		bm.Run(nom, func(bm *testing.B) {
			for range bm.N {
				bm.StopTimer()
				b := nouveauBanc(bm)
				j := b.jetonsDe(bm, b.compte(bm, "moi"), Recherche, 1)[0]
				jour := b.clk.Now().Unix()/jourS*jourS + jourS
				for _, d := range []int64{2, 1} {
					if _, err := b.db.Exec(`WITH RECURSIVE x(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM x WHERE i<200000)
						INSERT INTO annuaire_depenses SELECT randomblob(32), ? FROM x`, jour-d*jourS); err != nil {
						bm.Fatal(err)
					}
				}
				b.clk.Add(24 * time.Hour)
				bm.StartTimer()
				if err := f(b, j); err != nil {
					bm.Fatal(err)
				}
			}
		})
	}
}

// Écriture ratée : le jeton n'est pas dépensé et resservira.
func TestJetonRenduSiEcritureRatee(t *testing.T) {
	b := nouveauBanc(t)
	_, e, k := b.inscrit(t, "lea", Trouvable, 2)
	bx := Boite(e.SBoite)
	j := b.jetonsDe(t, b.compte(t, "moi"), Demande, 2)
	for i, x := range []struct {
		table string
		f     func(jeton []byte) error
	}{
		{"demandes", func(j []byte) error { return b.a.Deposer(bx, demande(), j) }},
		{"kp_pris", func(j []byte) error {
			f, err := b.parQR(bx, j)
			if err == nil && !bytes.Equal(f.KP, k[0]) {
				t.Error("KeyPackage perdu")
			}
			return err
		}},
	} {
		if _, err := b.db.Exec(`CREATE TRIGGER panne BEFORE INSERT ON ` + x.table + ` BEGIN SELECT RAISE(ABORT, 'panne'); END`); err != nil {
			t.Fatal(err)
		}
		if err := x.f(j[i]); err == nil || errors.Is(err, ErrJeton) {
			t.Fatal(x.table, err)
		}
		if _, err := b.db.Exec(`DROP TRIGGER panne`); err != nil {
			t.Fatal(err)
		}
		if err := x.f(j[i]); err != nil {
			t.Error(x.table, ": jeton perdu :", err)
		}
		if err := x.f(j[i]); !errors.Is(err, ErrJeton) {
			t.Error(x.table, ": rejoué :", err)
		}
	}
}
