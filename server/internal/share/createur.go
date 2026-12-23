package share

// Ouverture du créateur (décision du propriétaire du 5 décembre 2026) : l'expéditeur, qui a
// S_gestion, rentre dans son partage avec le lien et le mot de passe pour vérifier son contenu,
// sans consommer d'ouverture ni en compter une.
//
//   - Preuves : K_accès (le lien), S_gestion (le lien de gestion, gardé dans « Partages ») ET
//     K_preuve (le mot de passe, ou K_sans) : S_gestion seul ne donne pas le contenu (spec §7.1).
//     Un mot de passe faux compte un essai, comme pour tout le monde (total du partage), mais
//     sous une clé à part de sa connexion (essais.go : EssaisParConnexion).
//   - Numéro d'ouverture 0 (ouvertureCreateur) : jamais émis par consumeOpen (1 à maxOpenN), hors
//     de opens_issued et de done_mask ; aucun octroi (pas de « retour » : on refait la preuve) ;
//     aucune grâce à la disparition du partage (coupé tout de suite) ; « done » sans effet.
//   - En « ready » ou « draining », avant l'échéance : le créateur peut vérifier même quand toutes
//     les ouvertures sont prises.
//   - Lecture bornée comme une ouverture (budget de l'ouverture 0, budgetLocked), chaque nouvelle
//     entrée comptant comme un retour, et comptée dans le plafond de sortie du partage.

// ouvertureCreateur : numéro d'ouverture du créateur, dans les jetons de téléchargement.
const ouvertureCreateur = 0

// ouvertureValide : numéro d'ouverture d'un jeton de téléchargement (créateur compris).
func ouvertureValide(openN int) bool {
	return openN == ouvertureCreateur || (openN >= 1 && openN <= maxOpenN)
}

// MetaCreateur : Meta pour le créateur (S_gestion), en « ready » ou « draining ». Sans les deux
// secrets du même partage : ErrNotFound, comme Meta.
func (s *Service) MetaCreateur(kAcces, sGestion []byte) (Meta, error) {
	va, vg := Verifier(kAcces), Verifier(sGestion)
	if va == nil || vg == nil {
		return Meta{}, ErrNotFound
	}
	now := s.now()
	var m Meta
	var exp int64
	var manageV []byte
	err := s.DB.QueryRow(`SELECT id, expires_at, salt, kdf_ops, kdf_mem, bucket, opens_left, manage_v FROM shares
		WHERE access_v=? AND state IN ('ready','draining') AND expires_at>? AND failed_attempts<?`, va, now, maxAttempts).
		Scan(&m.ID, &exp, &m.Salt, &m.KdfOps, &m.KdfMem, &m.Bucket, &m.OpensLeft, &manageV)
	if err != nil {
		return Meta{}, notFound(err)
	}
	if !match(sGestion, manageV) {
		return Meta{}, ErrNotFound
	}
	m.ExpiresIn = secs(exp - now)
	m.Segments = SegmentCount(m.Bucket)
	return m, nil
}

// UnlockCreateur (id rendu par MetaCreateur) : vérifie K_accès, S_gestion puis K_preuve, sous le
// verrou des essais du partage ; rend l'ouverture 0 et l'enveloppe E, sans rien consommer.
func (s *Service) UnlockCreateur(id string, kAcces, sGestion, kPreuve []byte) (Opened, error) {
	return s.UnlockCreateurDe(id, kAcces, sGestion, kPreuve, "")
}

// UnlockCreateurDe : UnlockCreateur, avec la clé pseudonymisée de la connexion. Les essais faux
// du créateur sont comptés à part de ceux de sa connexion (cleCreateurPartage, essais.go).
func (s *Service) UnlockCreateurDe(id string, kAcces, sGestion, kPreuve []byte, qui string) (Opened, error) {
	qui = cleCreateurPartage(qui)
	if !validID(id) {
		return Opened{}, ErrNotFound
	}
	mu := s.attemptLock(id)
	mu.Lock()
	defer mu.Unlock()
	now := s.now()
	var accessV, manageV, proofV, envelope []byte
	var bucket, left int
	var exp int64
	err := s.DB.QueryRow(`SELECT access_v, manage_v, proof_v, envelope, bucket, opens_left, expires_at FROM shares
		WHERE id=? AND state IN ('ready','draining') AND expires_at>? AND failed_attempts<?
		AND proof_v IS NOT NULL AND envelope IS NOT NULL`, id, now, maxAttempts).
		Scan(&accessV, &manageV, &proofV, &envelope, &bucket, &left, &exp)
	if err != nil {
		return Opened{}, notFound(err)
	}
	if !match(kAcces, accessV) || !match(sGestion, manageV) {
		return Opened{}, ErrNotFound // ne compte pas comme essai
	}
	if err := s.bloque(id, qui); err != nil {
		return Opened{}, err
	}
	if !match(kPreuve, proofV) {
		return Opened{}, s.echecMotDePasse(id, qui)
	}
	if s.budget.shareUsed(id, now) > s.egressMax-totalSize(bucket) {
		s.RefusSortie.Add(1)
		return Opened{}, ErrEgressLimit
	}
	s.noterCreateur(id, exp)
	return Opened{N: ouvertureCreateur, Envelope: envelope, OpensLeft: left}, nil
}

// noterCreateur : entrée du créateur comptée pour le budget de l'ouverture 0 : la première, puis
// MaxReopens retours au plus, comme un destinataire (aucun refus ensuite : le budget ne monte plus).
func (s *Service) noterCreateur(id string, exp int64) {
	s.gone.mu.Lock()
	defer s.gone.unlock()
	s.gone.init()
	if s.gone.dead[id] != nil || s.gone.retiringLocked(id) {
		return
	}
	k := openKey{id, ouvertureCreateur}
	if e := s.gone.grants[k]; e != nil {
		e.reopens = min(e.reopens+1, MaxReopens)
		return
	}
	s.gone.grants[k] = &grantEntry{exp: exp}
}
