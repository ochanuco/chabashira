package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
)

// Home Assistant の webhook switchbot_meter に置き場所ごとの値を送る。HA の template が置き場所ごとのセンサーにする
// （ochanuco/chabatake の docker01/chanoma/configuration.yaml）。
type homeAssistant struct {
	baseURL   string
	webhookID string
	client    *http.Client
}

type sample struct {
	Area        string  `json:"area"`
	Temperature float64 `json:"temperature"`
	Humidity    int     `json:"humidity"`
}

func (h homeAssistant) send(ctx context.Context, s sample) error {
	body, err := json.Marshal(s)
	if err != nil {
		return err
	}
	u := strings.TrimRight(h.baseURL, "/") + "/api/webhook/" + h.webhookID
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, u, bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	res, err := h.client.Do(req)
	if err != nil {
		// URL に webhook の ID が入るので、エラーの文言から外す
		return fmt.Errorf("POST webhook (%s): %w", s.Area, redact(err, h.webhookID))
	}
	defer res.Body.Close()
	// HA は ID を知らない webhook にも 200 を返すので、届いたかは HA のセンサーで確かめる
	if res.StatusCode != http.StatusOK {
		msg, _ := io.ReadAll(io.LimitReader(res.Body, 512))
		return fmt.Errorf("POST webhook (%s): %s %s", s.Area, res.Status, strings.TrimSpace(string(msg)))
	}
	return nil
}

type redactedError struct{ msg string }

func (e redactedError) Error() string { return e.msg }

func redact(err error, secret string) error {
	if secret == "" {
		return err
	}
	return redactedError{strings.ReplaceAll(err.Error(), secret, "<webhook>")}
}
