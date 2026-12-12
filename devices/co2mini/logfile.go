package main

import (
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

const keepLogs = 14 * 24 * time.Hour

// 日ごとのファイル co2mini-YYYYMMDD.log に足していき、14 日より古いものは消す。
type dailyLog struct {
	dir  string
	mu   sync.Mutex
	day  string
	file *os.File
}

func openLog(dir string) (*dailyLog, error) {
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, err
	}
	l := &dailyLog{dir: dir}
	return l, l.rotate(time.Now())
}

func (l *dailyLog) Write(p []byte) (int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if now := time.Now(); now.Format("20060102") != l.day {
		if err := l.rotate(now); err != nil {
			return 0, err
		}
	}
	return l.file.Write(p)
}

func (l *dailyLog) rotate(now time.Time) error {
	day := now.Format("20060102")
	f, err := os.OpenFile(filepath.Join(l.dir, "co2mini-"+day+".log"), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o644)
	if err != nil {
		return err
	}
	if l.file != nil {
		l.file.Close()
	}
	l.file, l.day = f, day
	entries, _ := os.ReadDir(l.dir)
	for _, e := range entries {
		info, err := e.Info()
		if err == nil && strings.HasSuffix(e.Name(), ".log") && now.Sub(info.ModTime()) > keepLogs {
			os.Remove(filepath.Join(l.dir, e.Name()))
		}
	}
	return nil
}

func containsFold(s, sub string) bool {
	return strings.Contains(strings.ToLower(s), strings.ToLower(sub))
}
