//go:build !aix && !darwin && !dragonfly && !freebsd && !linux && !netbsd && !openbsd && !solaris

package gui

import "os/exec"

func configureCancelableCommand(*exec.Cmd) {}
