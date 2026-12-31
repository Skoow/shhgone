package adminui

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"os"
	"regexp"
	"time"
)

// Entretien (GET /api/entretien, D42-71) : dernière sauvegarde, dernière mise en ligne, mises à
// jour du système, du service et failles connues des dépendances de la version en service. Le
// conteneur ne lit ni ne lance rien sur la machine, n'a aucun secret de plus et aucun accès
// réseau de plus : les scripts de la machine (deploy/entretien.sh : sauvegarder.sh, mise en
// service de commun.sh, alerte.sh et deploy/dependances.sh) écrivent un petit fichier JSON (que
// des dates, des booléens, des nombres, un numéro de version, un commit, des noms et versions de
// paquets publics et des identifiants d'avis publics), monté EN LECTURE SEULE
// (SHH_ENTRETIEN_FILE). Il est lu à chaque demande, validé strictement (taille bornée, champs
// connus, types et formes) ; absent, invalide ou trop vieux : « inconnu ». Les niveaux (ok,
// attention, grave, neutre) sont calculés ici, avec les seuils de deploy/alerte.sh ; la page
// n'invente rien.
type Entretien struct {
	// Fichier : « lu », « absent », « invalide » ou « non_configure » (SHH_ENTRETIEN_FILE vide).
	Fichier     string         `json:"fichier"`
	Sauvegarde  EntSauvegarde  `json:"sauvegarde"`
	Deploiement EntDeploiement `json:"deploiement"`
	Systeme     EntSysteme     `json:"systeme"`
	Redemarrage EntRedemarrage `json:"redemarrage"`
	Horloge     EntHorloge     `json:"horloge"`
	Service     EntService     `json:"service"`
	Dependances EntDependances `json:"dependances"`
	// Actions : boutons d'action (D42-72), résultat écrit par deploy/entretien-action.sh.
	Actions EntActions `json:"actions"`
	// Ecrit : date d'écriture de chaque section lue (clés fixes : sauvegarde, deploiement,
	// systeme, dependances).
	Ecrit EntEcrit `json:"ecrit"`
	// Recue : sauvegarde envoyée depuis la page, en attente de « restaurer.sh recue » (recue.go).
	Recue EntRecue `json:"recue"`
}

// EntEcrit : date d'écriture de chaque section lue (0 : absente, ou « systeme » trop vieille).
// Une structure, pas une table : rien ne s'y ajoute sans passer par ce code (spec §9.5).
type EntEcrit struct {
	Sauvegarde  int64 `json:"sauvegarde"`
	Deploiement int64 `json:"deploiement"`
	Systeme     int64 `json:"systeme"`
	Dependances int64 `json:"dependances"`
}

// Niveaux, comme les feux de la page.
const (
	NivOK        = "ok"
	NivAttention = "attention"
	NivGrave     = "grave"
	NivNeutre    = "neutre"
)

// EntSauvegarde : Etat « inconnu », « reussie », « ancienne » (réussie mais plus vieille que
// prévu), « echec » (dernier essai raté) ou « aucune » (jamais réussie).
type EntSauvegarde struct {
	Niveau    string `json:"niveau"`
	Etat      string `json:"etat"`
	Tentative int64  `json:"tentative"`
	Reussite  int64  `json:"reussite"`
}

// EntDeploiement : Etat « inconnu », « reussi », « retour_arriere » (retour voulu à la version
// précédente, réussi), « echec_retour_fait » (contrôle raté, ancienne version remise en
// service) ou « echec » (contrôle raté, rien de remis en service, ou retour raté aussi).
type EntDeploiement struct {
	Niveau  string `json:"niveau"`
	Etat    string `json:"etat"`
	Date    int64  `json:"date"`
	Version string `json:"version"`
	Commit  string `json:"commit"`
}

// EntSysteme : paquets Debian en attente (Etat « inconnu », « a_jour », « en_attente »).
type EntSysteme struct {
	Niveau      string `json:"niveau"`
	Etat        string `json:"etat"`
	Maj         int64  `json:"maj"`
	MajSecurite int64  `json:"maj_securite"`
}

// EntRedemarrage : redémarrage demandé (/var/run/reboot-required ; Etat « inconnu », « non »,
// « oui »).
type EntRedemarrage struct {
	Niveau string `json:"niveau"`
	Etat   string `json:"etat"`
}

