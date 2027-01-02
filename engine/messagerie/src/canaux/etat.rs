//! État d'un canal : ce qui est gardé sur l'appareil, et ce qui se relit à chaque lancement.
use super::{AuCoffre, Erreur, Geste, JOUR, Pas};
use crate::garde::{Secret, entier, liste, octets};
use crate::protocole::{Id, IdBoite, Jeton};
use serde_json::{Value, json};
use shhdrop_core::encoding::b64u;
use shhdrop_salon::{
    Avis, Canal, CleCanal, ClesBoite, DemandeCanal, Error, Fiche, IdentiteCompte, Recollage,
    Reponse, SecretAdministrateurs, Total, cles_boite, effacer_json, empreinte_lecteur,
    tirer_secret,
};
use std::collections::{BTreeMap, VecDeque};
use zeroize::Zeroizing;

pub(super) type Cle = Zeroizing<[u8; 32]>;

pub(super) struct CleGardee {
    pub v: u64,
    pub k: Cle,
    /// Heure où la suivante est arrivée.
    pub remplacee: Option<u64>,
}

/// Paire qui ouvre nos prochains colis.
#[derive(Clone)]
pub(super) struct Paire {
    pub numero: u32,
    pub alea: Cle,
}

impl Paire {
    pub fn neuve(numero: u32) -> Result<Self, Error> {
        let alea = tirer_secret()?;
        Ok(Self { numero, alea })
    }
}

pub(super) enum Phase {
    /// Photo et minuteur du canal neuf.
    Creer(Option<Vec<u8>>, u8),
    /// Demande d'entrée à déposer, par ce lien.
    Demander {
        lien: Zeroizing<[u8; 16]>,
        cle_reponse: Vec<u8>,
        entree: Vec<u8>,
    },
    /// Demande déposée à cette heure, ou canal du coffre pas encore lu sur ce téléphone.
    Attendre(u64),
    Membre,
    Quitter,
    Fermer,
    /// À effacer d'ici.
    Finie,
}

/// Avis suivant, envoyé ou sur le point de l'être : ses clés sont gardées avant lui.
pub(super) struct Changement {
    pub avis: Vec<u8>,
    pub k: Option<Cle>,
    pub a: Option<SecretAdministrateurs>,
    /// Gestes qu'il fait, les premiers de la file.
    pub gestes: usize,
    pub lien: bool,
    /// À envoyer, et la liste qu'il laisse ; perdus à la relance : refait.
    pub corps: Option<(Vec<u8>, Vec<Fiche>)>,
}

/// Publication à déposer.
pub(super) struct Sortante {
    pub depot: Id,
    pub id: Id,
    pub texte: Secret,
    pub depuis: u64,
}

pub(super) enum Attente {
    Rien,
    Rangement(u64),
    /// Remise d'un message : son rang, son identifiant et son heure.
    Remise(u64, u64, Id, u64),
    Jeton(u64),
    Coffre(u64),
    Requete(Id, Pas),
}

pub(super) struct Etat {
    pub c: Canal,
    pub boite: IdBoite,
    pub cles_boite: ClesBoite,
    pub ma_cle: CleCanal,
    pub jeton: Jeton,
    pub l: Jeton,

    pub phase: Phase,
    /// Avant le premier avis : celui du lien.
    pub nom: String,
    /// Par [`Etat::poser_avis`].
    avis: Option<(Vec<u8>, Avis)>,
    /// Clés des administrateurs de cet avis.
    pub chefs: Vec<[u8; 32]>,
    pub cles: Vec<CleGardee>,
    pub paire: Paire,
    /// Suivante, à déposer, et la dernière clé prise avec la précédente (0 : aucune, colis perdus).
    pub prochaine: Option<(Paire, u64)>,
    pub a: Option<SecretAdministrateurs>,
    pub curseur: u64,
    /// Publications montrées : identifiant et heure.
    pub vus: VecDeque<(Id, u64)>,
    pub gestes: VecDeque<Geste>,
    pub en_vol: Option<Changement>,
    pub sorties: VecDeque<Sortante>,
    pub mes: Vec<(Reponse, u64)>,
    pub mes_numero: u64,
    pub mes_dues: bool,
    pub totaux: (u64, Vec<Total>),
    pub totaux_depot: Option<Id>,
    pub lien_du: bool,
    /// Dernière clé remise à tous ceux qui l'attendaient.
    pub servie: u64,
    /// Au coffre privé, tel quel.
    pub au_coffre: bool,

