//! Groupes à administrateurs (README, « Groupes » ; règles d'un Commit : `groupe_conv.rs` d'`engine/salon`).
use super::*;
use shhdrop_salon::{
    FicheGroupe, Graine, MEMBRES_MAX, creer_groupe, d_un_commit, empreinte_lecteur,
};

/// Notre clé d'un groupe est renouvelée une fois par jour, pas chaque heure : 200 membres le font.
pub(super) fn periode(g: &Conv) -> u64 {
    if g.groupe.is_some() { JOUR } else { HEURE }
}

/// Enregistrement `g` d'un groupe, sans rien de plus.
pub(super) fn vierge(g: Conv) -> Conv {
    Conv {
        profil: false,
        groupe: Some(Groupe::default()),
        ..g
    }
}

/// Message de départ, scellé pour le groupe.
pub(super) fn depart(cx: &Cx) -> Result<Secret, Error> {
    encoder(&Enveloppe {
        id: nouvel_id()?,
        heure_ms: cx.maintenant,
        regle: Regle::Desactive,
        message: Message::Depart,
    })
}

/// Départ du dernier administrateur (conception messagerie §8 bis).
pub(super) enum Succession {
    /// D'autres administrent.
    Inutile,
    /// Plus personne d'autre.
    Seuls,
    A(Ik),
}

fn nommer(ik: Ik) -> GesteGroupe {
    GesteGroupe::Nommer {
        ik,
        administrateur: true,
    }
}

/// Ce qu'un groupe doit encore, une fois à jour ; rien pour une discussion à deux.
pub(super) fn pas_dus(x: &Conv) -> VecDeque<Pas> {
    let Some(y) = &x.groupe else {
        return VecDeque::new();
    };
    let reponses = !(y.reponses.is_empty() || y.lecteurs_dus || x.point_du);
    let dus = [
        (y.lecteurs_dus, Pas::Lecteurs),
        (y.lien_du, Pas::Lien),
        (x.point_du, Pas::Point),
        (reponses, Pas::Reponses),
        (y.gestes.len() > y.en_vol, Pas::Gerer),
        (y.depart != Depart::Non, Pas::Partir),
    ];
    dus.into_iter().filter(|p| p.0).map(|p| p.1).collect()
}

impl Conversations {
    pub(super) fn est_groupe(&self, boite: &IdBoite) -> bool {
        let g = self.garde.convs.get(boite);
        g.is_some_and(|g| g.accepte && g.groupe.is_some())
    }

    /// Groupes où nous sommes, ou où nous entrons.
    pub fn groupes(&self) -> impl Iterator<Item = &Ik> {
        let l = self.garde.convs.values();
        l.filter(|g| g.accepte && g.groupe.is_some())
            .map(|g| &g.ik_autre)
    }

    /// Nom, minuteur et membres du groupe `ik` ; `None` : pas un groupe, ou pas encore entrés.
    pub fn fiche(&self, ik: &Ik) -> Option<FicheGroupe> {
        self.fiche_de(&self.boite_de(ik)?)
    }

    /// Groupes où `ik` est entré comme nous. Lit chaque groupe : à demander pour une fiche ou une
    /// demande reçue, pas à chaque ligne affichée.
    pub fn groupes_communs(&self, ik: &Ik) -> Vec<Ik> {
        let la = |g: &Ik| {
            let l = self.fiche(g).into_iter().flat_map(|f| f.membres);
            l.into_iter().any(|m| m.ik == *ik && m.pseudo.is_some())
        };
        self.groupes().copied().filter(la).collect()
    }

    pub(super) fn fiche_de(&self, boite: &IdBoite) -> Option<FicheGroupe> {
        if let Some(c) = self.convs.get(boite) {
            return c.fiche();
        }
        let g = self.garde.convs.get(boite)?;
        g.groupe.as_ref()?;
        Conversation::importer(&g.mls).ok()?.fiche()
    }

    pub(super) fn nous(&self) -> &Ik {
        self.identite.certificat().ik()
    }

    // ------------------------------------------------------------ demandes de l'app

