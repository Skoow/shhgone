package salon

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"testing"
	"testing/synctest"
	"time"

	"github.com/skoow/shhdrop/server/internal/blob"
	"github.com/skoow/shhdrop/server/internal/share"
)

// Fin de vie, destruction, purge au démarrage.

// creerAncienneOption : salon de max membres créé avant D42-62 avec l'ancien réglage « Les
// participants peuvent détruire le salon » (members_can_destroy = 1 en base, comme une ligne
// d'avant ; Creer n'écrit plus que 0).
func (b *banc) creerAncienneOption(t *testing.T, max int) cles {
	t.Helper()
	c := b.creer(t, max)
	if r, err := b.db.Exec(`UPDATE salons SET members_can_destroy=1 WHERE manage_v=?`, share.Verifier(c.gestion)); err != nil {
		t.Fatal(err)
	} else if n, _ := r.RowsAffected(); n != 1 {
		t.Fatal("ligne du salon :", n)
	}
	return c
}

// lignes : nombre de lignes de la table pour ce salon (id pour salons, salon_id sinon).
func (b *banc) lignes(t *testing.T, table, id string) int {
	t.Helper()
	col := "salon_id"
	if table == "salons" {
		col = "id"
	}
	var n int
	if err := b.db.QueryRow(`SELECT count(*) FROM `+table+` WHERE `+col+`=?`, id).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

// convExiste : le fichier de conversation du salon id existe.
func (b *banc) convExiste(t *testing.T, id string) bool {
	t.Helper()
	_, err := os.Stat(filepath.Join(b.cfg.DossierConversations, id))
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		t.Fatal(err)
	}
	return err == nil
}

// finRecue : l a reçu exactement un 0x05 de raison r, en dernier, puis la fermeture 1000.
func finRecue(t *testing.T, nom string, l *fauxLien, r uint8) {
	t.Helper()
	attendreFin(t, l)
	e := l.enrs()
	if len(e) == 0 || e[len(e)-1].ty != 0x05 || !bytes.Equal(e[len(e)-1].corps, []byte{r}) || len(de(l, 0x05)) != 1 {
		t.Fatalf("%s : 0x05 raison %d attendu en dernier", nom, r)
	}
	if code := l.codeFerme(); code != CodeFin {
		t.Fatalf("%s : fermeture %d, attendu 1000", nom, code)
	}
}

// toutEfface : conversation, pièces (fichier et ligne), ligne du salon absentes ; jetons
// refusés ; index des pièces vide.
func (b *banc) toutEfface(t *testing.T, s *salon, pieces []string, jetons ...[32]byte) {
	t.Helper()
	if b.convExiste(t, s.id) {
		t.Error("conversation gardée")
	}
	for _, id := range pieces {
		if f, l := b.surDisque(t, id); f || l {
			t.Errorf("pièce gardée : fichier=%v ligne=%v", f, l)
		}
		if b.m.salonDePiece(id) != nil {
			t.Error("index de la pièce gardé")
		}
	}
	if n := b.lignes(t, "salons", s.id); n != 0 {
		t.Error("ligne du salon gardée")
	}
	for _, j := range jetons {
		if _, err := b.m.Membre(j[:]); !errors.Is(err, ErrNotFound) {
			t.Error("Membre après la fin :", err)
		}
	}
	if s.conv != nil {
		s.conv.mu.Lock()
		gardee := s.conv.aead != nil || s.conv.cle != [32]byte{}
		s.conv.mu.Unlock()
		if gardee {
			t.Error("clé de la conversation gardée")
		}
	}
}

// À l'échéance : 0x05 raison 1 chez tous, puis 1000 ; conversation, pièces et ligne effacées.
func TestExpiration(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		b := nouveauBanc(t, 200)
		c := b.creer(t, 4)
		e0, g := b.entrerMembre(t, c, true)
		ea, ma := b.entrerMembre(t, c, false)
		s := g.salon
		liee := b.pretePiece(t, g, 1, false)
		b.lier(t, g, 0, liee)
		enCours := b.creerPiece(t, ma, 1, false)
		l0, la := b.connecter(e0.Jeton, e0.Seq), b.connecter(ea.Jeton, ea.Seq)
		synctest.Wait()
		b.h.avancer(25 * time.Hour)
		b.m.Tick()
		finRecue(t, "créateur", l0, RaisonExpire)
		finRecue(t, "invité", la, RaisonExpire)
		b.toutEfface(t, s, []string{liee, enCours}, e0.Jeton, ea.Jeton)
	})
}

