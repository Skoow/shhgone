package compte

import "sync/atomic"

// Agrégats des comptes pour le tableau de bord (conception §21.14.2). Que des
// entiers : lus en direct dans comptes.db (aucune ligne n'en sort), ou comptés depuis le
// démarrage en mémoire (un entier chacun, sans clé, perdus au redémarrage, comme
// internal/usage). Avec peu de comptes, un agrégat peut désigner une personne (§21.14.2) :
// rien n'est enregistré.

// compteurs : depuis le démarrage du processus.
type compteurs struct {
	inscriptions, connexions, echecs, recuperations, suppressions atomic.Int64
	attJustes, attAbsentes, attRefusees, attVersions, telPannes   atomic.Int64
	// tousEffaces : comptes effacés, quelle qu'en soit la cause.
	tousEffaces atomic.Int64
}

// Mouvements : comptes créés et effacés depuis le démarrage (historique du tableau de bord, D42-57).
func (s *Service) Mouvements() (crees, effaces int64) {
	return s.cpt.inscriptions.Load(), s.cpt.tousEffaces.Load()
}

// Presents : comptes présents, et ceux dont le dernier usage est du mois en cours.
type Presents struct{ Comptes, Actifs int64 }

// Presents : comptés dans la base à l'instant (long avec beaucoup de comptes : adminui.Repos).
func (s *Service) Presents() (p Presents, err error) {
	err = s.lecture.QueryRow(`SELECT (SELECT count(*) FROM comptes), (SELECT count(*) FROM comptes WHERE vu_mois=?)`,
		moisDe(s.now())).Scan(&p.Comptes, &p.Actifs)
	return p, err
}

// AgregatsComptes : comptes de l'état du tableau de bord.
type AgregatsComptes struct {
	// Comptes, et ceux dont le dernier usage est du mois en cours. Plus de « Récents », « Confirmés » ni
	// de répartition par ancienneté (décision du propriétaire du 6 décembre, campagne d'essais, réponse finale sur
	// ADMIN-3 : l'ancienneté du compte est retirée).
	Comptes int `json:"comptes"`
	Actifs  int `json:"actifs"`
	// Passkeys enregistrées, dont avec enveloppe PRF ; comptes sans aucune passkey
	// synchronisable (be = 0 partout, perte plus probable).
	Passkeys           int `json:"passkeys"`
	PasskeysPRF        int `json:"passkeys_prf"`
	ComptesSansSynchro int `json:"comptes_sans_passkey_synchronisable"`
	// EffacesServeur : comptes effacés par la passe quotidienne (inactivité, bannissement échu), depuis
	// le démarrage.
	EffacesServeur int64 `json:"effaces_par_le_serveur"`
	// Bannis : bannissements, comptes bloqués ou déjà effacés.
	Bannis int `json:"bannis"`
	// Depuis le démarrage : inscriptions menées au bout, connexions par passkey réussies, échecs
	// (passkey ou clé de récupération refusée), récupérations par la clé, suppressions de compte.
	Inscriptions    int64 `json:"inscriptions"`
	Connexions      int64 `json:"connexions"`
	EchecsConnexion int64 `json:"echecs_connexion"`
	Recuperations   int64 `json:"recuperations"`
	Suppressions    int64 `json:"suppressions"`
	// Attestations de l'app reçues (D42-155, SHH_ATTESTATION) : justes, absentes d'une inscription,
	// refusées, d'une app trop ancienne ; jamais par plateforme.
	AttJustes   int64 `json:"attestations_justes"`
	AttAbsentes int64 `json:"attestations_absentes"`
	AttRefusees int64 `json:"attestations_refusees"`
	AttVersions int64 `json:"attestations_app_ancienne"`
	// TelPannes : marques de téléphone ni lues ni posées (Apple ou Google en panne, ou clé refusée).
	TelPannes int64 `json:"telephones_pannes"`
}

// Agregats : lus à l'instant, une requête à la fois.
func (s *Service) Agregats() (AgregatsComptes, error) {
	p, err := s.Presents()
	if err != nil {
		return AgregatsComptes{}, err
	}
	suppressions := s.cpt.suppressions.Load() // avant tousEffaces, qui le contient
	a := AgregatsComptes{Comptes: int(p.Comptes), Actifs: int(p.Actifs), AttJustes: s.cpt.attJustes.Load(), AttAbsentes: s.cpt.attAbsentes.Load(),
		AttRefusees: s.cpt.attRefusees.Load(), AttVersions: s.cpt.attVersions.Load(), TelPannes: s.cpt.telPannes.Load(),
		Inscriptions: s.cpt.inscriptions.Load(), Connexions: s.cpt.connexions.Load(), EchecsConnexion: s.cpt.echecs.Load(),
		Recuperations: s.cpt.recuperations.Load(), Suppressions: suppressions, EffacesServeur: s.cpt.tousEffaces.Load() - suppressions}
	for _, q := range []struct {
		sql string
		out []any
	}{
		{`SELECT (SELECT count(*) FROM comptes) - (SELECT count(DISTINCT h) FROM passkeys WHERE be=1)`, []any{&a.ComptesSansSynchro}},
		{`SELECT (SELECT count(*) FROM passkeys), (SELECT count(DISTINCT cred_id) FROM enveloppes)`, []any{&a.Passkeys, &a.PasskeysPRF}},
		{`SELECT count(*) FROM bannis`, []any{&a.Bannis}},
	} {
		if err := s.lecture.QueryRow(q.sql).Scan(q.out...); err != nil {
			return AgregatsComptes{}, err
		}
	}
	return a, nil
}