    pub(super) fn creer_un_groupe(
        &mut self,
        cx: &Cx,
        demande: u64,
        nom: &str,
        out: &mut Vec<Action>,
    ) {
        let neuf = || -> Result<(Conversation, Conv), Error> {
            let c = creer_groupe(&self.identite, &self.pseudo, nom)?;
            let cles = c.cles();
            let g = Conv {
                lecture: *self.identite.jeton_membre(c.s_conv())?,
                mls: c.exporter()?,
                accepte: false,
                maj: cx.maintenant,
                point_du: true,
                pas_deposee: true,
                ..vierge(minimale(cx, *c.ik_autre(), *cles.boite(), *cles.ecriture()))
            };
            Ok((c, g))
        };
        let resultat = match neuf() {
            _ if self.statut != Statut::Ouverte => Err(Erreur::Arretee(self.statut)),
            Err(e) => Err(Erreur::Moteur(e)),
            Ok((c, g)) => return self.lancer_creation(demande, c, g, out),
        };
        out.push(Action::Reponse { demande, resultat });
    }

    pub(super) fn entrer(
        &mut self,
        cx: &Cx,
        fin: Fin,
        s_conv: Zeroizing<[u8; 32]>,
        acces: Jeton,
        out: &mut Vec<Action>,
    ) {
        let (ik, cles) = (id_groupe(&s_conv), cles_boite(&s_conv));
        let boite = *cles.boite();
        match self.garde.convs.get(&boite) {
            _ if self.statut != Statut::Ouverte => {
                let e = Erreur::Arretee(self.statut);
                self.echouer(cx, boite, fin, true, e, out);
            }
            _ if self.bloquees.contains(&boite) => {
                self.echouer(cx, boite, fin, true, Erreur::ConversationInconnue, out);
            }
            Some(_) => self.finir(cx, fin, None, out),
            None => {
                self.finies.remove(&boite);
                let g = Conv {
                    groupe: Some(Groupe {
                        acces: Some(acces),
                        ..Groupe::default()
                    }),
                    ..vierge(minimale(cx, ik, boite, *cles.ecriture()))
                };
                let entrer = Sorte::Entrer(Box::new(g), s_conv);
                self.ajouter(cx, boite, entrer, fin, out);
                self.ajouter(cx, boite, Sorte::Retour(ik), Fin::Rien, out);
            }
        }
    }

    pub(super) fn demander_gestes(
        &mut self,
        cx: &Cx,
        demande: u64,
        ik: Ik,
        gestes: Vec<GesteGroupe>,
        out: &mut Vec<Action>,
    ) {
        // L'invitation passe par notre discussion à deux.
        let joignable = |g: &GesteGroupe| match g {
            GesteGroupe::Inviter(ik) => self.vivante(ik) && self.contacts.contains(ik),
            _ => true,
        };
        let resultat = match self.boite_de(&ik).filter(|b| self.est_groupe(b)) {
            _ if self.statut != Statut::Ouverte => Err(Erreur::Arretee(self.statut)),
            Some(boite) if gestes.iter().all(joignable) => {
                let sorte = Sorte::Gerer(gestes);
                return self.ajouter(cx, boite, sorte, Fin::Reponse(demande), out);
            }
            _ => Err(Erreur::ConversationInconnue),
        };
        out.push(Action::Reponse { demande, resultat });
    }

    pub(super) fn quitter(&mut self, cx: &Cx, demande: u64, ik: Ik, out: &mut Vec<Action>) {
        let resultat = match self.boite_de(&ik).filter(|b| self.est_groupe(b)) {
            _ if self.statut != Statut::Ouverte => Err(Erreur::Arretee(self.statut)),
            None => Err(Erreur::ConversationInconnue),
            Some(boite) if self.garde.convs[&boite].perdue => {
                self.terminer(cx, boite, Par::Purge, out);
                Ok(None)
            }
            Some(boite) => match self.fiche_de(&boite) {
                Some(f) if f.membres.iter().filter(|m| m.pseudo.is_some()).count() == 1 => {
                    return self.fermer_tout(demande, ik, None, out);
                }
                _ => return self.ajouter(cx, boite, Sorte::Partir, Fin::Reponse(demande), out),
            },
        };
        out.push(Action::Reponse { demande, resultat });
    }

    // ------------------------------------------------------------ gestes et départ