// EntHorloge : horloge de la machine synchronisée (NTP ; Etat « inconnu », « oui », « non ») ; les apps
// se fient à l'heure du serveur (en-tête Date).
type EntHorloge struct {
	Niveau string `json:"niveau"`
	Etat   string `json:"etat"`
}

// EntService : retard de la copie du dépôt sur GitHub (nouvelle version du serveur à
// installer ; Etat « inconnu », « a_jour », « en_retard »).
type EntService struct {
	Niveau string `json:"niveau"`
	Etat   string `json:"etat"`
	Retard int64  `json:"retard_commits"`
}

// EntDependances : failles connues (base publique OSV) des dépendances de la version en
// service. Etat « inconnu » (jamais vérifié), « injoignable » (dernier essai sans réponse valide
// d'OSV et aucune faille ouverte connue : orange, jamais rouge à tort), « ancien » (contrôle de plus de 3 jours),
// « failles » (au moins une faille non acceptée, ou acceptée jusqu'à une date passée),
// « acceptees » (seulement des failles acceptées, avant leur date de réexamen) ou « aucune ».
type EntDependances struct {
	Niveau   string `json:"niveau"`
	Etat     string `json:"etat"`
	Controle int64  `json:"controle"`
	Commit   string `json:"commit"`
	// EssaiRate : le dernier essai n'a pas eu de réponse valide d'OSV ; Controle, Ecosystemes et
	// Failles sont alors ceux du dernier contrôle réussi de la même version (s'il y en a un).
	EssaiRate   bool        `json:"essai_rate"`
	Ecosystemes []Ecosyst   `json:"ecosystemes"`
	Failles     []FailleDep `json:"failles"`
}

// Ecosyst : un écosystème (go, npm, crates), le nombre de paquets vérifiés et de failles
// connues. Toutes : la liste comprend aussi des paquets qui ne sont pas livrés (outils,
// essais, dépendances facultatives), faute de pouvoir les distinguer.
type Ecosyst struct {
	Nom     string `json:"nom"`
	Paquets int64  `json:"paquets"`
	Failles int64  `json:"failles"`
	Toutes  bool   `json:"toutes"`
}

// FailleDep : un avis public sur un paquet. AccepteJusqua : exception décidée
// (deploy/osv-exceptions.txt), jusqu'à cette date (minuit UTC) ; 0 : non acceptée. Acceptee :
// exception encore valable à l'heure de la lecture.
type FailleDep struct {
	Eco           string `json:"eco"`
	Paquet        string `json:"paquet"`
	Version       string `json:"version"`
	Avis          string `json:"avis"`
	Gravite       string `json:"gravite"`
	AccepteJusqua int64  `json:"accepte_jusqua"`
	Acceptee      bool   `json:"acceptee"`
}

// EntActions : actions demandées depuis la page (D42-72 : liste fermée, Actions). Possibles :
// dossier des demandes configuré (SHH_ENTRETIEN_DEMANDES) ; sinon la page n'a pas de boutons.
type EntActions struct {
	Possibles  bool      `json:"possibles"`
	Sauvegarde EntAction `json:"sauvegarde"`
	Systeme    EntAction `json:"systeme"`
	Site       EntAction `json:"site"`
}

// EntAction : Etat « aucune » (jamais lancée), « en_cours », « interrompue » (en cours depuis
// plus d'ActionInterrompue : machine redémarrée, unité arrêtée), « reussie », « echec »,
// « a_jour » (site : la version en service est déjà la plus récente) ou « pret » (site : dernière
// version vérifiée, à installer par SSH). Debut, Fin : dernière action lancée ; Refus : dernière
// demande refusée (moins de 15 min après la précédente). EnAttente : une demande est déposée et
// pas encore prise par la machine (dans la minute). Paquets, Redemarrage : systeme ; Version,
// Empreinte : site.
type EntAction struct {
	Etat        string `json:"etat"`
	Debut       int64  `json:"debut"`
	Fin         int64  `json:"fin"`
	Refus       int64  `json:"refus"`
	EnAttente   bool   `json:"en_attente"`
	Paquets     int64  `json:"paquets"`
	Redemarrage bool   `json:"redemarrage"`
	Version     string `json:"version"`
	Empreinte   string `json:"empreinte"`
}