// Destruction par le créateur (S_gestion) : 0x05 raison 2 chez tous, tout effacé ; ensuite
// ErrNotFound (salon introuvable), comme un S_gestion inconnu.
func TestDetruireCreateur(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		b := nouveauBanc(t, 200)
		c := b.creer(t, 4)
		e0, g := b.entrerMembre(t, c, true)
		ea := b.entrer(t, c, false)
		s := g.salon
		p := b.pretePiece(t, g, 1, false)
		b.recevoir(t, g, trameD(0, 1))
		l0, la := b.connecter(e0.Jeton, e0.Seq), b.connecter(ea.Jeton, ea.Seq)
		synctest.Wait()
		if err := b.m.Detruire(aleatoire(), nil); !errors.Is(err, ErrNotFound) {
			t.Fatal("S_gestion inconnu :", err)
		}
		if err := b.m.Detruire(c.gestion, nil); err != nil {
			t.Fatal("Detruire :", err)
		}
		finRecue(t, "créateur", l0, RaisonDetruit)
		finRecue(t, "invité", la, RaisonDetruit)
		b.toutEfface(t, s, []string{p}, e0.Jeton, ea.Jeton)
		if err := b.m.Detruire(c.gestion, nil); !errors.Is(err, ErrNotFound) {
			t.Fatal("deuxième destruction :", err)
		}
		if _, err := b.m.Meta(c.acces); !errors.Is(err, ErrNotFound) {
			t.Fatal("Meta :", err)
		}
	})
}

// Jeton de membre : jamais (D42-62), même pour un salon créé avec l'ancien réglage
// members_can_destroy : ErrForbidden, rien changé ; exclu : ErrExcluded ; inconnu :
// ErrNotFound ; ni S_gestion ni jeton : ErrForbidden. Le créateur, lui, détruit toujours.
func TestDetruireMembreJamais(t *testing.T) {
	b := nouveauBanc(t, 200)
	c := b.creer(t, 4)
	_, g := b.entrerMembre(t, c, true)
	ea := b.entrer(t, c, false)
	if err := b.m.Detruire(nil, ea.Jeton[:]); !errors.Is(err, ErrForbidden) {
		t.Fatal("membre :", err)
	}
	if err := b.m.Detruire(nil, nil); !errors.Is(err, ErrForbidden) {
		t.Fatal("sans rien :", err)
	}
	if err := b.m.Detruire(nil, aleatoire()); !errors.Is(err, ErrNotFound) {
		t.Fatal("jeton inconnu :", err)
	}
	if b.lignes(t, "salons", g.salon.id) != 1 || g.salon.estFini() {
		t.Fatal("salon touché par un refus")
	}

	// Salon créé avec l'ancienne option : le membre est refusé quand même, avec ou sans
	// signalement ; le jeton du siège 0 (créateur) ne détruit pas non plus sans S_gestion.
	cp := b.creerAncienneOption(t, 4)
	e0, gp := b.entrerMembre(t, cp, true)
	eb := b.entrer(t, cp, false)
	ec := b.entrer(t, cp, false)
	if err := b.m.Exclure(reqExclure(cp, invitation(cp), siegeP(ec.Siege), &ec.Nonce, 1)); err != nil {
		t.Fatal(err)
	}
	if err := b.m.Detruire(nil, ec.Jeton[:]); !errors.Is(err, ErrExcluded) {
		t.Fatal("exclu :", err)
	}
	if err := b.m.Detruire(nil, eb.Jeton[:]); !errors.Is(err, ErrForbidden) {
		t.Fatal("membre, ancienne option :", err)
	}
	if premier, err := b.m.DetruireSignaler(nil, eb.Jeton[:]); !errors.Is(err, ErrForbidden) || premier {
		t.Fatal("membre, ancienne option, avec signalement :", err, premier)
	}
	if err := b.m.Detruire(nil, e0.Jeton[:]); !errors.Is(err, ErrForbidden) {
		t.Fatal("jeton du siège 0 :", err)
	}
	if gp.salon.estFini() || b.lignes(t, "salons", gp.salon.id) != 1 {
		t.Fatal("salon détruit par un membre")
	}
	if err := b.m.Detruire(cp.gestion, nil); err != nil {
		t.Fatal("créateur :", err)
	}
	if !gp.salon.estFini() || b.lignes(t, "salons", gp.salon.id) != 0 {
		t.Fatal("salon non détruit par le créateur")
	}
}

