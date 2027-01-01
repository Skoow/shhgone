//! Contenu d'un groupe : texte, réponse, modification, réactions, suppression, captures, sondage.
//!
//! Un membre ne change que ce qu'il a écrit lui-même : l'auteur de chaque message est prouvé par MLS,
//! et chaque app le compare à celui de la ligne visée. Le reste (messages protégés,
//! questions) n'existe pas encore dans un groupe : ignoré s'il arrive.
//!
//! **Fichiers** : les mêmes qu'à deux ; le serveur les garde jusqu'à ce que chaque membre du moment l'ait
//! reçu, 7 jours au plus (24 h pour un document). « A enregistré la photo » ne se montre qu'à son auteur.
//!
//! **Effacement** (D42-207) : le minuteur part chez tous quand tous les membres présents à l'arrivée
//! du message l'ont vu, 7 jours au plus. Un accusé vaut « vu jusque-là » : le dernier message vu de
//! chaque auteur. Un membre parti ne compte plus.
use super::*;
use crate::fil::{Invite, Membre, Sondage};
use crate::garde::PreuveCanal;
use shhdrop_salon::{self as salon, VOTE_MAX_MS};

/// Sortes de réactions gardées par message.
const SORTES_MAX: usize = 20;

/// Une réaction à soi par membre, et autant de celles déjà posées par d'autres (D42-206).
fn reagir(l: &mut Vec<(Ik, String)>, ik: Ik, emoji: &str) {
    if let Some(i) = l.iter().position(|(k, e)| *k == ik && e == emoji) {
        l.remove(i);
        return;
    }
    let d_un_autre = |l: &[(Ik, String)], e: &str| l.iter().any(|(k, x)| *k != ik && x == e);
    if !d_un_autre(l, emoji) {
        let autres = l.clone();
        l.retain(|(k, e)| *k != ik || d_un_autre(&autres, e));
        let sortes: BTreeSet<&str> = l.iter().map(|(_, e)| e.as_str()).collect();
        if sortes.len() >= SORTES_MAX {
            return;
        }
    }
    l.push((ik, emoji.to_owned()));
}

impl Discussion {
    /// Membre `ik` ayant à voir la ligne `n`, et l'ayant vue.
    fn attendu(&self, n: u64, l: &Ligne, ik: &Ik, m: &Membre) -> Option<bool> {
        // L'auteur d'un sondage attend le résultat comme les autres.
        let auteur = l.auteur == Some(*ik) || l.moi && m.moi;
        let auteur = auteur && !matches!(l.corps, Corps::Sondage(_));
        (!auteur && m.depuis <= n).then(|| match &l.corps {
            Corps::Sondage(s) => s.vus.contains(ik),
            _ => n < if l.moi { m.vu_miens } else { m.vu },
        })
    }

    pub(super) fn vu_par_un(&self, id: &Id) -> bool {
        let (Some(l), Some(n)) = (&self.fil.groupe, self.fil.par_id.get(id)) else {
            return false;
        };
        let ligne = &self.fil.lignes[n];
        l.iter()
            .any(|(ik, m)| self.attendu(*n, ligne, ik, m) == Some(true))
    }

    /// Membres qui ont vu le message, sauf ceux qui ont coupé leurs « Vu ».
    pub(super) fn vu_par(&self, id: &Id) -> Vec<Ik> {
        let (Some(l), Some(n)) = (&self.fil.groupe, self.fil.par_id.get(id)) else {
            return Vec::new();
        };
        let ligne = &self.fil.lignes[n];
        let vu = |(ik, m): (&Ik, &Membre)| {
            let montre = !m.moi && !m.discret && self.attendu(*n, ligne, ik, m) == Some(true);
            montre.then_some(*ik)
        };
        l.iter().filter_map(vu).collect()
    }

    /// Le minuteur des messages que tous ont vus part à `heure`.
    fn compter(&mut self, cx: &Cx, heure: u64) {
        if self.fil.canal {
            return self.compter_canal();
        }
        let Some(membres) = self.fil.groupe.as_ref().filter(|l| !l.is_empty()) else {
            return;
        };
        let vus = self.fil.lignes.iter().filter(|(n, l)| {
            let attend = l.vu.is_none() && l.etat != Etat::NonVu;
            attend && (membres.iter()).all(|(ik, m)| self.attendu(**n, l, ik, m) != Some(false))
        });
        for id in vus.map(|(_, l)| l.id).collect::<Vec<_>>() {
            if let Some(l) = self.fil.changer(&id) {
                l.vu = Some(heure.clamp(l.heure, cx.maintenant.max(l.heure)));
            }
        }
    }

