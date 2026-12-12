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
		"\xef\xbb\xbf"+`{"homeAssistantUrl": "http://ha.example:8123", "devices": [{"area": "room1", "areaName": "部屋 1"}]}`,
		`{"homeAssistantToken": "x"}`)
	c, tok, err := loadConfig(dir)
	if err != nil {
		t.Fatal(err)
	}
	if c.IntervalSeconds != 60 || tok.HomeAssistantToken != "x" || c.Devices[0].Area != "room1" {
		t.Errorf("got %+v %+v", c, tok)
	}
}

func TestLoadConfigRejects(t *testing.T) {
	cases := map[string]string{
		"unknown key":  `{"homeAssistantUrl": "http://ha.example", "devices": [{"area": "a", "areaName": "A"}], "extra": 1}`,
		"bad area":     `{"homeAssistantUrl": "http://ha.example", "devices": [{"area": "Room-1", "areaName": "A"}]}`,
		"no devices":   `{"homeAssistantUrl": "http://ha.example", "devices": []}`,
		"no path":      `{"homeAssistantUrl": "http://ha.example", "devices": [{"area": "a", "areaName": "A"}, {"area": "b", "areaName": "B"}]}`,
		"duplicate":    `{"homeAssistantUrl": "http://ha.example", "devices": [{"area": "a", "areaName": "A", "path": "x"}, {"area": "a", "areaName": "B", "path": "y"}]}`,
		"bad url":      `{"homeAssistantUrl": "ha.example", "devices": [{"area": "a", "areaName": "A"}]}`,
		"interval low": `{"homeAssistantUrl": "http://ha.example", "intervalSeconds": 1, "devices": [{"area": "a", "areaName": "A"}]}`,
	}
	for name, cfg := range cases {
		if _, _, err := loadConfig(writeConfig(t, cfg, `{"homeAssistantToken": "x"}`)); err == nil {
			t.Errorf("%s: accepted", name)
		}
	}
	ok := `{"homeAssistantUrl": "http://ha.example", "devices": [{"area": "a", "areaName": "A"}]}`
	if _, _, err := loadConfig(writeConfig(t, ok, `{"homeAssistantToken": ""}`)); err == nil {
		t.Error("accepted an empty token")
	}
}

func TestPost(t *testing.T) {
	var gotPath, gotAuth string
	var got state
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath, gotAuth = r.URL.Path, r.Header.Get("Authorization")
		b, _ := io.ReadAll(r.Body)
		json.Unmarshal(b, &got)
		w.WriteHeader(http.StatusCreated)
	}))
	defer srv.Close()
	ha := homeAssistant{baseURL: srv.URL + "/", token: "tok", client: srv.Client()}
	id, body := temperatureState(device{Area: "room1", AreaName: "部屋 1"}, 22.2)
	if err := ha.post(context.Background(), id, body); err != nil {
		t.Fatal(err)
	}
	if gotPath != "/api/states/sensor.temperature_room1" || gotAuth != "Bearer tok" {
		t.Errorf("path %q auth %q", gotPath, gotAuth)
	}
	if got.State != "22.2" || got.Attributes["area"] != "room1" || got.Attributes["unit_of_measurement"] != "°C" {
		t.Errorf("body %+v", got)
	}
}

func TestPostError(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, "401: Unauthorized", http.StatusUnauthorized)
	}))
	defer srv.Close()
	ha := homeAssistant{baseURL: srv.URL, token: "bad", client: srv.Client()}
	id, body := co2State(device{Area: "room1", AreaName: "部屋 1"}, 800)
	err := ha.post(context.Background(), id, body)
	if err == nil || !strings.Contains(err.Error(), "401") {
		t.Errorf("err = %v", err)
	}
}