// Mots de passe faux (29 novembre) : le salon n'est jamais détruit. 3 faux d'une même
// connexion : elle seule est bloquée (Attente d'une minute) ; les connectés ne reçoivent rien ; une
// autre connexion entre avec le bon mot de passe une fois le délai du salon passé.
func TestDixFauxNeDetruitPas(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		b := nouveauBanc(t, 200)
		c := b.creer(t, 4)
		e0, g := b.entrerMembre(t, c, true)
		s := g.salon
		l0 := b.connecter(e0.Jeton, e0.Seq)
		synctest.Wait()
		for i := 1; i < EssaisParConnexion; i++ {
			var bp *BadPassword
			if _, err := b.m.Rejoindre(c.acces, secret(0xEE), nil, "pirate", false); !errors.As(err, &bp) || bp.AttemptsLeft != EssaisParConnexion-i {
				t.Fatal("essai", i, err)
			}
		}
		var at *Attente
		if _, err := b.m.Rejoindre(c.acces, secret(0xEE), nil, "pirate", false); !errors.As(err, &at) || at.Retry != time.Minute {
			t.Fatal("3ᵉ essai : blocage d'une minute attendu (décision n° 7)", err)
		}
		// Bloqué même avec le bon mot de passe, et même après le délai du salon.
		b.h.avancer(2 * time.Second)
		if _, err := b.m.Rejoindre(c.acces, c.preuve, nil, "pirate", false); !errors.As(err, &at) || at.Retry <= time.Minute-3*time.Second {
			t.Fatal("connexion bloquée :", err)
		}
		if s.estFini() {
			t.Fatal("le salon ne doit pas être détruit")
		}
		// Une autre connexion, bon mot de passe (3 faux au total : aucun délai du salon).
		if _, err := b.m.Rejoindre(c.acces, c.preuve, nil, "ami", false); err != nil {
			t.Fatal("autre connexion :", err)
		}
		synctest.Wait()
		if len(de(l0, 0x05)) != 0 {
			t.Fatal("les connectés ne doivent recevoir aucune fin")
		}
		// Fin du test : destruction par le créateur (les connexions se ferment).
		if err := b.m.Detruire(c.gestion, nil); err != nil {
			t.Fatal(err)
		}
		finRecue(t, "créateur", l0, RaisonDetruit)
	})
}

// Le 0x05 atteint aussi une connexion en rattrapage (hors du direct).
func TestFinEnRattrapage(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		b := nouveauBanc(t, 200)
		c := b.creer(t, 4)
		_, g := b.entrerMembre(t, c, true)
		ea := b.entrer(t, c, false)
		s := g.salon
		for i := range 1000 {
			b.recevoir(t, g, trameD(0, i))
		}
		la := nouveauLien()
		la.delai = time.Millisecond
		b.servir(la, toujours)
		la.envoyer(accueilWS(ea.Jeton, ea.Seq))
		time.Sleep(20 * time.Millisecond)
		if cn := connDe(s, ea.Siege); cn == nil || func() bool { s.mu.Lock(); defer s.mu.Unlock(); return cn.direct }() {
			t.Fatal("témoin : la connexion devait être en rattrapage")
		}
		if err := b.m.Detruire(c.gestion, nil); err != nil {
			t.Fatal(err)
		}
		finRecue(t, "en rattrapage", la, RaisonDetruit)
	})
}

