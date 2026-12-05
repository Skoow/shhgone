//go:build !linux

package main

import "os"

// sansEcho : sans objet hors Linux (la production tourne sous Linux) ; la saisie reste visible.
func sansEcho(*os.File) func() { return func() {} }
