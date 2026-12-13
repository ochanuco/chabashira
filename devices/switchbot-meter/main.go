// switchbot-meter は SwitchBot の温湿度計が Bluetooth で流す温度と湿度を受け、Home Assistant に送る。
package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"sync"
	"time"
)

// 受信は数秒から 1 分おきに届く。どの温湿度計からもこれより長く届かなければ、scan をやり直す。
// scan を始めてから一度も届かないときは、始め方が悪かったとみて早めにやり直す。
const (
	silenceLimit    = 5 * time.Minute
	firstHeardLimit = 90 * time.Second
)

type latest struct {
	reading
	at time.Time
}

// MAC ごとの最新の値。scan のスレッドが書き、送る側が読む。
type store struct {
	mu    sync.Mutex
	byMAC map[mac]latest
	last  time.Time
}

func newStore(devices []device) *store {
	s := &store{byMAC: map[mac]latest{}}
	for _, d := range devices {
		m, _ := parseMAC(d.MAC)
		s.byMAC[m] = latest{}
	}
	return s
}

// 設定にない MAC は読み捨てる。近所の SwitchBot の機器も同じ会社 ID で流している。
func (s *store) handle(companyID uint16, data []byte, now time.Time) {
	m, r, ok := decode(companyID, data)
	if !ok {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, known := s.byMAC[m]; !known {
		return
	}
	s.byMAC[m] = latest{reading: r, at: now}
	s.last = now
}

func (s *store) get(m mac) latest {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.byMAC[m]
}

func (s *store) lastSeen() time.Time {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.last
}

func main() {
	validateOnly := flag.Bool("validate", false, "設定を読んで確かめるだけで終わる")
	flag.Parse()

	configDir := envOr("SWITCHBOT_METER_CONFIG_DIR", filepath.Join(os.Getenv("ProgramData"), "switchbot-meter"))
	dataDir := envOr("SWITCHBOT_METER_DATA_DIR", `C:\apps\switchbot-meter\data`)
	version := releaseVersion()

	cfg, tok, err := loadConfig(configDir)
	if *validateOnly {
		if err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(2)
		}
		fmt.Printf("config ok: %d devices, every %ds\n", len(cfg.Devices), cfg.IntervalSeconds)
		return
	}

	logs, err2 := openLog(filepath.Join(dataDir, "logs"))
	if err2 != nil {
		fmt.Fprintln(os.Stderr, err2)
		os.Exit(1)
	}
	log.SetOutput(io.MultiWriter(os.Stderr, logs))
	log.SetFlags(log.LstdFlags | log.Lmicroseconds)
	log.Printf("start switchbot-meter %s", version)
	if err != nil {
		log.Printf("config: %v", err)
		os.Exit(2)
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()

	st := newStore(cfg.Devices)
	go scanLoop(ctx, st)

	ha := homeAssistant{baseURL: cfg.HomeAssistantURL, webhookID: tok.WebhookID, client: &http.Client{Timeout: 15 * time.Second}}
	status := status{Version: version, PID: os.Getpid(), StartedAt: time.Now().Truncate(time.Second)}
	statusPath := filepath.Join(dataDir, "status.json")
	status.write(statusPath)

	// 受信の間は最長で 1 分ほど空くので、全部の温湿度計から一度受けるのを待ってから送り始める
	sleep(ctx, 65*time.Second)
	tick := time.NewTicker(cfg.interval())
	defer tick.Stop()
	for ctx.Err() == nil {
		publish(ctx, ha, st, cfg.Devices, cfg.interval(), time.Now(), &status)
		status.write(statusPath)
		select {
		case <-ctx.Done():
		case <-tick.C:
		}
	}
	log.Printf("stop switchbot-meter %s", version)
}

// interval の 2 倍より新しい値だけを送る。古ければ、その温湿度計の電波が届いていないとみなす。
func publish(ctx context.Context, ha homeAssistant, st *store, devices []device, interval time.Duration, now time.Time, status *status) {
	ok := true
	for _, d := range devices {
		m, _ := parseMAC(d.MAC)
		v := st.get(m)
		if now.Sub(v.at) > 2*interval {
			ok = false
			status.LastError = fmt.Sprintf("%s: 新しい値が無い", d.Area)
			log.Print(status.LastError)
			continue
		}
		if err := ha.send(ctx, sample{Area: d.Area, Temperature: v.celsius, Humidity: v.humidity}); err != nil {
			ok = false
			status.LastError = err.Error()
			log.Print(err)
		}
	}
	if ok {
		status.LastPostAt = now.Truncate(time.Second)
		status.LastError = ""
	}
}

// scan を動かし続ける。失敗したり、受信が silenceLimit より長く途切れたりしたら、やり直す。
func scanLoop(ctx context.Context, st *store) {
	for ctx.Err() == nil {
		started := time.Now()
		scanCtx, cancel := context.WithCancel(ctx)
		go watchSilence(scanCtx, cancel, st, started)
		err := scan(scanCtx, func(companyID uint16, data []byte) { st.handle(companyID, data, time.Now()) })
		silent := scanCtx.Err() != nil && ctx.Err() == nil
		cancel()
		switch {
		case ctx.Err() != nil:
			return
		case silent:
			log.Print("scan: 受信が途切れたので、やり直す")
		case err != nil:
			log.Printf("scan: %v", err)
		default:
			log.Print("scan: 止まったので、やり直す")
		}
		sleep(ctx, 5*time.Second)
	}
}

func watchSilence(ctx context.Context, cancel context.CancelFunc, st *store, started time.Time) {
	t := time.NewTicker(10 * time.Second)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case now := <-t.C:
			if silent(now, started, st.lastSeen()) {
				cancel()
				return
			}
		}
	}
}

type status struct {
	Version    string    `json:"version"`
	PID        int       `json:"pid"`
	StartedAt  time.Time `json:"startedAt"`
	LastPostAt time.Time `json:"lastPostAt"`
	LastError  string    `json:"lastError"`
}

// check.ps1 が読む。書きかけを読ませないよう、別名で書いてから置き換える。時刻は 5.1 の [datetime] が読めるよう秒に切り詰めておく。
func (s status) write(path string) {
	b, _ := json.MarshalIndent(s, "", "  ")
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, b, 0o644); err != nil {
		log.Printf("status: %v", err)
		return
	}
	if err := os.Rename(tmp, path); err != nil {
		log.Printf("status: %v", err)
	}
}

// release.json は exe と同じフォルダにある。
func releaseVersion() string {
	exe, err := os.Executable()
	if err != nil {
		return "dev"
	}
	var r struct {
		Version string `json:"version"`
	}
	b, err := os.ReadFile(filepath.Join(filepath.Dir(exe), "release.json"))
	if err != nil || json.Unmarshal(b, &r) != nil || r.Version == "" {
		return "dev"
	}
	return r.Version
}

func envOr(name, def string) string {
	if v := os.Getenv(name); v != "" {
		return v
	}
	return def
}

func sleep(ctx context.Context, d time.Duration) {
	select {
	case <-ctx.Done():
	case <-time.After(d):
	}
}

func silent(now, started, lastSeen time.Time) bool {
	if lastSeen.Before(started) {
		return now.Sub(started) > firstHeardLimit
	}
	return now.Sub(lastSeen) > silenceLimit
}
