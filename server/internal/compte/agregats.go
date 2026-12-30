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
	// effaces : comptes effacés pour inactivité à la dernière passe quotidienne ; tousEffaces : depuis le
	// démarrage, quelle qu'en soit la cause.
	effaces, tousEffaces atomic.Int64
}

// TotauxMois : comptes créés et effacés depuis le démarrage, comptes présents et comptes dont le dernier
// usage est du mois en cours (historique du tableau de bord, D42-57) ; -1, -1 : base illisible.
func (s *Service) TotauxMois() (crees, effaces, comptes, actifs int64) {
	crees, effaces = s.cpt.inscriptions.Load(), s.cpt.tousEffaces.Load()
	if s.db.QueryRow(`SELECT (SELECT count(*) FROM comptes), (SELECT count(*) FROM comptes WHERE vu_mois=?)`,
		moisDe(s.now())).Scan(&comptes, &actifs) != nil {
		return crees, effaces, -1, -1
	}
	return crees, effaces, comptes, actifs
}

// AgregatsComptes : GET /api/accounts du tableau de bord.
type AgregatsComptes struct {
	// Comptes / Max (SHH_COMPTES_MAX). Plus de « Récents », « Confirmés » ni de répartition par
	// ancienneté (décision du propriétaire du 6 décembre, campagne d'essais, réponse finale sur
	// ADMIN-3 : l'ancienneté du compte est retirée).
	Comptes int `json:"comptes"`
	Max     int `json:"comptes_max"`
	// InscritsJour, Inscrits7Jours : comptes encore présents créés aujourd'hui (jour UTC) et ces
	// 7 derniers jours (aujourd'hui compris), lus dans cree_jour (au jour, déjà gardé pour la
	// fenêtre de correction du pseudo et « Membre depuis »).
	InscritsJour   int `json:"inscrits_aujourdhui"`
	Inscrits7Jours int `json:"inscrits_7_jours"`
	// Passkeys enregistrées, dont avec enveloppe PRF ; comptes sans aucune passkey
	// synchronisable (be = 0 partout, perte plus probable).
	Passkeys           int `json:"passkeys"`
	PasskeysPRF        int `json:"passkeys_prf"`
	ComptesSansSynchro int `json:"comptes_sans_passkey_synchronisable"`
	// EffacesDernierPassage : comptes effacés pour inactivité à la dernière passe (0 avant).
	EffacesDernierPassage int `json:"effaces_inactivite_dernier_passage"`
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

// Agregats : lus à l'instant (trois requêtes d'agrégat ; une seule connexion à la base).
func (s *Service) Agregats() (AgregatsComptes, error) {
	auj := jourDe(s.now())
	a := AgregatsComptes{AttJustes: s.cpt.attJustes.Load(), AttAbsentes: s.cpt.attAbsentes.Load(),
		AttRefusees: s.cpt.attRefusees.Load(), AttVersions: s.cpt.attVersions.Load(), TelPannes: s.cpt.telPannes.Load(), Max: s.max, EffacesDernierPassage: int(s.cpt.effaces.Load()),
		Inscriptions: s.cpt.inscriptions.Load(), Connexions: s.cpt.connexions.Load(), EchecsConnexion: s.cpt.echecs.Load(),
		Recuperations: s.cpt.recuperations.Load(), Suppressions: s.cpt.suppressions.Load()}
	q := s.db.QueryRow(`SELECT count(*),
		coalesce(sum(NOT EXISTS (SELECT 1 FROM passkeys p WHERE p.h = comptes.h AND p.be = 1)), 0),
		coalesce(sum(cree_jour = ?1), 0), coalesce(sum(cree_jour > ?1 - 7*86400), 0) FROM comptes`, auj)
	if err := q.Scan(&a.Comptes, &a.ComptesSansSynchro, &a.InscritsJour, &a.Inscrits7Jours); err != nil {
		return AgregatsComptes{}, err
	}
	if err := s.db.QueryRow(`SELECT count(*), (SELECT count(DISTINCT cred_id) FROM enveloppes) FROM passkeys`).Scan(
		&a.Passkeys, &a.PasskeysPRF); err != nil {
		return AgregatsComptes{}, err
	}
	if err := s.db.QueryRow(`SELECT count(*) FROM bannis`).Scan(&a.Bannis); err != nil {
		return AgregatsComptes{}, err
	}
	return a, nil
}
