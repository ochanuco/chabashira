package main

import (
	"context"
	"sync"
	"time"

	"tinygo.org/x/bluetooth"
)

var (
	enableOnce sync.Once
	enableErr  error
)

// ctx が終わるまで advertisement を受け、manufacturer data を handle に渡す。
// handle は WinRT のスレッドから呼ばれる。
func scan(ctx context.Context, handle func(companyID uint16, data []byte)) error {
	a := bluetooth.DefaultAdapter
	enableOnce.Do(func() { enableErr = a.Enable() })
	if enableErr != nil {
		return enableErr
	}
	done := make(chan struct{})
	defer close(done)
	go func() {
		select {
		case <-ctx.Done():
		case <-done:
			return
		}
		// Scan が watcher を作る前に止めると StopScan は失敗し、Scan は止まらないまま残るので、止まるまで繰り返す
		for a.StopScan() != nil {
			select {
			case <-done:
				return
			case <-time.After(time.Second):
			}
		}
	}()
	return a.Scan(func(_ *bluetooth.Adapter, r bluetooth.ScanResult) {
		for _, m := range r.ManufacturerData() {
			handle(m.CompanyID, m.Data)
		}
	})
}
