package main

import "testing"

// 例の MAC は 02:00:00:00:00:01（ローカル管理の作り物）。
func adv(b8, b9, b10 byte) []byte {
	return []byte{0x02, 0, 0, 0, 0, 0x01, 0x10, 0x03, b8, b9, b10}
}

func TestDecode(t *testing.T) {
	cases := []struct {
		name     string
		data     []byte
		celsius  float64
		humidity int
	}{
		{"plus", adv(0x05, 0x80|21, 0x80|48), 21.5, 48},
		{"minus", adv(0x03, 4, 80), -4.3, 80},
		{"minus under one", adv(0x07, 0, 90), -0.7, 90},
		{"zero", adv(0x00, 0x80, 0), 0, 0},
		{"trailing bytes", append(adv(0x01, 0x80|30, 55), 0xff), 30.1, 55},
	}
	for _, c := range cases {
		m, r, ok := decode(woanCompanyID, c.data)
		if !ok {
			t.Errorf("%s: rejected", c.name)
			continue
		}
		if m != (mac{0x02, 0, 0, 0, 0, 0x01}) || r.celsius != c.celsius || r.humidity != c.humidity {
			t.Errorf("%s: got %x %+v", c.name, m, r)
		}
	}
}

func TestDecodeRejects(t *testing.T) {
	cases := map[string]struct {
		company uint16
		data    []byte
	}{
		"other company":     {0x004c, adv(0x05, 0x80|21, 48)},
		"short":             {woanCompanyID, adv(0x05, 0x80|21, 48)[:10]},
		"tenths over 9":     {woanCompanyID, adv(0x0a, 0x80|21, 48)},
		"humidity over 100": {woanCompanyID, adv(0x05, 0x80|21, 101)},
	}
	for name, c := range cases {
		if _, _, ok := decode(c.company, c.data); ok {
			t.Errorf("%s: accepted", name)
		}
	}
}
