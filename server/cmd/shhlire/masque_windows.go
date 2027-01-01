package main

import (
	"bufio"
	"errors"
	"fmt"
	"os"
	"syscall"
)

const afficheSaisie = 0x4 // ENABLE_ECHO_INPUT

// SetConsoleMode : absente de syscall ; golang.org/x/sys/windows, qui l'a, importe « net ».
var modeConsole = syscall.NewLazyDLL("kernel32.dll").NewProc("SetConsoleMode")

func regler(h syscall.Handle, mode uint32) bool {
	ok, _, _ := modeConsole.Call(uintptr(h), uintptr(mode))
	return ok != 0
}

// masque : une ligne du clavier, sans l'afficher ; refusé si ce n'est pas un terminal.
func masque(question string) ([]byte, error) {
	h := syscall.Handle(os.Stdin.Fd())
	var mode uint32
	if syscall.GetConsoleMode(h, &mode) != nil || !regler(h, mode&^afficheSaisie) {
		return nil, errors.New("la clé se tape dans un terminal")
	}
	defer func() {
		regler(h, mode)
		fmt.Println()
	}()
	fmt.Print(question)
	return bufio.NewReader(os.Stdin).ReadBytes('\n')
}