    pub(super) fn gerer_et_inviter(
        &mut self,
        cx: &Cx,
        boite: IdBoite,
        g: Conv,
        gestes: Vec<GesteGroupe>,
    ) -> Result<Lance, Erreur> {
        if (g.groupe.as_ref()).is_none_or(|y| y.depart != Depart::Non) {
            return Err(Erreur::ConversationInconnue);
        }
        let inviter = |x: &GesteGroupe| matches!(x, GesteGroupe::Inviter(_));
        let propose = !self.administrons(&boite) && gestes.iter().all(inviter);
        let presents = self.fiche_de(&boite).map_or(Vec::new(), |f| f.membres);
        let present = |ik: &Ik| (presents.iter()).any(|m| m.ik == *ik && m.pseudo.is_some());
        let invites: Vec<Pas> = (gestes.iter())
            .filter_map(|x| match x {
                GesteGroupe::Inviter(ik) if !present(ik) => Some(Pas::Inviter(*ik)),
                _ => None,
            })
            .collect();
        if propose {
            if !self.proposition_permise(&boite, self.nous()) {
                return Err(Erreur::NonAdministrateur);
            }
            return Ok(self.proposer_tous(boite, g, invites));
        }
        let (x, mut pas) = match self.gerer(cx, boite, &g, &gestes)? {
            Some(fait) => fait,
            None => (g, VecDeque::new()),
        };
        pas.extend(invites);
        Ok(Lance::Ranger(Box::new(x), None, pas))
    }

    /// Déjà admis par un administrateur : l'invitation part, ou repart.
    fn proposer_tous(&self, boite: IdBoite, mut g: Conv, invites: Vec<Pas>) -> Lance {
        let admis = (self.convs.get(&boite)).map_or(Vec::new(), |c| c.proposes_par(self.nous()));
        let mut pas = VecDeque::new();
        for p in invites {
            match (p, g.groupe.as_mut()) {
                (Pas::Inviter(ik), Some(y)) if !admis.contains(&ik) => {
                    y.proposes.retain(|x| *x != ik);
                    y.proposes.push(ik);
                    let trop = y.proposes.len().saturating_sub(MEMBRES_MAX);
                    y.proposes.drain(..trop);
                    pas.push_back(Pas::Proposer(ik));
                }
                (p, _) => pas.push_back(p),
            }
        }
        Lance::Ranger(Box::new(g), None, pas)
    }

    /// « Les membres peuvent inviter », ou `auteur` est administrateur.
    pub(super) fn proposition_permise(&self, boite: &IdBoite, auteur: &Ik) -> bool {
        let f = self.fiche_de(boite);
        let chef = |m: &shhdrop_salon::Membre| m.ik == *auteur && m.administrateur;
        f.is_some_and(|f| f.membres_invitent || f.membres.iter().any(chef))
    }

    /// Accord de notre app à la proposition de `par`, si nous administrons et que le groupe ne demande pas celui
    /// d'une personne.
    pub(super) fn accepter_seule(
        &self,
        boite: &IdBoite,
        par: Ik,
        (ik, acces): (Ik, Jeton),
    ) -> Option<GesteGroupe> {
        let f = self.fiche_de(boite).filter(|f| !f.accord)?;
        let la = f.membres.iter().any(|m| m.ik == ik);
        (!la && self.administrons(boite)).then_some(GesteGroupe::Admettre { ik, acces, par })
    }

    /// Boîte du groupe où nous avons proposé à `ik` d'entrer.
    pub(super) fn a_propose(&self, groupe: &Ik, ik: &Ik) -> Option<IdBoite> {
        let boite = self.boite_de(groupe)?;
        let y = self.garde.convs.get(&boite)?.groupe.as_ref()?;
        y.proposes.contains(ik).then_some(boite)
    }

    /// Comptes proposés par nous au groupe `ik`, qui attendent leur accord ou celui d'un administrateur.
    pub fn proposes(&self, ik: &Ik) -> &[Ik] {
        let g = self.boite_de(ik).and_then(|b| self.garde.convs.get(&b));
        let y = g.and_then(|g| g.groupe.as_ref());
        y.map_or(&[], |y| &y.proposes)
    }

