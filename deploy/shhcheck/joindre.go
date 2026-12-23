package main

// Contrôle d'exploitation shhcheck joindre (deploy/test-sortie.sh) : lancé dans un conteneur du
// service shhdrop, il prouve que le serveur Go n'a aucune route vers Internet.

import (
	"crypto/tls"
	"crypto/x509"
	"fmt"
	"net"
	"time"
)

// joignable : TLS vers addr, certificat valide pour nom (autorités : roots, ou celles du
// système si nil) ; poignée de main seulement, rien d'autre n'est envoyé.
func joignable(addr, nom string, roots *x509.CertPool) error {
	d := &net.Dialer{Timeout: 5 * time.Second}
	c, err := tls.DialWithDialer(d, "tcp", addr, &tls.Config{ServerName: nom, MinVersion: tls.VersionTLS12, RootCAs: roots})
	if err != nil {
		return err
	}
	return c.Close()
}

// ouvert : connexion TCP vers addr, sans rien envoyer. « Aucune route » se prouve ainsi : un échec
// de joignable peut venir du seul certificat, connexion ouverte.
func ouvert(addr string) error {
	c, err := net.DialTimeout("tcp", addr, 5*time.Second)
	if err != nil {
		return err
	}
	return c.Close()
}

func joindreMain(addr string) error {
	h, _, err := net.SplitHostPort(addr)
	if err != nil {
		return err
	}
	if err := joignable(addr, h, nil); err != nil {
		return err
	}
	fmt.Printf("joignable en TLS vérifié : %s\n", addr)
	return nil
}