    pub version: u64,
    pub attente: Attente,
    pub sale: bool,
    pub vif: Vif,
}

/// Numéro de la liste, dernière ligne lue, clés de remise.
pub type Remises = (u64, Option<Jeton>, BTreeMap<Jeton, Vec<u8>>);

/// Relu à chaque lancement.
#[derive(Default)]
pub(super) struct Vif {
    /// Réponses à l'app, une fois l'état gardé.
    pub reponses: Vec<(u64, Result<Option<Id>, Erreur>)>,
    /// Création ou demande d'entrée en cours.
    pub demande: Option<u64>,
    pub essais: u32,
    pub abonne: bool,
    /// Étape du transport en attente : rang et publication recollée.
    pub etape: Option<(u64, u64, Vec<u8>)>,
    /// Étape faite, à dire une fois l'état gardé.
    pub faite: Option<u64>,
    pub recollage: Recollage,
    /// Une publication attend une clé : le curseur gardé reste avant elle.
    pub troue: bool,
    /// La clé est arrivée : à relire depuis le curseur.
    pub reabonner: bool,
    /// Avis relu pour la publication en attente.
    pub relu: bool,
    pub avis_du: bool,
    pub pause: u64,
    pub echecs: u32,
    pub inconnues: u32,
    pub tour: u64,
    pub releve: u64,

    /// Clés de publication que le serveur garde pour ce canal ; rien d'un autre auteur ne se montre.
    pub inscrites: Vec<[u8; 32]>,
    /// Ma fiche et la clé du serveur, pour le bloc de mes publications.
    pub serveur: Option<(Fiche, Vec<u8>)>,
    pub suspendu: bool,
    pub partis: bool,
    pub fiches_voulues: bool,
    pub page: Vec<(bool, Fiche)>,
    /// Liste vérifiée de l'avis `n`, et ceux qui sont partis depuis.
    pub fiches: Option<(u64, Vec<Fiche>, Vec<Fiche>)>,
    pub ecarts: u32,
    pub remises: Option<Remises>,
    pub manquants_dus: bool,
    pub apres: Jeton,
    pub manquants: Vec<(Jeton, Vec<u8>)>,
    pub demandes_dues: bool,
    pub marque_demandes: u64,
    /// Toutes lues au moins une fois depuis l'ouverture.
    pub demandes_lues: bool,
    pub demandes: BTreeMap<Jeton, DemandeCanal>,
    pub reponses_dues: bool,
    pub marque_reponses: u64,
    pub blocs: BTreeMap<Jeton, Vec<u8>>,
    pub recues: BTreeMap<Jeton, (u64, Vec<Reponse>)>,
    pub totaux_a: u64,
}

impl Etat {
    pub fn nouveau(
        moi: &IdentiteCompte,
        c: Canal,
        phase: Phase,
        nom: String,
    ) -> Result<Self, Error> {
        let cles_boite = cles_boite(c.secret());
        let jeton = *moi.jeton_membre(c.secret())?;
        Ok(Self {
            boite: *cles_boite.boite(),
            cles_boite,
            ma_cle: moi.cle_canal(c.secret())?,
            jeton,
            l: empreinte_lecteur(&jeton),
            c,
            phase,
            nom,
            avis: None,
            chefs: Vec::new(),
            cles: Vec::new(),
            paire: Paire::neuve(0)?,
            prochaine: None,
            a: None,
            curseur: 0,
            vus: VecDeque::new(),
            gestes: VecDeque::new(),
            en_vol: None,
            sorties: VecDeque::new(),
            mes: Vec::new(),
            mes_numero: 0,
            mes_dues: false,
            totaux: (0, Vec::new()),
            totaux_depot: None,
            lien_du: false,
            servie: 0,
            au_coffre: false,
            version: 0,
            attente: Attente::Rien,
            sale: true,
            vif: Vif::default(),
        })
    }

    pub fn avis(&self) -> Option<&Avis> {
        self.avis.as_ref().map(|a| &a.1)
    }

    pub fn n(&self) -> u64 {
        self.avis().map_or(0, |a| a.n)
    }