// Seuils (deploy/alerte.sh, systemd/shhdrop-sauvegarde.timer : une sauvegarde par jour, vers
// 03:17 UTC à 30 min près ; alerte.sh toutes les 15 min ; contrôle OSV une fois par jour).
const (
	// SauvegardeAttention : au-delà, la sauvegarde quotidienne a manqué un passage (alerte.sh :
	// URGENT à 26 h).
	SauvegardeAttention = 26 * time.Hour
	// SauvegardeGrave : deux passages manqués.
	SauvegardeGrave = 50 * time.Hour
	// EntretienVieux : section « systeme » réécrite à chaque passage d'alerte.sh (15 min) ; plus
	// vieille : alerte arrêtée, valeurs « inconnu ».
	EntretienVieux = 2 * time.Hour
	// DependancesVieux : contrôle OSV quotidien ; plus vieux, il ne tourne plus.
	DependancesVieux = 3 * 24 * time.Hour
	// MaxEntretien : taille maximale du fichier.
	MaxEntretien = 64 << 10
	// ActionInterrompue : une action « en cours » depuis plus longtemps a été interrompue
	// (systemd/shhdrop-action.service : 5 h au plus).
	ActionInterrompue = 6 * time.Hour
	// avance : une date dans le futur au-delà de ceci rend le fichier invalide (horloges).
	avance     = 10 * time.Minute
	maxNombre  = 1_000_000
	maxFailles = 100
)

// Forme du fichier écrit par deploy/entretien.sh (version 1). Champs inconnus refusés.
type fichierEntretien struct {
	V           int             `json:"v"`
	Sauvegarde  *ficSauvegarde  `json:"sauvegarde"`
	Deploiement *ficDeploiement `json:"deploiement"`
	Systeme     *ficSysteme     `json:"systeme"`
	Dependances *ficDependances `json:"dependances"`
	Actions     *ficActions     `json:"actions"`
}

type ficActions struct {
	Ecrit      int64      `json:"ecrit"`
	Sauvegarde *ficAction `json:"sauvegarde"`
	Systeme    *ficAction `json:"systeme"`
	Site       *ficAction `json:"site"`
}

type ficAction struct {
	Etat        string `json:"etat"`
	Debut       int64  `json:"debut"`
	Fin         int64  `json:"fin"`
	Refus       int64  `json:"refus"`
	Paquets     int64  `json:"paquets"`
	Redemarrage bool   `json:"redemarrage"`
	Version     string `json:"version"`
	Empreinte   string `json:"empreinte"`
}

type ficSauvegarde struct {
	Ecrit     int64 `json:"ecrit"`
	Tentative int64 `json:"tentative"`
	Reussie   bool  `json:"reussie"`
	Reussite  int64 `json:"derniere_reussite"`
}

type ficDeploiement struct {
	Ecrit         int64  `json:"ecrit"`
	Date          int64  `json:"date"`
	Version       string `json:"version"`
	Commit        string `json:"commit"`
	Reussi        bool   `json:"reussi"`
	RetourArriere bool   `json:"retour_arriere"`
	RetourAuto    bool   `json:"retour_auto"`
}

type ficSysteme struct {
	Ecrit       int64 `json:"ecrit"`
	Maj         int64 `json:"maj"`
	MajSecurite int64 `json:"maj_securite"`
	Redemarrage bool  `json:"redemarrage"`
	Retard      int64 `json:"retard"`
	Horloge     *bool `json:"horloge"` // nil : illisible
}

type ficDependances struct {
	Ecrit       int64       `json:"ecrit"`
	Lu          bool        `json:"lu"`
	Controle    int64       `json:"date_controle"`
	Commit      string      `json:"commit"`
	Ecosystemes []ficEco    `json:"ecosystemes"`
	Failles     []ficFaille `json:"failles"`
}

type ficEco struct {
	Nom     string `json:"nom"`
	Paquets int64  `json:"paquets"`
	Failles int64  `json:"failles"`
	Toutes  bool   `json:"toutes"`
}

type ficFaille struct {
	Eco           string `json:"eco"`
	Paquet        string `json:"paquet"`
	Version       string `json:"version"`
	Avis          string `json:"avis"`
	Gravite       string `json:"gravite"`
	AccepteJusqua int64  `json:"accepte_jusqua"`
}

