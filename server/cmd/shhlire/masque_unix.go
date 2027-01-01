//go:build !windows

package main

import (
	"bufio"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"os/signal"
)

// masque : une ligne du clavier, sans l'afficher ; refusé si ce n'est pas un terminal.
func masque(question string) ([]byte, error) {
	if stty("-echo") != nil {
		return nil, errors.New("la clé se tape dans un terminal")
	}
	arret, fini := make(chan os.Signal, 1), make(chan struct{})
	signal.Notify(arret, os.Interrupt)
	go func() {
		select {
		case <-arret:
			stty("echo")
			os.Exit(1)
		case <-fini:
		}
	}()
	defer func() {
		signal.Stop(arret)
		close(fini)
		stty("echo")
		fmt.Println()
	}()
	fmt.Print(question)
	return bufio.NewReader(os.Stdin).ReadBytes('\n')
}

func stty(mode string) error {
	c := exec.Command("/bin/stty", mode)
	c.Stdin = os.Stdin
	return c.Run()
}