    pub fn nom(&self) -> &str {
        self.avis().map_or(&self.nom, |a| &a.nom)
    }

    pub fn cle(&self, v: u64) -> Option<&Cle> {
        self.cles.iter().find(|k| k.v == v).map(|k| &k.k)
    }

    pub fn derniere(&self) -> u64 {
        self.cles.iter().map(|k| k.v).max().unwrap_or(0)
    }

    /// Nommé par la suite des administrateurs ; avec leur secret, de quoi agir.
    pub fn administre(&self) -> bool {
        self.chefs.contains(&self.ma_cle.publique())
    }

    pub fn poser_avis(&mut self, octets: Vec<u8>, avis: Avis) {
        self.chefs = avis.chaine.administrateurs(&self.c).unwrap_or_default();
        self.avis = Some((octets, avis));
    }

    /// Corps du départ : la clé d'un administrateur, que le serveur efface huit jours plus tard.
    pub fn depart(&self) -> Vec<u8> {
        let moi = self.administre().then_some(self.ma_cle.publique());
        moi.iter().flatten().copied().collect()
    }

    pub fn secret(&self) -> Option<&SecretAdministrateurs> {
        self.a.as_ref().filter(|_| self.administre())
    }

    pub fn prendre_cle(&mut self, v: u64, k: Cle, maintenant: u64) {
        if self.cle(v).is_none() {
            let remplacee = None;
            self.cles.push(CleGardee { v, k, remplacee });
        }
        let derniere = self.derniere();
        for x in self.cles.iter_mut().filter(|x| x.v < derniere) {
            x.remplacee.get_or_insert(maintenant);
        }
    }

    /// Ce qui a plus de sept jours s'en va.
    pub fn vieillir(&mut self, maintenant: u64) {
        let vieux = |t: u64| t + 7 * JOUR <= maintenant;
        let avant = (self.cles.len(), self.vus.len(), self.mes.len());
        self.cles.retain(|k| !k.remplacee.is_some_and(vieux));
        self.vus.retain(|x| !vieux(x.1));
        self.mes.retain(|x| !vieux(x.1));
        self.sale |= avant != (self.cles.len(), self.vus.len(), self.mes.len());
        let sorties = self.sorties.len();
        self.sorties.retain(|s| !vieux(s.depuis));
        self.sale |= sorties != self.sorties.len();
    }

    pub fn coffre(&self) -> AuCoffre {
        AuCoffre {
            s: Zeroizing::new(*self.c.secret()),
            fondateur: *self.c.fondateur(),
            a: self.a.clone(),
        }
    }

    pub fn en_octets(&self, compte: &str) -> Secret {
        let phase = match &self.phase {
            Phase::Creer(photo, minuteur) => {
                json!(["creer", photo.as_ref().map(|p| b64u(p)), minuteur])
            }
            Phase::Demander {
                lien,
                cle_reponse,
                entree,
            } => json!(["demander", b64u(&**lien), b64u(cle_reponse), b64u(entree)]),
            Phase::Attendre(t) => json!(["attendre", t]),
            Phase::Membre => json!(["membre"]),
            Phase::Quitter | Phase::Finie => json!(["quitter"]),
            Phase::Fermer => json!(["fermer"]),
        };
        let paire = |p: &Paire| json!([p.numero, b64u(&*p.alea)]);
        let secret = |a: &SecretAdministrateurs| json!([a.rang, b64u(&*a.a)]);
        let prochaine = self.prochaine.as_ref();
        let en_vol = self.en_vol.as_ref().map(|x| {
            let k = x.k.as_ref().map(|k| b64u(&**k));
            let a = x.a.as_ref().map(secret);
            json!([b64u(&x.avis), k, a, x.gestes, x.lien])
        });
        let mes = self.mes.iter();
        let mes = mes.map(|(r, t)| json!([b64u(&r.cible), r.emojis, r.choix, t]));
        let totaux = self.totaux.1.iter();
        let totaux = totaux.map(|t| json!([b64u(&t.cible), t.emojis, t.choix]));
        let sorties = self.sorties.iter();
        let sorties =
            sorties.map(|s| json!([b64u(&s.depot), b64u(&s.id), b64u(&s.texte), s.depuis]));
        let cles = self.cles.iter();
        let cles = cles.map(|k| json!([k.v, b64u(&*k.k), k.remplacee]));
        let vus = self.vus.iter().map(|(id, t)| json!([b64u(id), t]));
        let mut v = json!({
            "canal": 1,
            "c": compte,
            "s": b64u(self.c.secret()),
            "fondateur": b64u(self.c.fondateur()),
            "phase": phase,
            "nom": self.nom,
            "avis": self.avis.as_ref().map(|a| b64u(&a.0)),
            "cles": cles.collect::<Vec<_>>(),
            "paire": paire(&self.paire),
            "prochaine": prochaine.map(|(p, lu)| json!([paire(p), lu])),
            "a": self.a.as_ref().map(secret),
            "curseur": self.curseur,
            "vus": vus.collect::<Vec<_>>(),
            "gestes": self.gestes.iter().map(Geste::en_json).collect::<Vec<_>>(),
            "en_vol": en_vol,
            "sorties": sorties.collect::<Vec<_>>(),
            "mes": mes.collect::<Vec<_>>(),
            "mes_numero": self.mes_numero,
            "mes_dues": self.mes_dues,
            "totaux": [json!(self.totaux.0), totaux.collect::<Vec<_>>()],
            "totaux_depot": self.totaux_depot.map(|x| b64u(&x)),
            "lien_du": self.lien_du,
            "servie": self.servie,
            "au_coffre": self.au_coffre,
        });
        let o = Zeroizing::new(serde_json::to_vec(&v).unwrap_or_default());
        effacer_json(&mut v);
        o
    }