var (
	reVersion = regexp.MustCompile(`^(preprod|[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4})$`)
	reCommit  = regexp.MustCompile(`^[0-9a-f]{40}$`)
	reEco     = regexp.MustCompile(`^(go|npm|crates)$`)
	// Noms et versions de paquets publics (modules Go, paquets npm, crates), identifiants
	// d'avis (GO-…, GHSA-…, RUSTSEC-…, CVE-…), gravité d'OSV.
	rePaquetDep  = regexp.MustCompile(`^[A-Za-z0-9@][A-Za-z0-9@/._+~-]{0,213}$`)
	reVersionDep = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9.+_~-]{0,63}$`)
	reAvis       = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._:-]{1,63}$`)
	reGravite    = regexp.MustCompile(`^(|LOW|MODERATE|MEDIUM|HIGH|CRITICAL)$`)
	// Actions (D42-72) : états écrits par entretien-action.sh ; version d'une Release signée.
	reEtatAction  = regexp.MustCompile(`^(en_cours|reussie|echec|a_jour|pret)$`)
	reVersionSite = regexp.MustCompile(`^(|[0-9]{1,6}\.[0-9]{1,6}\.[0-9]{1,6})$`)
	reEmpreinte   = regexp.MustCompile(`^(|sha256:[0-9a-f]{64})$`)
)

var errEntretien = errors.New("adminui : état d'entretien invalide")

// LireEntretien : état d'entretien lu dans chemin (vide : non configuré), à l'heure now.
func LireEntretien(chemin string, now time.Time) Entretien {
	e := inconnu()
	if chemin == "" {
		e.Fichier = "non_configure"
		return e
	}
	f, err := os.Open(chemin)
	if errors.Is(err, fs.ErrNotExist) {
		e.Fichier = "absent"
		return e
	}
	if err != nil {
		e.Fichier = "invalide"
		return e
	}
	defer f.Close()
	b, err := io.ReadAll(io.LimitReader(f, MaxEntretien+1))
	if err != nil || len(b) > MaxEntretien {
		e.Fichier = "invalide"
		return e
	}
	fic, err := analyserEntretien(b, now)
	if err != nil {
		e.Fichier = "invalide"
		return e
	}
	e.Fichier = "lu"
	evaluer(&e, fic, now)
	return e
}

func inconnu() Entretien {
	return Entretien{
		Sauvegarde:  EntSauvegarde{Niveau: NivNeutre, Etat: "inconnu"},
		Deploiement: EntDeploiement{Niveau: NivNeutre, Etat: "inconnu"},
		Systeme:     EntSysteme{Niveau: NivNeutre, Etat: "inconnu"},
		Redemarrage: EntRedemarrage{Niveau: NivNeutre, Etat: "inconnu"},
		Horloge:     EntHorloge{Niveau: NivNeutre, Etat: "inconnu"},
		Service:     EntService{Niveau: NivNeutre, Etat: "inconnu"},
		Dependances: EntDependances{Niveau: NivNeutre, Etat: "inconnu", Ecosystemes: []Ecosyst{}, Failles: []FailleDep{}},
		Actions: EntActions{Sauvegarde: EntAction{Etat: "aucune"}, Systeme: EntAction{Etat: "aucune"},
			Site: EntAction{Etat: "aucune"}},
	}
}