    /// Publications : leur durée part de leur heure, un sondage de la fin du vote.
    fn compter_canal(&mut self) {
        let attend = |l: &&Ligne| l.vu.is_none() && l.etat != Etat::NonVu;
        let l = self.fil.lignes.values().filter(attend).map(|l| l.id);
        for id in l.collect::<Vec<_>>() {
            if let Some(l) = self.fil.changer(&id) {
                l.vu = Some(match &l.corps {
                    Corps::Sondage(s) => s.fin.max(l.heure),
                    _ => l.heure,
                });
            }
        }
    }

    pub(super) fn en_canal(&mut self, moi: Ik) {
        if !self.fil.canal {
            self.fil.canal = true;
            self.moi_membre(&moi);
            self.fil.tete_touchee = true;
        }
    }

    pub(super) fn membres(&mut self, cx: &Cx, moi: Ik, l: &[Ik]) {
        let depuis = match self.fil.groupe {
            Some(_) => self.fil.suivant(),
            None => 0,
        };
        let avant = self.fil.groupe.take().unwrap_or_default();
        let membre = |ik: &Ik| {
            let neuf = Membre {
                // Ce que j'ai reçu m'attend toujours.
                depuis: if *ik == moi { 0 } else { depuis },
                moi: *ik == moi,
                ..Membre::default()
            };
            (*ik, avant.get(ik).copied().unwrap_or(neuf))
        };
        let neufs: BTreeMap<Ik, Membre> = l.iter().map(membre).collect();
        self.fil.tete_touchee |= neufs != avant;
        self.fil.groupe = Some(neufs);
        self.compter(cx, cx.maintenant);
    }

    // ------------------------------------------------------------ mes gestes

    pub(super) fn neuf_groupe(
        &mut self,
        cx: &Cx,
        quoi: Neuf,
        minuteur: u8,
    ) -> Result<Option<Id>, Refus> {
        let (question, reponses, plusieurs, cache, duree_ms) = match quoi {
            Neuf::Texte { .. } | Neuf::Fichier { .. } | Neuf::Gros { .. } => {
                let r = self.neuf(cx, quoi, minuteur)?;
                if self.fil.canal {
                    self.compter_canal();
                }
                return Ok(r);
            }
            Neuf::Sondage {
                question,
                reponses,
                plusieurs,
                cache,
                duree_ms,
            } => (question, reponses, plusieurs, cache, duree_ms),
            _ => return Err(Refus::Interdit),
        };
        if !MINUTEURS_ENVOI.contains(&minuteur) {
            return Err(Refus::MinuteurRefuse);
        }
        if self.fil.sortie.len() >= SORTIE_MAX {
            return Err(Refus::Pleine);
        }
        let id = neuf()?;
        let question = preparer(&question)?;
        let reponses = reponses.iter().map(|r| preparer(r));
        let reponses = reponses.collect::<Result<Vec<_>, _>>()?;
        let fin = cx.maintenant.saturating_add(duree_ms.min(VOTE_MAX_MS));
        let message = MessageConv::Sondage(salon::Sondage {
            question: question.to_string(),
            reponses: reponses.iter().map(|r| r.to_string()).collect(),
            plusieurs,
            cache,
            fin_ms: fin,
        });
        let donnees = enveloppe_conv(cx, id, message)?;
        let corps = Corps::Sondage(Box::new(Sondage {
            question,
            reponses,
            plusieurs,
            cache,
            fin,
            voix: BTreeMap::new(),
            vus: BTreeSet::new(),
        }));
        self.envoyer(cx, id, corps, Some(donnees), minuteur);
        if self.fil.canal {
            self.compter_canal();
        }
        Ok(Some(id))
    }

