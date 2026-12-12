// co2mini は USB の CO2 計（CUSTOM CO2-mini）から CO2 と温度を読み、Home Assistant に送る。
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

type latest struct {
	co2      int
	celsius  float64
	co2At    time.Time
	tempAt   time.Time
	readable bool
}

type sensor struct {
	dev device
	mu  sync.Mutex
	v   latest
}

func (s *sensor) snapshot() latest {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.v
}

func main() {
	validateOnly := flag.Bool("validate", false, "設定を読んで確かめるだけで終わる")
	flag.Parse()

	configDir := envOr("CO2MINI_CONFIG_DIR", filepath.Join(os.Getenv("ProgramData"), "co2mini"))
	dataDir := envOr("CO2MINI_DATA_DIR", `C:\apps\co2mini\data`)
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
	log.Printf("start co2mini %s", version)
	if err != nil {
		log.Printf("config: %v", err)
		os.Exit(2)
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()

	sensors := make([]*sensor, len(cfg.Devices))
	for i, d := range cfg.Devices {
		sensors[i] = &sensor{dev: d}
		go readLoop(ctx, sensors[i], len(cfg.Devices))
	}

	ha := homeAssistant{baseURL: cfg.HomeAssistantURL, token: tok.HomeAssistantToken, client: &http.Client{Timeout: 15 * time.Second}}
	st := status{Version: version, PID: os.Getpid(), StartedAt: time.Now().Truncate(time.Second)}
	statusPath := filepath.Join(dataDir, "status.json")
	st.write(statusPath)

	tick := time.NewTicker(cfg.interval())
	defer tick.Stop()
	// 起動直後は機器が全項目を一巡するのを待ってから送る
	first := time.After(10 * time.Second)
	for {
		select {
		case <-ctx.Done():
			log.Printf("stop co2mini %s", version)
			return
		case <-first:
		case <-tick.C:
		}
		publish(ctx, ha, sensors, cfg.interval(), &st)
		st.write(statusPath)
	}
}

// 値が interval の 2 倍より古ければ、機器が止まったとみなして送らない。
func publish(ctx context.Context, ha homeAssistant, sensors []*sensor, interval time.Duration, st *status) {
	now := time.Now()
	ok := true
	for _, s := range sensors {
		v := s.snapshot()
		var posts []func() error
		if now.Sub(v.co2At) <= 2*interval {
			id, body := co2State(s.dev, v.co2)
			posts = append(posts, func() error { return ha.post(ctx, id, body) })
		}
		if now.Sub(v.tempAt) <= 2*interval {
			id, body := temperatureState(s.dev, v.celsius)
			posts = append(posts, func() error { return ha.post(ctx, id, body) })
		}
		if len(posts) == 0 {
			ok = false
			st.LastError = fmt.Sprintf("%s: 新しい値が無い", s.dev.Area)
			log.Print(st.LastError)
			continue
		}
		for _, p := range posts {
			if err := p(); err != nil {
				ok = false
				st.LastError = err.Error()
				log.Print(err)
			}
		}
	}
	if ok {
		st.LastPostAt = now.Truncate(time.Second)
		st.LastError = ""
	}
}

// 機器を開いて読み続ける。抜かれたり読めなくなったりしたら、開き直す。
func readLoop(ctx context.Context, s *sensor, configured int) {
	var key [8]byte
	for ctx.Err() == nil {
		path, err := findPath(s.dev, configured)
		if err != nil {
			log.Printf("%s: %v", s.dev.Area, err)
			sleep(ctx, 30*time.Second)
			continue
		}
		dev, err := openDevice(path, key)
		if err != nil {
			log.Printf("%s: %v", s.dev.Area, err)
			sleep(ctx, 30*time.Second)
			continue
		}
		log.Printf("%s: opened %s", s.dev.Area, path)
		// ReadFile は止まったまま待つので、終わるときはハンドルを閉じて抜けさせる
		var once sync.Once
		closeDev := func() { once.Do(dev.close) }
		done := make(chan struct{})
		go func() {
			select {
			case <-ctx.Done():
				closeDev()
			case <-done:
			}
		}()
		for {
			raw, err := dev.read()
			if err != nil {
				if ctx.Err() == nil {
					log.Printf("%s: read: %v", s.dev.Area, err)
				}
				break
			}
			r, ok := decode(raw, key)
			if !ok {
				continue
			}
			s.mu.Lock()
			switch r.item {
			case itemCO2:
				s.v.co2, s.v.co2At = co2ppm(r.value), time.Now()
			case itemTemperature:
				s.v.celsius, s.v.tempAt = celsius(r.value), time.Now()
			}
			s.mu.Unlock()
		}
		close(done)
		closeDev()
		sleep(ctx, 5*time.Second)
	}
}

func findPath(d device, configured int) (string, error) {
	paths, err := listDevicePaths()
	if err != nil {
		return "", err
	}
	if d.Path == "" {
		if len(paths) != 1 {
			return "", fmt.Errorf("CO2-mini が %d 台見つかった。1 台のときだけ path を省ける", len(paths))
		}
		return paths[0], nil
	}
	var match []string
	for _, p := range paths {
		if containsFold(p, d.Path) {
			match = append(match, p)
		}
	}
	if len(match) != 1 {
		return "", fmt.Errorf("path %q に合う CO2-mini が %d 台（見つかったのは %v）", d.Path, len(match), paths)
	}
	return match[0], nil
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
