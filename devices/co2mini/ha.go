package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
)

// Home Assistant の REST API（POST /api/states/<entity_id>）で値を置く。
// こうして置いた entity は HA を再起動すると消えるので、毎回送り直す。
type homeAssistant struct {
	baseURL string
	token   string
	client  *http.Client
}

type state struct {
	State      string         `json:"state"`
	Attributes map[string]any `json:"attributes"`
}

func co2State(d device, ppm int) (string, state) {
	return "sensor.co2_" + d.Area, state{
		State: strconv.Itoa(ppm),
		Attributes: map[string]any{
			"unit_of_measurement": "ppm",
			"device_class":        "carbon_dioxide",
			"state_class":         "measurement",
			"friendly_name":       d.AreaName + " CO2",
			"area":                d.Area,
			"area_name":           d.AreaName,
			"device":              "co2-mini",
		},
	}
}

func temperatureState(d device, c float64) (string, state) {
	return "sensor.temperature_" + d.Area, state{
		State: strconv.FormatFloat(c, 'f', 1, 64),
		Attributes: map[string]any{
			"unit_of_measurement": "°C",
			"device_class":        "temperature",
			"state_class":         "measurement",
			"friendly_name":       d.AreaName + " 温度",
			"area":                d.Area,
			"area_name":           d.AreaName,
			"device":              "co2-mini",
		},
	}
}

func (h homeAssistant) post(ctx context.Context, entityID string, s state) error {
	body, err := json.Marshal(s)
	if err != nil {
		return err
	}
	u := strings.TrimRight(h.baseURL, "/") + "/api/states/" + entityID
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, u, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+h.token)
	req.Header.Set("Content-Type", "application/json")
	res, err := h.client.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK && res.StatusCode != http.StatusCreated {
		msg, _ := io.ReadAll(io.LimitReader(res.Body, 512))
		return fmt.Errorf("POST %s: %s %s", entityID, res.Status, strings.TrimSpace(string(msg)))
	}
	return nil
}