    /// Commit de tous les gestes gardés et de `neufs` ; `None` : rien à changer. Refusés par les
    /// règles : ceux de `neufs` sont rendus à l'appelant, ceux d'avant (rôle perdu depuis) oubliés.
    pub(super) fn gerer(
        &mut self,
        cx: &Cx,
        boite: IdBoite,
        g: &Conv,
        neufs: &[GesteGroupe],
    ) -> Result<Option<(Conv, VecDeque<Pas>)>, Erreur> {
        let mut x = g.clone();
        let Some(y) = x.groupe.as_mut() else {
            return Ok(None);
        };
        y.gestes.extend_from_slice(neufs);
        let c = self.convs.get_mut(&boite);
        let c = c.ok_or(Erreur::ConversationInconnue)?;
        if y.gestes.is_empty() {
            return Ok(None);
        }
        while !y.gestes.is_empty() {
            let n = d_un_commit(&y.gestes);
            match c.gerer(&self.identite, &y.gestes[..n]) {
                Err(Error::CommitEnCours) if neufs.is_empty() => return Ok(None),
                Err(Error::CommitEnCours) => break,
                Err(Error::CommitRefuse) if neufs.is_empty() => {}
                Err(e) => return Err(Erreur::Moteur(e)),
                Ok(None) => {}
                Ok(Some(commit)) => {
                    y.en_vol = n;
                    return self.commettre(cx, boite, g, x, &commit).map(Some);
                }
            }
            y.gestes.drain(..n);
        }
        Ok(Some((x, VecDeque::new())))
    }

    /// Notre Commit fusionné, ou celui d'un autre (le nôtre `abandonne`).
    pub(super) fn commit_groupe(
        &self,
        x: &mut Conv,
        de_nous: bool,
        abandonne: bool,
    ) -> VecDeque<Pas> {
        x.point_du = de_nous;
        let mut pas = VecDeque::from([Pas::Fiche]);
        if let Some(y) = &mut x.groupe {
            if de_nous {
                x.retenus = None;
                pas.extend(std::mem::take(&mut y.manque).then_some(Pas::Manque));
                use GesteGroupe::{Admettre, CouperLien, Inviter, Lien, Nommer, Renommer, Retirer};
                let c = self.convs.get(&x.boite);
                let a_un_lien = c.is_some_and(|c| c.a_un_lien(self.nous()));
                for g in y.gestes.drain(..y.en_vol.min(y.gestes.len())) {
                    match g {
                        Inviter(_) | Admettre { .. } | Retirer(_) | Nommer { .. } => {
                            y.lecteurs_dus = true;
                        }
                        Lien(_) | CouperLien(_) | Renommer(_) => y.lien_du |= a_un_lien,
                        _ => {}
                    }
                }
            }
            y.en_vol = 0;
            let admis =
                (self.convs.get(&x.boite)).map_or(Vec::new(), |c| c.proposes_par(self.nous()));
            let (invites, attendent) = y.proposes.iter().partition(|ik| admis.contains(ik));
            y.proposes = attendent;
            let invites: Vec<Ik> = invites;
            pas.extend(invites.into_iter().map(Pas::Inviter));
        }
        if abandonne {
            x.actif = true;
            x.envois.retain(|e| e.minuteur != 0);
        }
        pas
    }

    /// Le membre `ik` dit qu'il part : un administrateur le retire.
    pub(super) fn membre_parti(&self, boite: IdBoite, x: &mut Conv, ik: Ik) -> Option<Pas> {
        let f = self.fiche_de(&boite)?;
        let mut membres = f.membres.iter();
        let nous = membres.any(|m| m.ik == *self.nous() && m.administrateur);
        let y = x.groupe.as_mut().filter(|_| nous)?;
        let retirer = GesteGroupe::Retirer(ik);
        if !y.gestes.contains(&retirer) {
            y.gestes.push(retirer);
        }
        self.transport.pret(&boite).then_some(Pas::Gerer)
    }

    /// Qui administrera après nous : le plus ancien des présents, si nous étions seuls à le faire.
    pub(super) fn succession(&self, boite: &IdBoite) -> Succession {
        let membres = self.fiche_de(boite).map_or(Vec::new(), |f| f.membres);
        let (nous, autres): (Vec<_>, Vec<_>) = (membres.iter())
            .filter(|m| m.pseudo.is_some())
            .partition(|m| m.ik == *self.nous());
        match autres.first() {
            None => Succession::Seuls,
            Some(m) if nous.iter().all(|m| m.administrateur) => {
                let chef = autres.iter().any(|m| m.administrateur);
                if chef {
                    Succession::Inutile
                } else {
                    Succession::A(m.ik)
                }
            }
            Some(_) => Succession::Inutile,
        }
    }

