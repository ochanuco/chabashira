package main

import "testing"

func TestDecodePlain(t *testing.T) {
	cases := []struct {
		raw   []byte
		item  byte
		value uint16
	}{
		{[]byte{0x50, 0x04, 0x47, 0x9b, 0x0d, 0, 0, 0}, itemCO2, 1095},
		{[]byte{0x42, 0x12, 0x75, 0xc9, 0x0d, 0, 0, 0}, itemTemperature, 4725},
	}
	for _, c := range cases {
		r, ok := decode(c.raw, [8]byte{})
		if !ok || r.item != c.item || r.value != c.value {
			t.Errorf("decode(% x) = %+v, %v", c.raw, r, ok)
		}
	}
}

func TestDecodeEncrypted(t *testing.T) {
	plain := []byte{0x50, 0x04, 0x47, 0x9b, 0x0d, 0, 0, 0}
	raw := encrypt(plain, [8]byte{})
	if valid(raw) {
		t.Fatalf("encrypted report % x still looks plain", raw)
	}
	r, ok := decode(raw, [8]byte{})
	if !ok || r.item != itemCO2 || r.value != 1095 {
		t.Errorf("decode(% x) = %+v, %v", raw, r, ok)
	}
}

func TestDecodeRejectsBadChecksum(t *testing.T) {
	if _, ok := decode([]byte{0x50, 0x04, 0x47, 0x9c, 0x0d, 0, 0, 0}, [8]byte{}); ok {
		t.Error("accepted a report with a bad checksum")
	}
	if _, ok := decode([]byte{0x50, 0x04}, [8]byte{}); ok {
		t.Error("accepted a short report")
	}
}

func TestCelsius(t *testing.T) {
	if got := celsius(4725); got != 22.2 {
		t.Errorf("celsius(4725) = %v, want 22.2", got)
	}
}

// decrypt の逆。テストで暗号化した報告を作るためだけに使う。
func encrypt(plain []byte, key [8]byte) []byte {
	cstate := [8]byte{0x48, 0x74, 0x65, 0x6D, 0x70, 0x39, 0x39, 0x65}
	shuffle := [8]int{2, 4, 0, 7, 1, 6, 5, 3}
	var p3, p2, p1, raw [8]byte
	for i := range 8 {
		p3[i] = plain[i] + (cstate[i]>>4 | cstate[i]<<4)
	}
	for i := range 8 {
		p2[i] = p3[i]<<3 | p3[(i+1)%8]>>5
	}
	for i := range 8 {
		p1[i] = p2[i] ^ key[i]
	}
	for i, s := range shuffle {
		raw[i] = p1[s]
	}
	return raw[:]
}
