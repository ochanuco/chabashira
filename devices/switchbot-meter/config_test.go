package main

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func writeConfig(t *testing.T, config, tokens string) string {
	t.Helper()
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, "config.json"), []byte(config), 0o600)
	os.WriteFile(filepath.Join(dir, "tokens.json"), []byte(tokens), 0o600)
	return dir
}

func TestLoadConfig(t *testing.T) {
	dir := writeConfig(t,
		"\xef\xbb\xbf"+`{"homeAssistantUrl": "http://ha.example:8123", "devices": [{"area": "room1", "mac": "02:00:00:00:00:0A"}]}`,
		`{"webhookId": "x"}`)
	c, tok, err := loadConfig(dir)
	if err != nil {
		t.Fatal(err)
	}
	if c.IntervalSeconds != 60 || tok.WebhookID != "x" || c.Devices[0].Area != "room1" {
		t.Errorf("got %+v %+v", c, tok)
	}
	if m, _ := parseMAC(c.Devices[0].MAC); m != (mac{0x02, 0, 0, 0, 0, 0x0a}) {
		t.Errorf("mac %x", m)
	}
}

func TestLoadConfigRejects(t *testing.T) {
	cases := map[string]string{
		"unknown key":    `{"homeAssistantUrl": "http://ha.example", "devices": [{"area": "a", "mac": "02:00:00:00:00:01"}], "extra": 1}`,
		"bad area":       `{"homeAssistantUrl": "http://ha.example", "devices": [{"area": "Room-1", "mac": "02:00:00:00:00:01"}]}`,
		"no devices":     `{"homeAssistantUrl": "http://ha.example", "devices": []}`,
		"no mac":         `{"homeAssistantUrl": "http://ha.example", "devices": [{"area": "a"}]}`,
		"bad mac":        `{"homeAssistantUrl": "http://ha.example", "devices": [{"area": "a", "mac": "02-00-00-00-00-01"}]}`,
		"short mac":      `{"homeAssistantUrl": "http://ha.example", "devices": [{"area": "a", "mac": "02:00:00:00:01"}]}`,
		"duplicate area": `{"homeAssistantUrl": "http://ha.example", "devices": [{"area": "a", "mac": "02:00:00:00:00:01"}, {"area": "a", "mac": "02:00:00:00:00:02"}]}`,
		"duplicate mac":  `{"homeAssistantUrl": "http://ha.example", "devices": [{"area": "a", "mac": "02:00:00:00:00:01"}, {"area": "b", "mac": "02:00:00:00:00:01"}]}`,
		"bad url":        `{"homeAssistantUrl": "ha.example", "devices": [{"area": "a", "mac": "02:00:00:00:00:01"}]}`,
		"interval low":   `{"homeAssistantUrl": "http://ha.example", "intervalSeconds": 1, "devices": [{"area": "a", "mac": "02:00:00:00:00:01"}]}`,
	}
	for name, cfg := range cases {
		if _, _, err := loadConfig(writeConfig(t, cfg, `{"webhookId": "x"}`)); err == nil {
			t.Errorf("%s: accepted", name)
		}
	}
	ok := `{"homeAssistantUrl": "http://ha.example", "devices": [{"area": "a", "mac": "02:00:00:00:00:01"}]}`
	if _, _, err := loadConfig(writeConfig(t, ok, `{"webhookId": ""}`)); err == nil {
		t.Error("accepted an empty token")
	}
}

func TestSend(t *testing.T) {
	var gotPath, gotType string
	var got sample
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath, gotType = r.URL.Path, r.Header.Get("Content-Type")
		json.NewDecoder(r.Body).Decode(&got)
	}))
	defer srv.Close()
	ha := homeAssistant{baseURL: srv.URL + "/", webhookID: "hook", client: srv.Client()}
	if err := ha.send(context.Background(), sample{Area: "room1", Temperature: -2.5, Humidity: 70}); err != nil {
		t.Fatal(err)
	}
	if gotPath != "/api/webhook/hook" || gotType != "application/json" || got != (sample{"room1", -2.5, 70}) {
		t.Errorf("got %s %s %+v", gotPath, gotType, got)
	}
}

func TestSendHidesWebhookID(t *testing.T) {
	ha := homeAssistant{baseURL: "http://127.0.0.1:1", webhookID: "secret-hook", client: &http.Client{Timeout: time.Second}}
	err := ha.send(context.Background(), sample{Area: "room1"})
	if err == nil || strings.Contains(err.Error(), "secret-hook") {
		t.Errorf("got %v", err)
	}
}

func TestPublish(t *testing.T) {
	var got []sample
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var s sample
		json.NewDecoder(r.Body).Decode(&s)
		got = append(got, s)
		io.Copy(io.Discard, r.Body)
	}))
	defer srv.Close()
	ha := homeAssistant{baseURL: srv.URL, webhookID: "hook", client: srv.Client()}
	devices := []device{{Area: "fresh", MAC: "02:00:00:00:00:01"}, {Area: "stale", MAC: "02:00:00:00:00:02"}}
	st := newStore(devices)
	now := time.Now()
	st.handle(woanCompanyID, []byte{0x02, 0, 0, 0, 0, 0x01, 0, 0, 0x02, 0x80 | 20, 50}, now.Add(-30*time.Second))
	st.handle(woanCompanyID, []byte{0x02, 0, 0, 0, 0, 0x02, 0, 0, 0x02, 0x80 | 20, 50}, now.Add(-3*time.Minute))
	// 設定にない MAC は捨てる
	st.handle(woanCompanyID, []byte{0x02, 0, 0, 0, 0, 0x03, 0, 0, 0x02, 0x80 | 20, 50}, now)

	var status status
	publish(context.Background(), ha, st, devices, time.Minute, now, &status)
	if len(got) != 1 || got[0] != (sample{"fresh", 20.2, 50}) {
		t.Errorf("sent %+v", got)
	}
	if !status.LastPostAt.IsZero() || !strings.Contains(status.LastError, "stale") {
		t.Errorf("status %+v", status)
	}

	st.handle(woanCompanyID, []byte{0x02, 0, 0, 0, 0, 0x02, 0, 0, 0x01, 0x80 | 5, 60}, now)
	got = nil
	publish(context.Background(), ha, st, devices, time.Minute, now, &status)
	if len(got) != 2 || status.LastPostAt.IsZero() || status.LastError != "" {
		t.Errorf("sent %+v status %+v", got, status)
	}
	if !st.lastSeen().Equal(now) {
		t.Errorf("lastSeen %v", st.lastSeen())
	}
}
