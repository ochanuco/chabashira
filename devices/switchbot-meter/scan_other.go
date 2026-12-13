//go:build !windows

package main

import (
	"context"
	"errors"
)

// CI のテストのために、Windows 以外でもビルドだけは通す。
func scan(context.Context, func(uint16, []byte)) error {
	return errors.New("switchbot-meter は Windows でだけ Bluetooth を読める")
}