// analyserEntretien : décode et valide ; toute anomalie rend le fichier entier invalide.
func analyserEntretien(b []byte, now time.Time) (fichierEntretien, error) {
	var f fichierEntretien
	d := json.NewDecoder(bytes.NewReader(b))
	d.DisallowUnknownFields()
	if err := d.Decode(&f); err != nil {
		return f, errEntretien
	}
	if _, err := d.Token(); err != io.EOF {
		return f, errEntretien // rien après l'objet
	}
	if f.V != 1 {
		return f, errEntretien
	}
	lim := now.Add(avance).Unix()
	date := func(ts ...int64) bool {
		for _, t := range ts {
			if t < 0 || t > lim {
				return false
			}
		}
		return true
	}
	nombre := func(ns ...int64) bool {
		for _, n := range ns {
			if n < 0 || n > maxNombre {
				return false
			}
		}
		return true
	}
	if s := f.Sauvegarde; s != nil && (!date(s.Ecrit, s.Tentative, s.Reussite) || s.Ecrit == 0) {
		return f, errEntretien
	}
	if s := f.Deploiement; s != nil && (!date(s.Ecrit, s.Date) || s.Ecrit == 0 ||
		!reVersion.MatchString(s.Version) || !reCommit.MatchString(s.Commit)) {
		return f, errEntretien
	}
	if s := f.Systeme; s != nil && (!date(s.Ecrit) || s.Ecrit == 0 || !nombre(s.Maj, s.MajSecurite) ||
		s.MajSecurite > s.Maj || s.Retard < -1 || s.Retard > maxNombre) {
		return f, errEntretien
	}
	if s := f.Dependances; s != nil {
		if !date(s.Ecrit, s.Controle) || s.Ecrit == 0 || (s.Commit != "" && !reCommit.MatchString(s.Commit)) ||
			len(s.Ecosystemes) > 3 || len(s.Failles) > maxFailles {
			return f, errEntretien
		}
		vus := map[string]bool{}
		for _, x := range s.Ecosystemes {
			if !reEco.MatchString(x.Nom) || vus[x.Nom] || !nombre(x.Paquets, x.Failles) {
				return f, errEntretien
			}
			vus[x.Nom] = true
		}
		for _, x := range s.Failles {
			// Date d'acceptation au-delà de 2 ans (faute de frappe dans les exceptions) : section
			// ignorée, le reste du fichier vaut.
			if x.AccepteJusqua > now.Add(2*366*24*time.Hour).Unix() {
				f.Dependances = nil
				break
			}
			if !reEco.MatchString(x.Eco) || !rePaquetDep.MatchString(x.Paquet) || !reVersionDep.MatchString(x.Version) ||
				!reAvis.MatchString(x.Avis) || !reGravite.MatchString(x.Gravite) ||
				x.AccepteJusqua < 0 {
				return f, errEntretien
			}
		}
	}
	if s := f.Actions; s != nil {
		if !date(s.Ecrit) || s.Ecrit == 0 {
			return f, errEntretien
		}
		for _, x := range []*ficAction{s.Sauvegarde, s.Systeme, s.Site} {
			if x == nil {
				continue
			}
			// Un refus peut être noté avant toute action : état vide, sans date de début.
			if !date(x.Debut, x.Fin, x.Refus) || !nombre(x.Paquets) || !reVersionSite.MatchString(x.Version) ||
				!reEmpreinte.MatchString(x.Empreinte) || (x.Etat == "" && x.Debut != 0) ||
				(x.Etat != "" && (!reEtatAction.MatchString(x.Etat) || x.Debut == 0)) {
				return f, errEntretien
			}
		}
	}
	return f, nil
}

// action : état d'une action lu dans le fichier (nil : jamais lancée ni refusée).
func action(x *ficAction, n int64) EntAction {
	if x == nil {
		return EntAction{Etat: "aucune"}
	}
	a := EntAction{Etat: x.Etat, Debut: x.Debut, Fin: x.Fin, Refus: x.Refus, Paquets: x.Paquets,
		Redemarrage: x.Redemarrage, Version: x.Version, Empreinte: x.Empreinte}
	switch {
	case a.Etat == "":
		a.Etat = "aucune"
	case a.Etat == "en_cours" && n-a.Debut > int64(ActionInterrompue/time.Second):
		a.Etat = "interrompue"
	}
	return a
}