// Ordre de fin : connexions arrêtées (0x05 décidé) avant tout effacement de fichier ; pièces :
// fichier avant ligne. Un échec de suppression du fichier d'une pièce laisse sa ligne (et la
// ligne du salon, morte : failed_attempts = 10) ; Tick reprend la fin au passage suivant.
func TestOrdreDeFin(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		b := nouveauBanc(t, 200)
		c := b.creer(t, 4)
		e0, g := b.entrerMembre(t, c, true)
		s := g.salon
		id := b.pretePiece(t, g, 1, false)
		l0 := b.connecter(e0.Jeton, e0.Seq)
		synctest.Wait()
		vu := false
		crochetAchever = func(x *salon) {
			if x != s || vu {
				return
			}
			vu = true
			sous(s, func() {
				if cn := s.conns[0]; cn != nil && cn.codeFinal() != CodeFin {
					t.Error("connexion pas encore arrêtée", cn.codeFinal())
				}
			})
			if !b.convExiste(t, s.id) {
				t.Error("conversation effacée avant l'arrêt des connexions")
			}
		}
		t.Cleanup(func() { crochetAchever = nil })
		// Fichier de la pièce remplacé par un dossier non vide : sa suppression échoue.
		p := filepath.Join(b.cfg.Pieces.Dir, id)
		if err := os.Remove(p); err != nil {
			t.Fatal(err)
		}
		if err := os.MkdirAll(filepath.Join(p, "x"), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := b.m.Detruire(c.gestion, nil); err != nil {
			t.Fatal(err)
		}
		if !vu {
			t.Fatal("crochet non appelé")
		}
		finRecue(t, "créateur", l0, RaisonDetruit)
		if b.convExiste(t, s.id) {
			t.Fatal("conversation gardée")
		}
		if b.lignes(t, "salon_pieces", s.id) != 1 {
			t.Fatal("ligne de la pièce effacée avant son fichier")
		}
		var fa int
		if err := b.db.QueryRow(`SELECT failed_attempts FROM salons WHERE id=?`, s.id).Scan(&fa); err != nil || fa != maxEssais {
			t.Fatal("ligne du salon : attendue gardée et morte", fa, err)
		}
		if _, err := b.m.Meta(c.acces); !errors.Is(err, ErrNotFound) {
			t.Fatal("Meta pendant la reprise :", err)
		}
		b.m.Tick()
		if b.lignes(t, "salon_pieces", s.id) != 1 || b.lignes(t, "salons", s.id) != 1 {
			t.Fatal("fichier toujours là : rien ne doit être effacé après lui")
		}
		if err := os.RemoveAll(p); err != nil {
			t.Fatal(err)
		}
		b.m.Tick()
		b.toutEfface(t, s, []string{id}, e0.Jeton)
	})
}

// Suppression ratée du fichier de conversation : retentée par Tick, tombe gardée d'ici là.
func TestConversationReessayee(t *testing.T) {
	b := nouveauBanc(t, 200)
	c := b.creer(t, 4)
	_, g := b.entrerMembre(t, c, true)
	s := g.salon
	conv := filepath.Join(b.cfg.DossierConversations, s.id)
	if err := os.Remove(conv); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(conv, "x"), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := b.m.Detruire(c.gestion, nil); err != nil {
		t.Fatal(err)
	}
	b.h.avancer(26 * time.Hour)
	b.m.Tick()
	if !b.convExiste(t, s.id) || b.lignes(t, "salons", s.id) != 0 {
		t.Fatal("témoin : fichier gardé, ligne supprimée")
	}
	b.m.mu.Lock()
	tombe := b.m.salons[s.id] == s
	b.m.mu.Unlock()
	if !tombe {
		t.Fatal("tombe oubliée avant l'effacement de la conversation")
	}
	if err := os.RemoveAll(conv); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(conv, []byte("x"), 0o600); err != nil { // fichier de nouveau supprimable
		t.Fatal(err)
	}
	b.m.Tick()
	if b.convExiste(t, s.id) {
		t.Fatal("conversation non effacée au tick suivant")
	}
	b.m.Tick()
	b.m.mu.Lock()
	tombe = b.m.salons[s.id] != nil
	b.m.mu.Unlock()
	if tombe {
		t.Fatal("tombe gardée après la fin complète")
	}
}

// Ligne supprimée hors du processus (admin destroy, wipe) : au tick suivant, connexions fermées
// en raison 2, état oublié ; place du plafond par /48 rendue, même pour un salon sans état.
func TestLigneDisparue(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		b := nouveauBanc(t, 200)
		c := b.creer(t, 4)
		e0, g := b.entrerMembre(t, c, true)
		s := g.salon
		l0 := b.connecter(e0.Jeton, e0.Seq)
		synctest.Wait()
		if _, err := b.db.Exec(`DELETE FROM salons WHERE id=?`, s.id); err != nil {
			t.Fatal(err)
		}
		b.m.Tick()
		finRecue(t, "créateur", l0, RaisonDetruit)
		b.toutEfface(t, s, nil, e0.Jeton)

		// Plafond par bloc : 5 salons vivants ; une ligne supprimée par l'administrateur (salon
		// jamais rejoint, sans état) rend sa place au tick suivant.
		bloc := [32]byte(aleatoire())
		var ids []string
		for range VivantsParBloc {
			k := nouvellesCles()
			r := reqValide(k)
			r.Bloc = bloc
			if _, err := b.m.Creer(r); err != nil {
				t.Fatal(err)
			}
			ids = append(ids, b.idDe(t, k))
		}
		r := reqValide(nouvellesCles())
		r.Bloc = bloc
		var at *Attente
		if _, err := b.m.Creer(r); !errors.As(err, &at) {
			t.Fatal("témoin : 6ᵉ salon du bloc refusé", err)
		}
		if _, err := b.db.Exec(`DELETE FROM salons WHERE id=?`, ids[0]); err != nil {
			t.Fatal(err)
		}
		b.m.Tick()
		if _, err := b.m.Creer(r); err != nil {
			t.Fatal("place du bloc non rendue :", err)
		}
	})
}

