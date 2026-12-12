package main

import "math"

// CO2-mini は 8 バイトの報告を 1 項目ずつ送る。[項目, 値の上位, 値の下位, チェックサム, 0x0d, 0, 0, 0]。
// 古い個体は報告を暗号化して送るので、平文で合わなければ復号してから確かめる。
const (
	itemCO2         = 0x50
	itemTemperature = 0x42
)

type report struct {
	item  byte
	value uint16
}

func valid(b []byte) bool {
	return len(b) >= 5 && b[4] == 0x0d && b[0]+b[1]+b[2] == b[3]
}

// key は機器に Feature Report で渡した鍵。co2mini は常に 0 を渡す。
func decode(raw []byte, key [8]byte) (report, bool) {
	if len(raw) != 8 {
		return report{}, false
	}
	b := raw
	if !valid(b) {
		b = decrypt(raw, key)
		if !valid(b) {
			return report{}, false
		}
	}
	return report{item: b[0], value: uint16(b[1])<<8 | uint16(b[2])}, true
}

func decrypt(raw []byte, key [8]byte) []byte {
	cstate := [8]byte{0x48, 0x74, 0x65, 0x6D, 0x70, 0x39, 0x39, 0x65}
	shuffle := [8]int{2, 4, 0, 7, 1, 6, 5, 3}
	var p1, p2, out [8]byte
	for i, s := range shuffle {
		p1[s] = raw[i]
	}
	for i := range 8 {
		p2[i] = p1[i] ^ key[i]
	}
	for i := range 8 {
		p3 := p2[i]>>3 | p2[(i+7)%8]<<5
		out[i] = p3 - (cstate[i]>>4 | cstate[i]<<4)
	}
	return out[:]
}

func co2ppm(v uint16) int { return int(v) }

// 温度は 1/16 K 単位。0.1 ℃ に丸める。
func celsius(v uint16) float64 {
	return math.Round((float64(v)/16-273.15)*10) / 10
}
