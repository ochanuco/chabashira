package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"time"
)

// config.json。秘密でない値だけを置く。
type config struct {
	HomeAssistantURL string   `json:"homeAssistantUrl"`
	IntervalSeconds  int      `json:"intervalSeconds"`
	Devices          []device `json:"devices"`
}

// 部屋ごとの CO2 計。シリアルは個体を区別しないので、同じ PC に複数挿すときは
// HID のデバイスパスに含まれる文字列（USB の差し口で変わる部分）で見分ける。
type device struct {
	Area     string `json:"area"`
	AreaName string `json:"areaName"`
	Path     string `json:"path"`
}

// tokens.json。
type tokens struct {
	HomeAssistantToken string `json:"homeAssistantToken"`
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
	seen := map[string]bool{}
	for i, d := range c.Devices {
		if !areaPattern.MatchString(d.Area) {
			errs = append(errs, fmt.Errorf("devices[%d].area %q は英小文字・数字・_ でない", i, d.Area))
		}
		if seen[d.Area] {
			errs = append(errs, fmt.Errorf("devices[%d].area %q が重複している", i, d.Area))
		}
		seen[d.Area] = true
		if d.AreaName == "" {
			errs = append(errs, fmt.Errorf("devices[%d].areaName が空", i))
		}
		if len(c.Devices) > 1 && d.Path == "" {
			errs = append(errs, fmt.Errorf("devices[%d].path が空。複数の機器はパスで見分ける", i))
		}
	}
	if t.HomeAssistantToken == "" {
		errs = append(errs, errors.New("tokens.json の homeAssistantToken が空"))
	}
	return errors.Join(errs...)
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