// Une ligne passée à 10 essais hors du processus est supprimée au tick suivant (et l'état
// en mémoire, s'il y en a, fini).
func TestDixEssaisPurgesAuTick(t *testing.T) {
	b := nouveauBanc(t, 200)
	c := b.creer(t, 4)
	c2 := b.creer(t, 4)
	_, g := b.entrerMembre(t, c2, true)
	id := b.idDe(t, c)
	if _, err := b.db.Exec(`UPDATE salons SET failed_attempts=10 WHERE id IN (?,?)`, id, g.salon.id); err != nil {
		t.Fatal(err)
	}
	b.m.Tick()
	if b.lignes(t, "salons", id) != 0 || b.lignes(t, "salons", g.salon.id) != 0 {
		t.Fatal("ligne à 10 essais gardée")
	}
	if !g.salon.estFini() {
		t.Fatal("état d'un salon à 10 essais gardé")
	}
}

// Run : Tick chaque seconde jusqu'à l'annulation du contexte.
func TestRun(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		b := nouveauBanc(t, 200)
		c := b.creer(t, 4)
		e0, _ := b.entrerMembre(t, c, true)
		l0 := b.connecter(e0.Jeton, e0.Seq)
		synctest.Wait()
		ctx, cancel := context.WithCancel(context.Background())
		fini := make(chan struct{})
		go func() { b.m.Run(ctx); close(fini) }()
		b.h.avancer(25 * time.Hour)
		time.Sleep(1500 * time.Millisecond)
		finRecue(t, "créateur", l0, RaisonExpire)
		cancel()
		<-fini
	})
}

