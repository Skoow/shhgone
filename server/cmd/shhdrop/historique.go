package main

import (
	"path/filepath"
	"time"

	"github.com/skoow/shhdrop/server/internal/api"
	"github.com/skoow/shhdrop/server/internal/config"
	"github.com/skoow/shhdrop/server/internal/historique"
	"github.com/skoow/shhdrop/server/internal/janitor"
	"github.com/skoow/shhdrop/server/internal/usage"
)

// setupHistorique : historique quotidien du tableau de bord (stats.db, D42-57), seulement avec
// le tableau de bord (SHH_ADMIN_LISTEN) : sans page pour le lire, rien n'est gardé. Une base
// illisible ou d'une version plus récente laisse l'historique fermé (la page le dit) ; le
// service public démarre quand même. nil : pas d'historique.
func setupHistorique(cfg config.Config, d adminDeps) *historique.Historique {
	if cfg.AdminListen == "" {
		return nil
	}
	h, err := historique.Ouvrir(historique.Config{Chemin: filepath.Join(cfg.DataDir, "stats.db"), Now: cfg.Now,
		Lire: func() (historique.Compteurs, historique.Mois) { return releveHistorique(cfg, d) }, Plafond: plafondFichiers(cfg, d)})
	if err != nil {
		return nil
	}
	return h
}

// plafondFichiers : SHH_STORAGE_MAX sans la place réservée aux messages.
func plafondFichiers(cfg config.Config, d adminDeps) int64 {
	if d.boites == nil {
		return cfg.StorageMaxBytes
	}
	return max(0, cfg.StorageMaxBytes-(d.boites.Place()-d.boites.OctetsFichiers()))
}

// releveHistorique : compteurs du processus pour l'historique (historique.Config.Lire) : totaux depuis le démarrage, pics depuis le relevé précédent, disque à l'instant. Que des entiers.
func releveHistorique(cfg config.Config, d adminDeps) (historique.Compteurs, historique.Mois) {
	u := d.probes.Usage()
	e := u.ErreursServeur
	c := historique.Compteurs{OctetsRecus: u.OctetsRecus, OctetsServis: u.OctetsServis, RefusDebit: u.RefusDebit,
		Erreurs5xxCompte: e[usage.GroupeCompte], Erreurs5xxAutres: e[usage.GroupeAutres],
		Paniques: api.PaniquesAPI() + janitor.Paniques(), EntretienRate: janitor.Echecs(), VidagesWalRates: d.vidagesRates()}
	m := historique.Mois{OctetsRecus: u.OctetsRecus, IdentifiantsTurn: u.IdentifiantsTurn}
	if d.probes.PicsFenetre != nil {
		ul, dl := d.probes.PicsFenetre()
		c.PicEnvois, c.PicLectures = int64(ul), int64(dl)
	}
	if d.cpt != nil {
		m.Inscriptions, m.Suppressions = d.cpt.Mouvements()
		if p, err := d.presents.Lire(moisCle(cfg), d.cpt.Presents); err == nil {
			m.Comptes, m.Actifs = p.Comptes, p.Actifs
		} else {
			m.Comptes, m.Actifs = -1, -1
		}
		c.Inscriptions = m.Inscriptions
	}
	if libre, err := diskFree(cfg.DataDir); err == nil && libre < 1<<62 {
		c.DisqueLibre = int64(libre)
	}
	if d.boites != nil {
		c.OctetsUtilises, c.ErreursDirect = d.boites.OctetsFichiers(), d.boites.Pannes()
		m.Depots = d.boites.Depots()
	}
	return c, m
}

// moisCle : numéro du mois en cours (UTC) : au changement de mois, les actifs sont recomptés.
func moisCle(cfg config.Config) int64 {
	now := time.Now
	if cfg.Now != nil {
		now = cfg.Now
	}
	t := now().UTC()
	return int64(t.Year())*12 + int64(t.Month())
}