    pub(super) fn agir_groupe(
        &mut self,
        cx: &Cx,
        moi: Ik,
        id: Id,
        acte: Acte,
    ) -> Result<(), Refus> {
        let t = cx.maintenant;
        match acte {
            Acte::Reagir(emoji) => {
                let l = self.ligne(&id)?;
                if !l.reagissable() {
                    return Err(Refus::Interdit);
                }
                let minuteur = minuteur_geste(l);
                let message = Message::Reaction {
                    cible: id,
                    emoji: emoji.clone(),
                };
                let donnees = enveloppe(neuf()?, t, message).map_err(Refus::Moteur)?;
                if let Some(l) = self.fil.changer(&id) {
                    reagir(&mut l.reactions, moi, &emoji);
                }
                self.fil.sortir(Some(id), ecrire(donnees, minuteur));
            }
            Acte::Voter(choix) => {
                let Corps::Sondage(s) = &self.ligne(&id)?.corps else {
                    return Err(Refus::Interdit);
                };
                let mut s = s.clone();
                if s.fini(t) || !s.voter(moi, &choix) {
                    return Err(Refus::Interdit);
                }
                let vote = MessageConv::Vote { cible: id, choix };
                let donnees = enveloppe_conv(cx, neuf()?, vote)?;
                if let Some(l) = self.fil.changer(&id) {
                    l.corps = Corps::Sondage(s);
                }
                self.fil.sortir(Some(id), ecrire(donnees, SEPT_JOURS));
            }
            Acte::Modifier(_) if self.vu_par_un(&id) => return Err(Refus::Interdit),
            Acte::Supprimer { pour_deux: true } if !self.ligne(&id)?.moi => {
                return Err(Refus::Interdit);
            }
            Acte::Modifier(_)
            | Acte::Supprimer { .. }
            | Acte::Epingler(_)
            | Acte::Telecharger
            | Acte::Arreter
            | Acte::Enregistree => return self.agir(cx, id, acte),
            _ => return Err(Refus::Interdit),
        }
        Ok(())
    }

    /// Tout ce qui précède le dernier message de `ids` est vu aussi. Le résultat d'un sondage se voit à
    /// part, une fois le vote fini.
    pub(super) fn vus_groupe(&mut self, cx: &Cx, moi: Ik, ids: Vec<Id>, discret: bool) {
        let numeros = ids.iter().filter_map(|id| self.fil.par_id.get(id));
        let numeros: Vec<u64> = numeros.copied().collect();
        let jusque = numeros.iter().max().map_or(0, |n| n + 1);
        let avant = self.moi_membre(&moi).vu;
        let mut derniers = BTreeMap::new();
        for (_, l) in self.fil.lignes.range(avant..jusque.max(avant)) {
            if let Some(a) = l.auteur.filter(|_| !l.corps.systeme()) {
                derniers.insert(a, l.id);
            }
        }
        let mut a_dire: Vec<Id> = derniers.into_values().collect();
        for n in &numeros {
            if let Some(l) = self.fil.lignes.get(n)
                && let Corps::Sondage(s) = &l.corps
                && s.fini(cx.maintenant)
                && !s.vus.contains(&moi)
                && !a_dire.contains(&l.id)
            {
                a_dire.push(l.id);
            }
        }
        for ids in a_dire.chunks(IDS_MAX) {
            let l = ids.to_vec();
            let vu = neuf().and_then(|id| match discret {
                true => enveloppe_conv(cx, id, MessageConv::VuDiscret { ids: l }),
                false => {
                    enveloppe(id, cx.maintenant, Message::Vu { ids: l }).map_err(Refus::Moteur)
                }
            });
            // Seul l'aléa du système peut manquer : redit à la lecture suivante.
            let Ok(vu) = vu else {
                return;
            };
            self.fil.sortir(None, ecrire(vu, SEPT_JOURS));
        }
        for id in &a_dire {
            self.resultat_vu(cx, moi, id);
        }
        let lues = self.fil.lignes.range(..jusque).filter(|(_, l)| l.non_lu);
        for id in lues.map(|(_, l)| l.id).collect::<Vec<_>>() {
            if let Some(l) = self.fil.changer(&id) {
                l.non_lu = false;
            }
        }
        if jusque > avant {
            self.moi_membre(&moi).vu = jusque;
            self.fil.tete_touchee = true;
        }
        self.compter(cx, cx.maintenant);
    }

    fn moi_membre(&mut self, moi: &Ik) -> &mut Membre {
        let l = self.fil.groupe.get_or_insert_default();
        let m = l.entry(*moi).or_default();
        m.moi = true;
        m
    }

    fn resultat_vu(&mut self, cx: &Cx, ik: Ik, id: &Id) {
        if let Some(Corps::Sondage(s)) = self.fil.ligne(id).map(|l| &l.corps)
            && s.fini(cx.maintenant)
            && !s.vus.contains(&ik)
            && let Some(Corps::Sondage(s)) = self.fil.changer(id).map(|l| &mut l.corps)
        {
            s.vus.insert(ik);
        }
    }

    // ------------------------------------------------------------ messages reçus