// Redémarrage (Review) : nouveau Manager sur les mêmes dossiers → conversation et pièces
// effacées (fichier puis ligne), pieces_bytes = 0, ligne gardée (lien et mot de passe valables) ;
// salons échus et lignes à 10 essais supprimés ; dossiers ramenés à 0700. rejoindre repart
// avec un siège neuf et des rangs depuis 1.
func TestPurgeAuDemarrage(t *testing.T) {
	b := nouveauBanc(t, 200)
	c := b.creer(t, 4)
	_, g := b.entrerMembre(t, c, true)
	b.entrer(t, c, false)
	s := g.salon
	b.recevoir(t, g, trameD(0, 1))
	p := b.pretePiece(t, g, 1, false)
	b.lier(t, g, 0, p)
	enCours := b.creerPiece(t, g, 16, false)
	echu := b.creer(t, 4)
	bloque := b.creer(t, 4)
	idEchu := b.idDe(t, echu)
	if _, err := b.db.Exec(`UPDATE salons SET expires_at=1 WHERE id=?`, idEchu); err != nil {
		t.Fatal(err)
	}
	idBloque := b.idDe(t, bloque)
	if _, err := b.db.Exec(`UPDATE salons SET failed_attempts=10 WHERE id=?`, idBloque); err != nil {
		t.Fatal(err)
	}
	for _, d := range []string{b.cfg.DossierConversations, b.cfg.Pieces.Dir} {
		if err := os.Chmod(d, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	// Redémarrage : l'ancien Manager disparaît sans rien effacer.
	cfg := b.cfg
	cfg.Pieces = &blob.Store{Dir: b.cfg.Pieces.Dir}
	m2, err := NewManager(cfg)
	if err != nil {
		t.Fatal(err)
	}
	m2.sansLimiteSiege = true
	if err := m2.PurgerAuDemarrage(); err != nil {
		t.Fatal("PurgerAuDemarrage :", err)
	}
	for _, d := range []string{cfg.DossierConversations, cfg.Pieces.Dir} {
		es, err := os.ReadDir(d)
		if err != nil || len(es) != 0 {
			t.Fatalf("%s : %d entrées, %v", d, len(es), err)
		}
		fi, err := os.Stat(d)
		if err != nil || fi.Mode().Perm() != 0o700 {
			t.Fatalf("%s : droits %v, %v", d, fi.Mode().Perm(), err)
		}
	}
	for _, id := range []string{p, enCours} {
		if f, l := b.surDisque(t, id); f || l {
			t.Fatalf("pièce après la purge : fichier=%v ligne=%v", f, l)
		}
	}
	var pb int64
	if err := b.db.QueryRow(`SELECT pieces_bytes FROM salons WHERE id=?`, s.id).Scan(&pb); err != nil || pb != 0 {
		t.Fatal("ligne du salon vivant : gardée avec pieces_bytes = 0 attendu", pb, err)
	}
	if b.lignes(t, "salons", idEchu) != 0 || b.lignes(t, "salons", idBloque) != 0 {
		t.Fatal("salon échu ou bloqué gardé")
	}
	if u, err := cfg.Pieces.UsedBytes(); err != nil || u != 0 {
		t.Fatal("usage des pièces après la purge :", u, err)
	}
	e, err := m2.Rejoindre(c.acces, c.preuve, c.gestion, "", false)
	if err != nil || e.Siege != 0 || e.Seq != 1 || e.BudgetLeft != Budget {
		t.Fatalf("rejoindre après le redémarrage : %+v, %v", e, err)
	}
}

// Arrêt du serveur borné avant la fermeture de la base : après FermerTout, AttendreConnexions
// rend vrai dès que tous les Servir ont rendu (un client qui ne lit plus est fermé au plus
// après attenteFinale), faux si le délai passe d'abord.
func TestAttendreConnexions(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		b := nouveauBanc(t, 200)
		c := b.creer(t, 3)
		e0, _ := b.entrerMembre(t, c, true)
		l0 := b.connecter(e0.Jeton, e0.Seq)
		synctest.Wait()
		if b.m.AttendreConnexions(time.Second) {
			t.Fatal("connexion ouverte ignorée")
		}
		l0.set(func(f *fauxLien) { f.bloqueApres = 0 }) // n'écrit plus rien
		debut := time.Now()
		b.m.FermerTout()
		if !b.m.AttendreConnexions(10 * time.Second) {
			t.Fatal("connexions encore ouvertes après l'arrêt")
		}
		if d := time.Since(debut); d > 2*time.Second {
			t.Fatal("arrêt trop long :", d)
		}
		attendreFin(t, l0)
	})
}

