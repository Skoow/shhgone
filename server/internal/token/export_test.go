package token

// Check : CheckExp sans l'expiration.
func (s *Signer) Check(tok string, kind byte, id string) error {
	_, err := s.CheckExp(tok, kind, id)
	return err
}