    pub(super) fn recevoir_groupe(
        &mut self,
        cx: &Cx,
        de: Auteur,
        donnees: &[u8],
        minuteur: u8,
        preuve: Option<PreuveCanal>,
    ) {
        self.fil.groupe.get_or_insert_default();
        match decoder_conv(donnees) {
            Ok(Some(e)) => {
                let id = e.id;
                self.recu_conv(cx, de, e, minuteur);
                self.garder_preuve(de, &id, preuve);
            }
            Ok(None) => {
                if let Ok(e) = decoder(donnees) {
                    let id = match &e.message {
                        Message::Modif { cible, .. } => *cible,
                        _ => e.id,
                    };
                    self.recu_salon(cx, de, e.id, e.heure_ms, e.message, minuteur);
                    self.garder_preuve(de, &id, preuve);
                }
            }
            Err(_) => {}
        }
        if self.fil.canal {
            self.compter_canal();
        }
    }

    /// Preuve de la publication montrée : la dernière modification, s'il y en a une.
    fn garder_preuve(&mut self, de: Auteur, id: &Id, preuve: Option<PreuveCanal>) {
        if preuve.is_some()
            && self.sien(de, id)
            && let Some(l) = self.fil.changer(id)
        {
            l.preuve = preuve;
        }
    }

    fn connue(&self, id: &Id) -> bool {
        self.fil.par_id.contains_key(id) || self.fil.passes.contains(id)
    }

    fn arrivee_de(&mut self, cx: &Cx, de: Auteur, id: Id, heure: u64, corps: Corps, minuteur: u8) {
        if de.bloque || self.connue(&id) {
            return;
        }
        self.arrive(
            cx,
            Ligne {
                id,
                moi: false,
                heure: heure.min(cx.maintenant),
                depuis: cx.maintenant,
                minuteur,
                non_lu: !corps.systeme(),
                corps,
                etat: Etat::Recu,
                modifie: false,
                vu: None,
                vu_discret: false,
                ma_reaction: None,
                sa_reaction: None,
                auteur: Some(de.ik),
                reactions: Vec::new(),
                geste: false,
                preuve: None,
                epingle: None,
                note: None,
            },
        );
    }

    fn sien(&self, de: Auteur, id: &Id) -> bool {
        (self.fil.ligne(id)).is_some_and(|l| l.auteur == Some(de.ik) && !l.corps.systeme())
    }

    fn recu_salon(&mut self, cx: &Cx, de: Auteur, id: Id, heure: u64, m: Message, minuteur: u8) {
        let texte = |x, cite| {
            let x = Zeroizing::new(x);
            Corps::Texte { x, cite }
        };
        match m {
            Message::Texte { x } | Message::Inconnu { x: Some(x), .. } => {
                self.arrivee_de(cx, de, id, heure, texte(x, None), minuteur)
            }
            Message::Reponse { cible, x } => {
                self.arrivee_de(cx, de, id, heure, texte(x, Some(cible)), minuteur)
            }
            Message::Modif { cible, x } => {
                let x = Zeroizing::new(x);
                let canal = self.fil.canal;
                let lu = |l: &Ligne| !canal && (!l.non_lu || l.vu.is_some());
                if self.sien(de, &cible)
                    && !self.fil.ligne(&cible).is_some_and(lu)
                    && let Some(l) = self.fil.changer(&cible)
                    && let Corps::Texte { x: avant, .. } = &mut l.corps
                {
                    *avant = x;
                    l.modifie = true;
                }
            }
            Message::Reaction { cible, emoji } => {
                let permise = !de.bloque && !self.connue(&id);
                if permise
                    && self.fil.ligne(&cible).is_some_and(Ligne::reagissable)
                    && let Some(l) = self.fil.changer(&cible)
                {
                    reagir(&mut l.reactions, de.ik, &emoji);
                    self.fil.passe(id);
                }
            }
            Message::Retrait { cible } if self.sien(de, &cible) => {
                self.retirer(&cible);
            }
            m @ Message::Piece { .. } => {
                if let Some(p) = piece(m).filter(|p| !self.fil.nomme(&p.piece)) {
                    self.arrivee_de(cx, de, id, heure, Corps::Piece(Box::new(p)), minuteur);
                }
            }
            Message::PieceTelechargee { ids } => {
                if let [cible] = ids[..] {
                    let corps = Corps::Enregistree { cible };
                    let mienne = |l: &Ligne| l.moi && matches!(l.corps, Corps::Piece(_));
                    let deja = |l: &Ligne| l.corps == corps && l.auteur == Some(de.ik);
                    if self.fil.ligne(&cible).is_some_and(mienne)
                        && !self.fil.lignes.values().any(deja)
                    {
                        self.arrivee_de(cx, de, id, heure, corps, SEPT_JOURS);
                        self.chez_tous(&cible);
                    }
                }
            }
            Message::Vu { ids } => self.lus_groupe(cx, de, &ids, heure, false),
            _ => {}
        }
    }