// Un salon échu sans état en mémoire (personne n'y est entré, ou
// personne ne l'a rejoint depuis un redémarrage) perd sa ligne au tick qui suit l'échéance,
// sans attendre un redémarrage ; un salon vivant sans état garde la sienne, et une pièce en
// base sans fichier connu est effacée d'abord (fichier puis ligne).
func TestLigneEchueSansEtatEffacee(t *testing.T) {
	b := nouveauBanc(t, 200)
	c := b.creer(t, 4)
	id := b.idDe(t, c)
	b.h.avancer(2 * time.Hour)
	vivant := b.creer(t, 4)
	idVivant := b.idDe(t, vivant)
	// Redémarrage simulé : nouveau gestionnaire sur la même base (aucun état en mémoire).
	m, err := NewManager(b.cfg)
	if err != nil {
		t.Fatal(err)
	}
	b.m = m
	const piece = "BBBBBBBBBBBBBBBBBBBBBB"
	if err := os.WriteFile(filepath.Join(b.cfg.Pieces.Dir, piece), []byte("x"), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := b.db.Exec(`INSERT INTO salon_pieces(id,salon_id,bucket,state,segments_mask) VALUES(?,?,1,'ready',x'00')`,
		piece, id); err != nil {
		t.Fatal(err)
	}
	b.h.avancer(23 * time.Hour) // c échu (24 h), vivant encore à 1 h de son échéance
	b.m.Tick()
	if b.lignes(t, "salons", id) != 0 {
		t.Fatal("ligne d'un salon échu sans état gardée")
	}
	if b.lignes(t, "salon_pieces", id) != 0 {
		t.Fatal("ligne de pièce d'un salon échu gardée")
	}
	if _, err := os.Stat(filepath.Join(b.cfg.Pieces.Dir, piece)); !errors.Is(err, fs.ErrNotExist) {
		t.Fatal("fichier de pièce d'un salon échu gardé :", err)
	}
	if b.lignes(t, "salons", idVivant) != 1 {
		t.Fatal("ligne d'un salon vivant effacée")
	}
}

// DetruireSignaler ne rend premier que pour le premier
// signalement du salon (salon.signale, partagé avec QuitterSignaler), et jamais pour un appel
// qui arrive sur un salon déjà détruit (deux « détruire » simultanés : le second, qui a lu la
// ligne avant qu'elle soit rendue morte, ne compte pas).
func TestDetruireSignalerUneFois(t *testing.T) {
	b := nouveauBanc(t, 200)
	c := b.creer(t, 4)
	b.entrer(t, c, true)
	_, a := b.entrerMembre(t, c, false)
	if premier, err := b.m.QuitterSignaler(a, CategorieAutre); err != nil || !premier {
		t.Fatal("quitter et signaler :", premier, err)
	}
	if premier, err := b.m.DetruireSignaler(c.gestion, nil); err != nil || premier {
		t.Fatal("détruire et signaler après un signalement :", premier, err)
	}

	c2 := b.creer(t, 4)
	b.entrer(t, c2, true)
	var second bool
	var errSecond error
	crochetAchever = func(*salon) {
		crochetAchever = nil
		second, errSecond = b.m.DetruireSignaler(c2.gestion, nil) // ligne encore vivante
	}
	defer func() { crochetAchever = nil }()
	if premier, err := b.m.DetruireSignaler(c2.gestion, nil); err != nil || !premier {
		t.Fatal("premier signalement :", premier, err)
	}
	if errSecond != nil || second {
		t.Fatal("détruire simultané compté :", second, errSecond)
	}
}

// Une panique pendant un Tick (ici au début de la partie
// disque d'une fin) est récupérée par Run, sans sortie ; le tick suivant repart et reprend
// la fin restée à faire (ligne effacée), et Run s'arrête toujours à l'annulation.
func TestRunRecupereUnePanique(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		b := nouveauBanc(t, 200)
		c := b.creer(t, 4)
		e0, g := b.entrerMembre(t, c, true)
		id := g.salon.id
		l0 := b.connecter(e0.Jeton, e0.Seq)
		synctest.Wait()
		paniques := 0
		crochetAchever = func(*salon) {
			if paniques == 0 {
				paniques++
				panic("salon: panique injectée (achever)")
			}
		}
		defer func() { crochetAchever = nil }()
		ctx, cancel := context.WithCancel(context.Background())
		fini := make(chan struct{})
		go func() { b.m.Run(ctx); close(fini) }()
		b.h.avancer(25 * time.Hour)
		time.Sleep(3500 * time.Millisecond)
		synctest.Wait()
		if paniques != 1 {
			t.Fatal("panique non injectée")
		}
		finRecue(t, "créateur", l0, RaisonExpire)
		if b.lignes(t, "salons", id) != 0 {
			t.Fatal("fin non reprise après la panique")
		}
		cancel()
		<-fini
	})
}

// Une panique dans oublier, après le passage à « fini », laisse la fin
// « à faire » ; Run la récupère et le tick suivant reprend la partie disque (ligne effacée).
func TestPaniqueDansOublierReprise(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		b := nouveauBanc(t, 200)
		c := b.creer(t, 4)
		_, g := b.entrerMembre(t, c, true)
		id := g.salon.id
		paniques := 0
		crochetOublier = func() {
			if paniques == 0 {
				paniques++
				panic("salon: panique injectée (oublier)")
			}
		}
		defer func() { crochetOublier = nil }()
		ctx, cancel := context.WithCancel(context.Background())
		fini := make(chan struct{})
		go func() { b.m.Run(ctx); close(fini) }()
		b.h.avancer(25 * time.Hour)
		time.Sleep(3500 * time.Millisecond)
		synctest.Wait()
		if paniques != 1 {
			t.Fatal("panique non injectée")
		}
		if b.lignes(t, "salons", id) != 0 {
			t.Fatal("fin non reprise après une panique dans oublier")
		}
		cancel()
		<-fini
	})
}