    /// Enregistrement du canal `v` ; `None` : illisible, le canal revient par le coffre.
    pub fn de_json(moi: &IdentiteCompte, v: &Value) -> Option<Self> {
        let c = Canal::nouveau(&fixe(v.get("s")?)?, fixe(v.get("fondateur")?)?);
        let p = v.get("phase")?;
        let phase = match p.get(0)?.as_str()? {
            "creer" => Phase::Creer(
                ou_rien(p.get(1)?, octets)?,
                u8::try_from(entier(p.get(2)?)?).ok()?,
            ),
            "demander" => Phase::Demander {
                lien: Zeroizing::new(fixe(p.get(1)?)?),
                cle_reponse: octets(p.get(2)?)?,
                entree: octets(p.get(3)?)?,
            },
            "attendre" => Phase::Attendre(entier(p.get(1)?)?),
            "membre" => Phase::Membre,
            "quitter" => Phase::Quitter,
            "fermer" => Phase::Fermer,
            _ => return None,
        };
        let avis = ou_rien(v.get("avis")?, octets)?;
        let avis = match avis {
            Some(o) => Some((o.clone(), Avis::ouvrir(&c, &o, None).ok()?)),
            None => None,
        };
        let paire = |v: &Value| {
            Some(Paire {
                numero: u32::try_from(entier(v.get(0)?)?).ok()?,
                alea: Zeroizing::new(fixe(v.get(1)?)?),
            })
        };
        let secret = |v: &Value| {
            Some(SecretAdministrateurs {
                rang: u8::try_from(entier(v.get(0)?)?).ok()?,
                a: Zeroizing::new(fixe(v.get(1)?)?),
            })
        };
        let cle = |v: &Value| {
            Some(CleGardee {
                v: entier(v.get(0)?)?,
                k: Zeroizing::new(fixe(v.get(1)?)?),
                remplacee: ou_rien(v.get(2)?, entier)?,
            })
        };
        let en_vol = |v: &Value| {
            Some(Changement {
                avis: octets(v.get(0)?)?,
                k: ou_rien(v.get(1)?, fixe)?.map(Zeroizing::new),
                a: ou_rien(v.get(2)?, secret)?,
                gestes: usize::try_from(entier(v.get(3)?)?).ok()?,
                lien: v.get(4)?.as_bool()?,
                corps: None,
            })
        };
        let sortie = |v: &Value| {
            Some(Sortante {
                depot: fixe(v.get(0)?)?,
                id: fixe(v.get(1)?)?,
                texte: Zeroizing::new(octets(v.get(2)?)?),
                depuis: entier(v.get(3)?)?,
            })
        };
        let petits = |v: &Value| u8::try_from(entier(v)?).ok();
        let moyens = |v: &Value| u16::try_from(entier(v)?).ok();
        let mien = |v: &Value| {
            let r = Reponse {
                cible: fixe(v.get(0)?)?,
                emojis: liste(v.get(1)?, |x| Some(x.as_str()?.to_owned()))?,
                choix: liste(v.get(2)?, petits)?,
            };
            Some((r, entier(v.get(3)?)?))
        };
        let emoji = |v: &Value| Some((v.get(0)?.as_str()?.to_owned(), moyens(v.get(1)?)?));
        let total = |v: &Value| {
            Some(Total {
                cible: fixe(v.get(0)?)?,
                emojis: liste(v.get(1)?, emoji)?,
                choix: liste(v.get(2)?, moyens)?,
            })
        };
        let vu = |v: &Value| Some((fixe(v.get(0)?)?, entier(v.get(1)?)?));
        let prochaine = |v: &Value| Some((paire(v.get(0)?)?, entier(v.get(1)?)?));
        let t = v.get("totaux")?;
        let vrai = |k: &str| v.get(k)?.as_bool();
        let nom = v.get("nom")?.as_str()?.to_owned();
        let neuf = Self::nouveau(moi, c, phase, nom).ok()?;
        let mut e = Self {
            cles: liste(v.get("cles")?, cle)?,
            paire: paire(v.get("paire")?)?,
            prochaine: ou_rien(v.get("prochaine")?, prochaine)?,
            a: ou_rien(v.get("a")?, secret)?,
            curseur: entier(v.get("curseur")?)?,
            vus: liste(v.get("vus")?, vu)?.into(),
            gestes: liste(v.get("gestes")?, Geste::de_json)?.into(),
            en_vol: ou_rien(v.get("en_vol")?, en_vol)?,
            sorties: liste(v.get("sorties")?, sortie)?.into(),
            mes: liste(v.get("mes")?, mien)?,
            mes_numero: entier(v.get("mes_numero")?)?,
            mes_dues: vrai("mes_dues")?,
            totaux: (entier(t.get(0)?)?, liste(t.get(1)?, total)?),
            totaux_depot: ou_rien(v.get("totaux_depot")?, fixe)?,
            lien_du: vrai("lien_du")?,
            servie: entier(v.get("servie")?)?,
            au_coffre: vrai("au_coffre")?,
            ..neuf
        };
        if let Some((octets, avis)) = avis {
            e.poser_avis(octets, avis);
        }
        e.sale = false;
        Some(e)
    }
}

