package main

import (
	"errors"
	"fmt"
	"strings"
	"unsafe"

	"golang.org/x/sys/windows"
)

// cgo を使わず、hid.dll と cfgmgr32 を直接呼ぶ。Mac や Linux からも GOOS=windows でビルドできる。
var (
	hidDLL         = windows.NewLazySystemDLL("hid.dll")
	procGetHidGuid = hidDLL.NewProc("HidD_GetHidGuid")
	procSetFeature = hidDLL.NewProc("HidD_SetFeature")
)

const devicePathID = "vid_04d9&pid_a052"

func listDevicePaths() ([]string, error) {
	var g windows.GUID
	procGetHidGuid.Call(uintptr(unsafe.Pointer(&g)))
	all, err := windows.CM_Get_Device_Interface_List("", &g, windows.CM_GET_DEVICE_INTERFACE_LIST_PRESENT)
	if err != nil {
		return nil, err
	}
	var paths []string
	for _, p := range all {
		if strings.Contains(strings.ToLower(p), devicePathID) {
			paths = append(paths, p)
		}
	}
	return paths, nil
}

type hidDevice struct{ h windows.Handle }

func openDevice(path string, key [8]byte) (*hidDevice, error) {
	p, err := windows.UTF16PtrFromString(path)
	if err != nil {
		return nil, err
	}
	h, err := windows.CreateFile(p, windows.GENERIC_READ|windows.GENERIC_WRITE,
		windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE, nil, windows.OPEN_EXISTING, 0, 0)
	if err != nil {
		return nil, fmt.Errorf("open %s: %w", path, err)
	}
	// 報告 ID 0 に続けて鍵を渡すと、機器が報告を送り始める
	feature := append([]byte{0}, key[:]...)
	if r, _, err := procSetFeature.Call(uintptr(h), uintptr(unsafe.Pointer(&feature[0])), uintptr(len(feature))); r == 0 {
		windows.CloseHandle(h)
		return nil, fmt.Errorf("HidD_SetFeature: %w", err)
	}
	return &hidDevice{h: h}, nil
}

// 報告 ID 0 の 1 バイトを除いた 8 バイトを返す。届くまで待つ。
func (d *hidDevice) read() ([]byte, error) {
	buf := make([]byte, 9)
	var n uint32
	if err := windows.ReadFile(d.h, buf, &n, nil); err != nil {
		return nil, err
	}
	if n != 9 {
		return nil, errors.New("short report")
	}
	return buf[1:], nil
}

func (d *hidDevice) close() { windows.CloseHandle(d.h) }