// Plus de lotLignes lignes échues dont les premières ont un état en
// mémoire (tombes encore gardées) : la ligne échue sans état qui vient après est quand même
// effacée au tick suivant (curseur id > ? d'un tick à l'autre), jamais affamée.
func TestEchuesSansEtatAuDelaDuLot(t *testing.T) {
	b := nouveauBanc(t, 200)
	now := b.h.Now()
	exp := now.Add(-30 * time.Second) // échues, tombes encore dans leur marge
	tx, err := b.db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	ligne := func(id string) {
		if _, err := tx.Exec(`INSERT INTO salons(id,access_v,manage_v,proof_v,salt,kdf_ops,kdf_mem,expires_at,
			max_members,members_can_destroy) VALUES(?,?,?,?,?,3,67108864,?,4,0)`, id, aleatoire(), aleatoire(),
			aleatoire(), aleatoire()[:16], exp.Unix()); err != nil {
			t.Fatal(err)
		}
	}
	for i := range lotLignes {
		id := fmt.Sprintf("a%05d", i)
		ligne(id)
		tombe := nouveauSalon(id, exp, 0, nil, b.m.now)
		tombe.fini = true
		b.m.salons[id] = tombe
	}
	ligne("z-sans-etat")
	if err := tx.Commit(); err != nil {
		t.Fatal(err)
	}
	b.m.Tick()
	b.m.Tick()
	if b.lignes(t, "salons", "z-sans-etat") != 0 {
		t.Fatal("ligne échue sans état affamée par les tombes")
	}
	if b.lignes(t, "salons", "a00000") != 1 {
		t.Fatal("ligne d'une tombe effacée par echuesSansEtat")
	}
}

// Chaque panique récupérée dans un Tick compte dans un simple entier,
// sans identifiant ni sortie ; un tick sans panique ne compte pas.
func TestPaniquesTickComptees(t *testing.T) {
	b := nouveauBanc(t, 200)
	c := b.creer(t, 4)
	b.entrer(t, c, true)
	crochetAchever = func(*salon) { panic("salon: panique injectée (achever)") }
	defer func() { crochetAchever = nil }()
	b.h.avancer(25 * time.Hour)
	if b.m.PaniquesTick() != 0 {
		t.Fatal("compteur non nul au départ")
	}
	b.m.tickSur()
	crochetAchever = nil
	b.m.tickSur()
	if n := b.m.PaniquesTick(); n != 1 {
		t.Fatal("paniques comptées :", n)
	}
}

// Suppression ratée d'une ligne par l'entretien (lignes) : l'erreur n'est plus jetée, elle est
// comptée (Stats.NettoyagesRates, sans identifiant) ; la ligne reste et la passe suivante,
// la base revenue, l'efface.
func TestNettoyageRateCompte(t *testing.T) {
	b := nouveauBanc(t, 200)
	a, e := b.creer(t, 4), b.creer(t, 4)
	ida, ide := b.idDe(t, a), b.idDe(t, e)
	if _, err := b.db.Exec(`UPDATE salons SET failed_attempts=? WHERE id=?`, maxEssais, ida); err != nil {
		t.Fatal(err)
	}
	if _, err := b.db.Exec(`UPDATE salons SET expires_at=? WHERE id=?`, b.h.Now().Unix()-1, ide); err != nil {
		t.Fatal(err)
	}
	if _, err := b.db.Exec(`CREATE TRIGGER panne BEFORE DELETE ON salons BEGIN SELECT RAISE(FAIL, 'panne injectée'); END`); err != nil {
		t.Fatal(err)
	}
	b.m.lignes(b.h.Now())
	if n := b.m.Stats().NettoyagesRates; n != 2 {
		t.Fatal("suppressions ratées comptées :", n)
	}
	var n int
	if b.db.QueryRow(`SELECT count(*) FROM salons WHERE id IN (?,?)`, ida, ide).Scan(&n); n != 2 {
		t.Fatal("témoin : les deux lignes devaient rester", n)
	}
	if _, err := b.db.Exec(`DROP TRIGGER panne`); err != nil {
		t.Fatal(err)
	}
	b.m.lignes(b.h.Now())
	if b.db.QueryRow(`SELECT count(*) FROM salons WHERE id IN (?,?)`, ida, ide).Scan(&n); n != 0 {
		t.Fatal("lignes non reprises :", n)
	}
	if n := b.m.Stats().NettoyagesRates; n != 2 {
		t.Fatal("compteur après reprise :", n)
	}
}
