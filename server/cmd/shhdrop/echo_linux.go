//go:build linux

package main

import (
	"os"

	"golang.org/x/sys/unix"
)

// sansEcho : coupe l'écho du terminal pendant la saisie du lien (décision du propriétaire du
// 6 décembre, campagne d'essais, n° 37 : saisie masquée) ; la fonction rendue le rétablit.
// Sans effet si le terminal refuse le réglage (la saisie reste possible, visible).
func sansEcho(f *os.File) func() {
	fd := int(f.Fd())
	avant, err := unix.IoctlGetTermios(fd, unix.TCGETS)
	if err != nil {
		return func() {}
	}
	t := *avant
	t.Lflag &^= unix.ECHO
	t.Lflag |= unix.ICANON | unix.ISIG
	if err := unix.IoctlSetTermios(fd, unix.TCSETS, &t); err != nil {
		return func() {}
	}
	return func() { _ = unix.IoctlSetTermios(fd, unix.TCSETS, avant) }
}
