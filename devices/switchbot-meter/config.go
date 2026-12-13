package main

import (
	"bytes"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

// config.json。秘密でない値だけを置く。
type config struct {
	HomeAssistantURL string   `json:"homeAssistantUrl"`
	IntervalSeconds  int      `json:"intervalSeconds"`
	Devices          []device `json:"devices"`
}

// 置き場所ごとの温湿度計。advertisement に入っている MAC で見分ける。
type device struct {
	Area string `json:"area"`
	MAC  string `json:"mac"`
}

// tokens.json。
type tokens struct {
	WebhookID string `json:"webhookId"`
}

var areaPattern = regexp.MustCompile(`^[a-z][a-z0-9_]{0,31}$`)

func (c config) interval() time.Duration { return time.Duration(c.IntervalSeconds) * time.Second }

func loadConfig(dir string) (config, tokens, error) {
	var c config
	var t tokens
	if err := readStrict(filepath.Join(dir, "config.json"), &c); err != nil {
		return c, t, err
	}
	if err := readStrict(filepath.Join(dir, "tokens.json"), &t); err != nil {
		return c, t, err
	}
	if c.IntervalSeconds == 0 {
		c.IntervalSeconds = 60
	}
	return c, t, validate(c, t)
}

func validate(c config, t tokens) error {
	var errs []error
	u, err := url.Parse(c.HomeAssistantURL)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		errs = append(errs, fmt.Errorf("homeAssistantUrl %q は http(s) の URL でない", c.HomeAssistantURL))
	}
	if c.IntervalSeconds < 10 || c.IntervalSeconds > 3600 {
		errs = append(errs, fmt.Errorf("intervalSeconds %d は 10 から 3600 の間でない", c.IntervalSeconds))
	}
	if len(c.Devices) == 0 {
		errs = append(errs, errors.New("devices が空"))
	}
	areas := map[string]bool{}
	macs := map[mac]bool{}
	for i, d := range c.Devices {
		if !areaPattern.MatchString(d.Area) {
			errs = append(errs, fmt.Errorf("devices[%d].area %q は英小文字・数字・_ でない", i, d.Area))
		}
		if areas[d.Area] {
			errs = append(errs, fmt.Errorf("devices[%d].area %q が重複している", i, d.Area))
		}
		areas[d.Area] = true
		m, err := parseMAC(d.MAC)
		if err != nil {
			errs = append(errs, fmt.Errorf("devices[%d].mac: %w", i, err))
			continue
		}
		if macs[m] {
			errs = append(errs, fmt.Errorf("devices[%d].mac %q が重複している", i, d.MAC))
		}
		macs[m] = true
	}
	if t.WebhookID == "" {
		errs = append(errs, errors.New("tokens.json の webhookId が空"))
	}
	return errors.Join(errs...)
}

// aa:bb:cc:dd:ee:ff の形。大文字でもよい。
func parseMAC(s string) (mac, error) {
	var m mac
	parts := strings.Split(s, ":")
	if len(parts) != 6 {
		return m, fmt.Errorf("%q は aa:bb:cc:dd:ee:ff の形でない", s)
	}
	for i, p := range parts {
		b, err := hex.DecodeString(p)
		if err != nil || len(b) != 1 {
			return m, fmt.Errorf("%q は aa:bb:cc:dd:ee:ff の形でない", s)
		}
		m[i] = b[0]
	}
	return m, nil
}

// 未知のキーは打ち間違いとして拒む。メモ帳が付ける BOM は読み飛ばす。
func readStrict(path string, v any) error {
	b, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	b = bytes.TrimPrefix(b, []byte("\xef\xbb\xbf"))
	dec := json.NewDecoder(bytes.NewReader(b))
	dec.DisallowUnknownFields()
	if err := dec.Decode(v); err != nil {
		return fmt.Errorf("%s: %w", path, err)
	}
	return nil
}