pub(super) fn fixe<const N: usize>(v: &Value) -> Option<[u8; N]> {
    octets(v)?.try_into().ok()
}

fn ou_rien<T>(v: &Value, f: impl Fn(&Value) -> Option<T>) -> Option<Option<T>> {
    match v {
        Value::Null => Some(None),
        v => f(v).map(Some),
    }
}

impl Geste {
    fn en_json(&self) -> Value {
        match self {
            Geste::Accepter(l) => json!(["accepter", b64u(l)]),
            Geste::Refuser(l) => json!(["refuser", b64u(l)]),
            Geste::Retirer(l) => json!(["retirer", b64u(l)]),
            Geste::Nommer(l, oui) => json!(["nommer", b64u(l), oui]),
            Geste::Nom(x) => json!(["nom", x]),
            Geste::Photo(x) => json!(["photo", x.as_ref().map(|x| b64u(x))]),
            Geste::Minuteur(m) => json!(["minuteur", m]),
            Geste::Lien(fin) => json!(["lien", fin]),
        }
    }

    fn de_json(v: &Value) -> Option<Self> {
        let x = v.get(1)?;
        Some(match v.get(0)?.as_str()? {
            "accepter" => Geste::Accepter(fixe(x)?),
            "refuser" => Geste::Refuser(fixe(x)?),
            "retirer" => Geste::Retirer(fixe(x)?),
            "nommer" => Geste::Nommer(fixe(x)?, v.get(2)?.as_bool()?),
            "nom" => Geste::Nom(x.as_str()?.to_owned()),
            "photo" => Geste::Photo(ou_rien(x, octets)?),
            "minuteur" => Geste::Minuteur(u8::try_from(entier(x)?).ok()?),
            "lien" => Geste::Lien(match x {
                Value::Null => None,
                x => Some(u32::try_from(entier(x)?).ok()?),
            }),
            _ => return None,
        })
    }
}