    /// Mon gros fichier est chez tous les membres : plus rien à renvoyer.
    fn chez_tous(&mut self, cible: &Id) {
        let corps = Corps::Enregistree { cible: *cible };
        let l = self.fil.lignes.values().filter(|l| l.corps == corps);
        let ont: BTreeSet<Ik> = l.filter_map(|l| l.auteur).collect();
        let g = self.fil.groupe.iter().flatten();
        if g.filter(|x| !x.1.moi).all(|(ik, _)| ont.contains(ik)) {
            self.fil.telechargee(cible);
        }
    }

    fn recu_conv(&mut self, cx: &Cx, de: Auteur, e: EnveloppeConv, minuteur: u8) {
        match e.message {
            MessageConv::VuDiscret { ids } => self.lus_groupe(cx, de, &ids, e.heure_ms, true),
            MessageConv::GroupeCandidat { ik, acces, nom } if !de.bloque => {
                let du_meme = |l: &&Ligne| {
                    let quoi = match &l.corps {
                        Corps::Invitation { quoi, .. } => quoi,
                        _ => return false,
                    };
                    l.auteur == Some(de.ik)
                        && matches!(quoi, Invite::Candidat { ik: k, .. } if *k == ik)
                };
                let avant = self.fil.lignes.values().find(du_meme).map(|l| l.id);
                if !self.connue(&e.id)
                    && let Some(id) = avant
                {
                    self.retirer(&id);
                }
                let nom = Zeroizing::new(nom);
                let quoi = Invite::Candidat { ik, acces };
                let corps = Corps::Invitation { nom, quoi };
                self.arrivee_de(cx, de, e.id, e.heure_ms, corps, minuteur);
            }
            MessageConv::Epingle { cible, pose } if !de.bloque && !self.connue(&e.id) => {
                self.epingle_recue(cx, Some(de.ik), e.heure_ms, cible, pose);
                self.fil.passe(e.id);
            }
            MessageConv::Nettoyage => {
                let siennes = self.fil.lignes.values().filter(|l| self.sien(de, &l.id));
                for id in siennes.map(|l| l.id).collect::<Vec<_>>() {
                    self.retirer(&id);
                }
            }
            MessageConv::Capture(quoi) => {
                let corps = Corps::Capture { quoi, fois: 1 };
                self.arrivee_de(cx, de, e.id, e.heure_ms, corps, SEPT_JOURS);
            }
            MessageConv::Sondage(s) => {
                let corps = Corps::Sondage(Box::new(Sondage {
                    question: Zeroizing::new(s.question),
                    reponses: s.reponses.into_iter().map(Zeroizing::new).collect(),
                    plusieurs: s.plusieurs,
                    cache: s.cache,
                    // Une heure d'envoi inventée n'allonge rien.
                    fin: s.fin_ms.min(cx.maintenant.saturating_add(VOTE_MAX_MS)),
                    voix: BTreeMap::new(),
                    vus: BTreeSet::new(),
                }));
                self.arrivee_de(cx, de, e.id, e.heure_ms, corps, minuteur);
            }
            MessageConv::Vote { cible, choix } if !de.bloque && !self.connue(&e.id) => {
                // L'heure du vote : une app fermée pendant la fin compte comme les autres.
                let ouvert = |s: &Sondage| e.heure_ms < s.fin;
                if let Some(l) = self.fil.changer(&cible)
                    && let Corps::Sondage(s) = &mut l.corps
                    && ouvert(s)
                {
                    s.voter(de.ik, &choix);
                    self.fil.passe(e.id);
                }
            }
            _ => {}
        }
    }

    /// `ids` : dernier message vu de chaque auteur.
    fn lus_groupe(&mut self, cx: &Cx, de: Auteur, ids: &[Id], heure: u64, discret: bool) {
        for id in ids {
            let Some(&n) = self.fil.par_id.get(id) else {
                continue;
            };
            let mien = self.fil.lignes[&n].moi;
            self.resultat_vu(cx, de.ik, id);
            let l = self.fil.groupe.get_or_insert_default();
            if let Some(m) = l.get_mut(&de.ik) {
                if mien {
                    m.vu_miens = m.vu_miens.max(n + 1);
                }
                m.vu = m.vu.max(n + 1);
                m.discret = discret;
                self.fil.tete_touchee = true;
            }
        }
        self.compter(cx, heure);
    }
}