func evaluer(e *Entretien, f fichierEntretien, now time.Time) {
	n := now.Unix()
	vieux := func(t int64, d time.Duration) bool { return n-t > int64(d/time.Second) }
	if s := f.Sauvegarde; s != nil {
		e.Ecrit.Sauvegarde = s.Ecrit
		e.Sauvegarde = EntSauvegarde{Tentative: s.Tentative, Reussite: s.Reussite}
		switch {
		case !s.Reussie:
			e.Sauvegarde.Niveau, e.Sauvegarde.Etat = NivGrave, "echec"
		case s.Reussite == 0:
			e.Sauvegarde.Niveau, e.Sauvegarde.Etat = NivGrave, "aucune"
		case vieux(s.Reussite, SauvegardeGrave):
			e.Sauvegarde.Niveau, e.Sauvegarde.Etat = NivGrave, "ancienne"
		case vieux(s.Reussite, SauvegardeAttention):
			e.Sauvegarde.Niveau, e.Sauvegarde.Etat = NivAttention, "ancienne"
		default:
			e.Sauvegarde.Niveau, e.Sauvegarde.Etat = NivOK, "reussie"
		}
	}
	if s := f.Deploiement; s != nil {
		e.Ecrit.Deploiement = s.Ecrit
		e.Deploiement = EntDeploiement{Date: s.Date, Version: s.Version, Commit: s.Commit}
		switch {
		case s.Reussi && s.RetourArriere:
			e.Deploiement.Niveau, e.Deploiement.Etat = NivOK, "retour_arriere"
		case s.Reussi:
			e.Deploiement.Niveau, e.Deploiement.Etat = NivOK, "reussi"
		case s.RetourAuto:
			e.Deploiement.Niveau, e.Deploiement.Etat = NivAttention, "echec_retour_fait"
		default:
			e.Deploiement.Niveau, e.Deploiement.Etat = NivGrave, "echec"
		}
	}
	if s := f.Systeme; s != nil && !vieux(s.Ecrit, EntretienVieux) {
		e.Ecrit.Systeme = s.Ecrit
		e.Systeme = EntSysteme{Niveau: NivOK, Etat: "a_jour", Maj: s.Maj, MajSecurite: s.MajSecurite}
		if s.Maj > 0 {
			e.Systeme.Niveau, e.Systeme.Etat = NivAttention, "en_attente"
		}
		e.Redemarrage = EntRedemarrage{Niveau: NivOK, Etat: "non"}
		if s.Redemarrage {
			e.Redemarrage = EntRedemarrage{Niveau: NivAttention, Etat: "oui"}
		}
		if s.Horloge != nil {
			e.Horloge = EntHorloge{Niveau: NivGrave, Etat: "non"}
			if *s.Horloge {
				e.Horloge = EntHorloge{Niveau: NivOK, Etat: "oui"}
			}
		}
		switch {
		case s.Retard < 0:
			e.Service = EntService{Niveau: NivNeutre, Etat: "inconnu"}
		case s.Retard > 0:
			e.Service = EntService{Niveau: NivAttention, Etat: "en_retard", Retard: s.Retard}
		default:
			e.Service = EntService{Niveau: NivOK, Etat: "a_jour"}
		}
	}
	if s := f.Dependances; s != nil {
		e.Ecrit.Dependances = s.Ecrit
		d := EntDependances{Controle: s.Controle, Commit: s.Commit, EssaiRate: !s.Lu, Ecosystemes: []Ecosyst{}, Failles: []FailleDep{}}
		for _, x := range s.Ecosystemes {
			d.Ecosystemes = append(d.Ecosystemes, Ecosyst(x))
		}
		ouvertes := 0
		for _, x := range s.Failles {
			ok := x.AccepteJusqua > 0 && n < x.AccepteJusqua+24*3600 // jusqu'au jour dit compris
			if !ok {
				ouvertes++
			}
			d.Failles = append(d.Failles, FailleDep{Eco: x.Eco, Paquet: x.Paquet, Version: x.Version, Avis: x.Avis,
				Gravite: x.Gravite, AccepteJusqua: x.AccepteJusqua, Acceptee: ok})
		}
		switch {
		case ouvertes > 0:
			// Failles du dernier contrôle réussi (dependances.sh les garde si le suivant échoue).
			d.Niveau, d.Etat = NivGrave, "failles"
		case !s.Lu:
			// Réseau, réponse illisible ou hors délai : on ne sait pas. Jamais rouge à tort.
			d.Niveau, d.Etat = NivAttention, "injoignable"
		case s.Controle == 0 || vieux(s.Controle, DependancesVieux):
			d.Niveau, d.Etat = NivAttention, "ancien"
		case len(s.Failles) > 0:
			d.Niveau, d.Etat = NivOK, "acceptees"
		default:
			d.Niveau, d.Etat = NivOK, "aucune"
		}
		e.Dependances = d
	}
	if s := f.Actions; s != nil {
		e.Actions.Sauvegarde, e.Actions.Systeme, e.Actions.Site = action(s.Sauvegarde, n), action(s.Systeme, n), action(s.Site, n)
	}
}
