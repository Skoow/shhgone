package main

import (
	"path/filepath"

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
	// Plafond laissé aux partages et aux salons (OctetsUtilises) : sans la part de la messagerie.
	plafond := cfg.StorageMaxBytes
	if d.messagerie != nil {
		plafond -= d.messagerie()
	}
	h, err := historique.Ouvrir(historique.Config{Chemin: filepath.Join(cfg.DataDir, "stats.db"), Now: cfg.Now,
		Lire: func() historique.Compteurs { return releveHistorique(cfg, d) }, Plafond: plafond})
	if err != nil {
		return nil
	}
	return h
}

// releveHistorique : compteurs du processus pour l'historique (historique.Config.Lire), une
// fois par minute : totaux depuis le démarrage, pics depuis le relevé précédent, expéditeurs
// distincts du jour, disque à l'instant. Que des entiers.
func releveHistorique(cfg config.Config, d adminDeps) historique.Compteurs {
	u := d.probes.Usage()
	c := historique.Compteurs{PartagesCrees: u.PartagesCrees, EnvoisTermines: u.EnvoisTermines,
		Ouvertures: u.Deverrouillages, OctetsRecus: u.OctetsRecus, OctetsServis: u.OctetsServis,
		Destructions: u.Destructions, SalonsCrees: u.SalonsCrees, EntreesSalon: u.EntreesSalon,
		AppelsOuverts: u.AppelsOuverts, AppelsGratuits: u.AppelsGratuits, PartagesPlus: u.PartagesPayants[0], PartagesPro: u.PartagesPayants[1],
		RefusDebit: u.RefusDebit, RefusSortie: d.svc.RefusSortie.Load(),
		Expediteurs: int64(d.lim.DistinctCreators())}
	// Erreurs et problèmes : catégories fixes, comptées depuis le démarrage.
	e := u.ErreursServeur
	c.Erreurs5xxPartages, c.Erreurs5xxSalons, c.Erreurs5xxCompte = e[usage.GroupePartages], e[usage.GroupeSalons], e[usage.GroupeCompte]
	c.Erreurs5xxPaiement, c.Erreurs5xxAutres = e[usage.GroupePaiement], e[usage.GroupeAutres]
	c.Paniques = api.PaniquesAPI() + janitor.Paniques()
	c.EntretienRate = janitor.Echecs()
	c.VidagesWalRates = d.svc.Vidage.Rates()
	if d.sm != nil {
		st := d.sm.Stats()
		c.Paniques += st.Paniques
		c.NettoyagesRates, c.PersistanceRatee, c.WebSocketErreurs = st.NettoyagesRates, st.PersistanceRatee, st.WebSocketErreurs
	}
	for i := range u.SignalementsPartage {
		c.SignalementsPartage += u.SignalementsPartage[i]
		c.SignalementsSalon += u.SignalementsSalon[i]
	}
	if d.probes.PicsFenetre != nil {
		ul, dl := d.probes.PicsFenetre()
		c.PicEnvois, c.PicLectures = int64(ul), int64(dl)
	}
	if d.cpt != nil {
		c.Inscriptions = d.cpt.Inscriptions()
	}
	if d.pai != nil {
		v := d.pai.Ventes()
		c.VentesPlusMois, c.VentesPlusAn, c.VentesProMois, c.VentesProAn = v[0], v[1], v[2], v[3]
		c.PaiementWebhooksRefuses, c.PaiementAnomalies, c.PaiementRelectures = d.pai.Erreurs()
	}
	if libre, err := diskFree(cfg.DataDir); err == nil && libre < 1<<62 {
		c.DisqueLibre = int64(libre)
	}
	if partages, err := d.svc.UsedShares(); err == nil {
		c.OctetsUtilises = partages
	}
	if d.sm != nil {
		c.OctetsUtilises += d.sm.UsedBytes()
	}
	return c
}
