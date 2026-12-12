//go:build !windows

package main

import "errors"

// CI のテストのために、Windows 以外でもビルドだけは通す。
var errUnsupported = errors.New("co2mini は Windows でだけ機器を読める")

func listDevicePaths() ([]string, error) { return nil, errUnsupported }

type hidDevice struct{}

func openDevice(string, [8]byte) (*hidDevice, error) { return nil, errUnsupported }
func (*hidDevice) read() ([]byte, error)             { return nil, errUnsupported }
func (*hidDevice) close()                            {}