    /// Commit qui nomme `ik`, puis la liste qui le dit au serveur, scellés d'avance : nous partons sans
    /// attendre leur réponse. Un autre Commit arrivé avant le nôtre le rend sans effet.
    pub(super) fn passer_la_main(
        &mut self,
        cx: &Cx,
        boite: IdBoite,
        ik: Ik,
    ) -> Option<Vec<(Id, DernierMot)>> {
        let c = self.convs.get_mut(&boite)?;
        let rang = c.fiche()?.membres.iter().position(|m| m.ik == ik)?;
        let mut membres = c.places().ok()?;
        membres.get_mut(rang)?.1 = true;
        let epoque = c.epoque() + 1;
        let commit = c.gerer(&self.identite, &[nommer(ik)]).ok()??;
        let envois = self.sceller(cx, boite, &commit).ok()?;
        let liste = (nouvel_id().ok()?, DernierMot::Liste { epoque, membres });
        let trames = |e: Envoi| (e.id, DernierMot::Trames(e.trames));
        Some(envois.into_iter().map(trames).chain([liste]).collect())
    }

    pub(super) fn partir(
        &mut self,
        cx: &Cx,
        boite: IdBoite,
        g: &Conv,
        out: &mut Vec<Action>,
    ) -> Result<Option<(Conv, VecDeque<Pas>)>, Erreur> {
        let y = g.groupe.as_ref();
        let depart = y.map_or(Depart::Non, |y| y.depart);
        match depart {
            Depart::Non => Ok(None),
            // Le serveur ne sait pas encore qui administre après nous.
            Depart::Voulu if y.is_some_and(|y| y.lecteurs_dus) => Ok(None),
            Depart::Dit(id) => {
                let id = g.actuel(&id);
                if !g.envois.iter().any(|e| e.id == id) {
                    self.terminer(cx, boite, Par::Purge, out);
                }
                Ok(None)
            }
            Depart::Voulu => {
                match self.succession(&boite) {
                    Succession::Inutile => {}
                    Succession::Seuls => {
                        self.terminer(cx, boite, Par::Purge, out);
                        return Ok(None);
                    }
                    Succession::A(ik) => {
                        let nommer = nommer(ik);
                        if y.is_some_and(|y| y.gestes.contains(&nommer)) {
                            return Ok(None);
                        }
                        return self.gerer(cx, boite, g, &[nommer]);
                    }
                }
                let clair = self::depart(cx).map_err(Erreur::Moteur)?;
                let envoi = self.chiffrer(cx, boite, clair, SEPT_JOURS)?;
                let mut x = g.clone();
                let id = envoi.id;
                x.envois.push(envoi);
                if let Some(y) = &mut x.groupe {
                    y.depart = Depart::Dit(id);
                }
                let x = self.garder(boite, g, x)?;
                Ok(Some((x, [Pas::Deposer(id)].into())))
            }
        }
    }

    // ------------------------------------------------------------ invitation, lecteurs

    pub(super) fn inviter(&mut self, cx: &Cx, boite: IdBoite, ik: Ik, out: &mut Vec<Action>) {
        let message = self.convs.get(&boite).and_then(|c| {
            let acces = self.identite.jeton_acces(c.s_conv(), &ik).ok()?;
            Some(MessageConv::Groupe {
                s_conv: Graine::new(*c.s_conv()),
                acces: Graine::new(*acces),
                nom: c.fiche()?.nom,
            })
        });
        self.dire(cx, self.boite_de(&ik), message, out);
    }

    pub(super) fn proposer(&mut self, cx: &Cx, boite: IdBoite, ik: Ik, out: &mut Vec<Action>) {
        let c = self.convs.get(&boite);
        let message = c.and_then(|c| {
            Some(MessageConv::GroupeProposition {
                groupe: *c.ik_autre(),
                nom: c.fiche()?.nom,
            })
        });
        self.dire(cx, self.boite_de(&ik), message, out);
    }

