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
		"\xef\xbb\xbf"+`{"homeAssistantUrl": "http://ha.example:8123", "devices": [{"area": "room1"}]}`,
		`{"webhookId": "x"}`)
	c, tok, err := loadConfig(dir)
	if err != nil {
		t.Fatal(err)
	}
	if c.IntervalSeconds != 60 || tok.WebhookID != "x" || c.Devices[0].Area != "room1" {
		t.Errorf("got %+v %+v", c, tok)
	}
}

func TestLoadConfigRejects(t *testing.T) {
	cases := map[string]string{
		"unknown key":  `{"homeAssistantUrl": "http://ha.example", "devices": [{"area": "a"}], "extra": 1}`,
		"bad area":     `{"homeAssistantUrl": "http://ha.example", "devices": [{"area": "Room-1"}]}`,
		"no devices":   `{"homeAssistantUrl": "http://ha.example", "devices": []}`,
		"no path":      `{"homeAssistantUrl": "http://ha.example", "devices": [{"area": "a"}, {"area": "b"}]}`,
		"duplicate":    `{"homeAssistantUrl": "http://ha.example", "devices": [{"area": "a", "path": "x"}, {"area": "a", "path": "y"}]}`,
		"bad url":      `{"homeAssistantUrl": "ha.example", "devices": [{"area": "a"}]}`,
		"interval low": `{"homeAssistantUrl": "http://ha.example", "intervalSeconds": 1, "devices": [{"area": "a"}]}`,
	}
	for name, cfg := range cases {
		if _, _, err := loadConfig(writeConfig(t, cfg, `{"webhookId": "x"}`)); err == nil {
			t.Errorf("%s: accepted", name)
		}
	}
	ok := `{"homeAssistantUrl": "http://ha.example", "devices": [{"area": "a"}]}`
	if _, _, err := loadConfig(writeConfig(t, ok, `{"webhookId": ""}`)); err == nil {
		t.Error("accepted an empty token")
	}
}

func TestSend(t *testing.T) {
	var gotPath, gotType string
	var got sample
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath, gotType = r.URL.Path, r.Header.Get("Content-Type")
		b, _ := io.ReadAll(r.Body)
		json.Unmarshal(b, &got)
	}))
	defer srv.Close()
	ha := homeAssistant{baseURL: srv.URL + "/", webhookID: "hook", client: srv.Client()}
	if err := ha.send(context.Background(), sample{Area: "room1", CO2: 800, Temperature: 22.2}); err != nil {
		t.Fatal(err)
	}
	if gotPath != "/api/webhook/hook" || gotType != "application/json" {
		t.Errorf("path %q content-type %q", gotPath, gotType)
	}
	if got != (sample{Area: "room1", CO2: 800, Temperature: 22.2}) {
		t.Errorf("body %+v", got)
	}
}

func TestSendError(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, "nope", http.StatusMethodNotAllowed)
	}))
	defer srv.Close()
	ha := homeAssistant{baseURL: srv.URL, webhookID: "hook", client: srv.Client()}
	if err := ha.send(context.Background(), sample{Area: "room1"}); err == nil || !strings.Contains(err.Error(), "405") {
		t.Errorf("err = %v", err)
	}
	down := homeAssistant{baseURL: "http://127.0.0.1:1", webhookID: "secret-hook", client: srv.Client()}
	err := down.send(context.Background(), sample{Area: "room1"})
	if err == nil || strings.Contains(err.Error(), "secret-hook") {
		t.Errorf("err = %v", err)
	}
}
