package main

// SwitchBot の温湿度計（Meter、防水温湿度計）は、値を manufacturer data（会社 ID 0x0969）に入れて
// advertisement で流し続ける。中身は [MAC 6 バイト, 2 バイト, 温度の小数部, 温度の整数部, 湿度, ...]。
// 温度の整数部の最上位ビットが立っていればプラス。電池残量は service data にあり、tinygo の bluetooth は Windows で service data を渡さないので読まない。
const woanCompanyID = 0x0969

type mac [6]byte

type reading struct {
	celsius  float64
	humidity int
}

func decode(companyID uint16, data []byte) (mac, reading, bool) {
	if companyID != woanCompanyID || len(data) < 11 {
		return mac{}, reading{}, false
	}
	var m mac
	copy(m[:], data[:6])
	tenths := int(data[8] & 0x0f)
	whole := int(data[9] & 0x7f)
	humidity := int(data[10] & 0x7f)
	if tenths > 9 || humidity > 100 {
		return mac{}, reading{}, false
	}
	c := float64(whole*10+tenths) / 10
	// 0.0 に符号を付けると JSON が -0 になるので、0 のときは付けない
	if data[9]&0x80 == 0 && c != 0 {
		c = -c
	}
	return m, reading{celsius: c, humidity: humidity}, true
}
