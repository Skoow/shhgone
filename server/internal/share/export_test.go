package share

import "context"

// charge : chargeAll sans plafond de partage (tests).
func (b *readBudget) charge(k openKey, n, limit, now int64) bool {
	return b.chargeAll(k, n, limit, 0, now) == nil
}

// Raccourcis des tests : les vraies fonctions, sans octroi, connexion, contexte ni quota.

func (s *Service) Unlock(id string, kAcces, kPreuve []byte) (int, []byte, error) {
	o, err := s.UnlockGrant(id, kAcces, kPreuve, "")
	return o.N, o.Envelope, err
}

func (s *Service) UnlockGrant(id string, kAcces, kPreuve []byte, grant string) (Opened, error) {
	return s.UnlockGrantDe(id, kAcces, kPreuve, grant, "")
}

func (s *Service) UnlockCreateur(id string, kAcces, sGestion, kPreuve []byte) (Opened, error) {
	return s.UnlockCreateurDe(id, kAcces, sGestion, kPreuve, "")
}

func (s *Service) DestroyWithProof(kAcces, kPreuve []byte, grant string) error {
	return s.DestroyWithProofDe(kAcces, kPreuve, grant, "")
}

func (s *Service) Report(kAcces, kPreuve []byte, grant string) (gone, nouvelle bool, err error) {
	return s.ReportDe(kAcces, kPreuve, grant, "")
}

func (s *Service) ReportDe(kAcces, kPreuve []byte, grant, qui string) (gone, nouvelle bool, err error) {
	return s.ReportCat(kAcces, kPreuve, grant, qui, false)
}

func (s *Service) OpenSegment(id string, n, openN int) (*Segment, error) {
	return s.OpenSegmentCtx(context.Background(), id, n, openN)
}

func (s *Service) Grow(id string, bucket int) error { return s.GrowCharged(id, bucket, nil) }

func ValidateFinalize(r FinalizeReq) error { return ValidateFinalizeTier(r, Gratuit) }

// Len : nombre de flux inscrits.
func (r *Streams) Len() int {
	r.mu.Lock()
	defer r.mu.Unlock()
	n := 0
	for _, m := range r.live {
		n += len(m)
	}
	return n
}