    /// `g` : notre discussion avec lui. Son jeton d'accès reste entre nous : le groupe n'en a que l'empreinte.
    pub(super) fn presenter(&mut self, cx: &Cx, boite: IdBoite, g: &Conv, out: &mut Vec<Action>) {
        self.charger(&boite);
        let message = self.convs.get(&boite).and_then(|c| {
            let acces = self.identite.jeton_acces(c.s_conv(), &g.ik_autre).ok()?;
            Some(MessageConv::GroupeCandidat {
                ik: g.ik_autre,
                acces: empreinte_lecteur(&acces),
                nom: g.pseudo.clone(),
            })
        });
        self.dire(cx, Some(boite), message, out);
    }

    fn dire(
        &mut self,
        cx: &Cx,
        boite: Option<IdBoite>,
        message: Option<MessageConv>,
        out: &mut Vec<Action>,
    ) {
        let donnees = message.and_then(|message| {
            encoder_conv(&EnveloppeConv {
                id: nouvel_id().ok()?,
                heure_ms: cx.maintenant,
                regle: Regle::Desactive,
                message,
            })
            .ok()
        });
        if let (Some(donnees), Some(a)) = (donnees, boite) {
            let sorte = Sorte::Ecrire {
                donnees,
                minuteur: SEPT_JOURS,
                retire: None,
            };
            self.ajouter(cx, a, sorte, Fin::Rien, out);
        }
    }

    pub(super) fn administrons(&self, boite: &IdBoite) -> bool {
        let f = self.fiche_de(boite);
        let nous = |m: &shhdrop_salon::Membre| m.ik == *self.nous() && m.administrateur;
        f.is_some_and(|f| f.membres.iter().any(nous))
    }

    /// Invités : le jeton d'accès reçu est échangé contre l'empreinte du nôtre, avant de lire le point.
    /// Sans réponse à attendre : déjà fait, ou plus invités, la lecture qui suit le dit.
    pub(super) fn prendre_place(
        &mut self,
        cx: &Cx,
        boite: IdBoite,
        ecriture: Jeton,
        membre: Option<Jeton>,
        out: &mut Vec<Action>,
    ) {
        let y = self.garde.convs.get(&boite).and_then(|g| g.groupe.as_ref());
        if let (Some(acces), Some(membre), Ok(id)) = (y.and_then(|y| y.acces), membre, nouvel_id())
        {
            let e = transport::Evenement::PrendrePlace {
                id,
                ecriture,
                acces,
                l: empreinte_lecteur(&membre),
            };
            self.transport(cx, e, out);
        }
    }

    /// Les membres et les invités, avec leur rôle : seuls à pouvoir se servir de la boîte.
    pub(super) fn poser_lecteurs(&mut self, cx: &Cx, boite: IdBoite, out: &mut Vec<Action>) {
        self.charger(&boite);
        let (Some(c), Some(g)) = (self.convs.get(&boite), self.garde.convs.get(&boite)) else {
            return;
        };
        if let Some((id, e)) = boite_neuve(c, g.ecriture, g.membre(), Vec::new()) {
            self.lecteurs.insert(id, boite);
            self.transport(cx, e, out);
        }
    }

    /// Coupure : refait par l'entretien, comme un refus alors que nous administrons (la liste qui nous
    /// nomme n'est pas encore arrivée). Époque dépassée : une liste plus récente dit la nôtre.
    pub(super) fn lecteurs_poses(
        &mut self,
        cx: &Cx,
        boite: IdBoite,
        resultat: Reponse,
        out: &mut Vec<Action>,
    ) {
        use transport::Erreur::Refus;
        let refaire = match resultat {
            Err(Refus(Code::BoiteInconnue)) => self.administrons(&boite),
            r => r.is_err_and(passagere),
        };
        if refaire {
            return;
        }
        let g = self.garde.convs.get_mut(&boite);
        if let Some(y) = g.and_then(|g| g.groupe.as_mut()) {
            y.lecteurs_dus = false;
            let sorte = match y.depart {
                Depart::Voulu => Sorte::Partir,
                _ => Sorte::Regarder,
            };
            self.ajouter(cx, boite, sorte, Fin::Rien, out);
            self.poser_point(cx, boite, ATTENTE_MIN, out);
        }
    }
}
