package main

// Tests du contrôle shhcheck joindre. Boucle locale seulement ; rien n'est écrit sur disque.

import (
	"bufio"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"math/big"
	"net"
	"testing"
	"time"
)

// certificat : autorité et certificat de serveur pour nom (ECDSA P-256), pour un faux serveur TLS.
func certificat(t *testing.T, nom string) (*x509.CertPool, tls.Certificate) {
	t.Helper()
	k, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	tpl := &x509.Certificate{SerialNumber: big.NewInt(1), Subject: pkix.Name{CommonName: nom}, DNSNames: []string{nom},
		NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().Add(time.Hour), IsCA: true,
		BasicConstraintsValid: true, KeyUsage: x509.KeyUsageDigitalSignature | x509.KeyUsageCertSign,
		ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}}
	der, err := x509.CreateCertificate(rand.Reader, tpl, tpl, &k.PublicKey, k)
	if err != nil {
		t.Fatal(err)
	}
	c, err := x509.ParseCertificate(der)
	if err != nil {
		t.Fatal(err)
	}
	pool := x509.NewCertPool()
	pool.AddCert(c)
	return pool, tls.Certificate{Certificate: [][]byte{der}, PrivateKey: k}
}

// fauxServeur : faux serveur TLS (ou en clair si cert est nil) : envoie accueil, puis lit une
// ligne. Rend l'adresse et un canal qui reçoit la ligne lue après l'accueil.
func fauxServeur(t *testing.T, cert *tls.Certificate, accueil string) (string, chan string) {
	t.Helper()
	var ln net.Listener
	var err error
	if cert != nil {
		ln, err = tls.Listen("tcp", "127.0.0.1:0", &tls.Config{Certificates: []tls.Certificate{*cert}})
	} else {
		ln, err = net.Listen("tcp", "127.0.0.1:0")
	}
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { ln.Close() })
	lu := make(chan string, 1)
	go func() {
		c, err := ln.Accept()
		if err != nil {
			return
		}
		defer c.Close()
		c.SetDeadline(time.Now().Add(3 * time.Second))
		c.Write([]byte(accueil))
		l, _ := bufio.NewReader(c).ReadString('\n')
		lu <- l
	}()
	return ln.Addr().String(), lu
}

func TestJoignable(t *testing.T) {
	pool, cert := certificat(t, "api.essai.test")
	a, _ := fauxServeur(t, &cert, "")
	if err := joignable(a, "api.essai.test", pool); err != nil {
		t.Fatal(err)
	}
}

// Port ouvert sans TLS : ouvert réussit (il y a une route) ; port fermé : échec.
func TestOuvert(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	if err := ouvert(ln.Addr().String()); err != nil {
		t.Error(err)
	}
	ln.Close()
	if err := ouvert(ln.Addr().String()); err == nil {
		t.Error("port fermé dit ouvert")
	}
}

func TestJoignableRefus(t *testing.T) {
	pool, cert := certificat(t, "api.essai.test")
	cas := []struct {
		nom string
		tls bool
	}{
		{"autre nom", true},       // certificat pour un autre nom
		{"api.essai.test", false}, // pas de TLS
	}
	for _, c := range cas {
		var a string
		if c.tls {
			a, _ = fauxServeur(t, &cert, "")
		} else {
			a, _ = fauxServeur(t, nil, "HTTP/1.1 400 en clair\r\n")
		}
		if err := joignable(a, c.nom, pool); err == nil {
			t.Errorf("%s / TLS %v : accepté", c.nom, c.tls)
		}
	}
	// Autorités du système : le certificat de test n'y est pas.
	a, _ := fauxServeur(t, &cert, "")
	if err := joignable(a, "api.essai.test", nil); err == nil {
		t.Error("certificat inconnu accepté")
	}
}
