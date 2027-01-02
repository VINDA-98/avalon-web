package main

import (
	"context"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

func newApp(pool *pgxpool.Pool, origin, key, pepper string) *App {
	return &App{db: pool, origin: origin, key: key, pepper: pepper, slots: make(chan struct{}, number("AUTH_MAX_CONCURRENCY", 2)), started: time.Now(), seen: map[string]time.Time{}, offline: map[string]time.Time{}, limits: map[string]limit{}, streams: map[chan bool]string{}}
}

func (a *App) routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/api/v1/", a.measured)
	mux.HandleFunc("GET /livez", func(w http.ResponseWriter, q *http.Request) { reply(w, true) })
	mux.HandleFunc("GET /readyz", func(w http.ResponseWriter, q *http.Request) {
		ctx, cancel := context.WithTimeout(q.Context(), 2*time.Second)
		defer cancel()
		var b bool
		if a.db.QueryRow(ctx, "SELECT value FROM settings WHERE name='pause'").Scan(&b) != nil {
			fail(w, 503, "unavailable")
			return
		}
		reply(w, true)
	})
	return mux
}

func (a *App) cleanup() {
	ticker := time.NewTicker(time.Minute)
	defer ticker.Stop()
	for now := range ticker.C {
		a.mu.Lock()
		for s, t := range a.seen {
			if now.Sub(t) > max(10*time.Minute, time.Duration(a.policy().Inherit)*time.Second) {
				delete(a.seen, s)
			}
		}
		for k, l := range a.limits {
			if now.Sub(l.at) > time.Minute {
				delete(a.limits, k)
			}
		}
		a.mu.Unlock()
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		a.maintenance(ctx)
		_, _ = a.db.Exec(ctx, "DELETE FROM audit WHERE created < now()-interval '30 days'")
		_, _ = a.db.Exec(ctx, "DELETE FROM sessions s WHERE expires < now()-interval '1 day' AND NOT EXISTS (SELECT FROM members m WHERE m.sid=s.sid)")
		rows, e := a.db.Query(ctx, "SELECT id FROM rooms")
		valid := map[string]bool{}
		if e == nil {
			for rows.Next() {
				var id string
				if rows.Scan(&id) == nil {
					valid[id] = true
				}
			}
			rows.Close()
		}
		for id := range a.offline {
			if !valid[id] {
				delete(a.offline, id)
			}
		}
		for id := range valid {
			var r Room
			if a.db.QueryRow(ctx, "SELECT doc FROM rooms WHERE id=$1", id).Scan(&r) != nil {
				delete(a.offline, id)
				continue
			}
			if r.inGame() {
				delete(a.offline, id)
				continue
			}
			anyOnline := false
			for _, m := range r.Members {
				if a.online(m.Session, max(60, a.policy().Offline)) {
					anyOnline = true
				}
			}
			if anyOnline {
				delete(a.offline, id)
				continue
			}
			if a.offline[id].IsZero() {
				a.offline[id] = now
				continue
			}
			if now.Sub(a.offline[id]) >= time.Duration(a.policy().Recycle)*time.Minute {
				a.recycle(ctx, r)
				delete(a.offline, id)
			}
		}
		cancel()
	}
}

func main() {
	if len(os.Args) == 2 && os.Args[1] == "health" {
		c := &http.Client{Timeout: 2 * time.Second}
		res, e := c.Get("http://127.0.0.1:8080/readyz")
		if e != nil || res.StatusCode != 200 {
			os.Exit(1)
		}
		res.Body.Close()
		return
	}
	if len(os.Args) > 1 && os.Args[1] == "hash" {
		b, _ := io.ReadAll(io.LimitReader(os.Stdin, 256))
		s := strings.TrimSpace(string(b))
		if s == "" {
			os.Exit(1)
		}
		fmt.Println(hash(s, token(16)))
		return
	}
	ctx := context.Background()
	config, e := pgxpool.ParseConfig(secret("db_url"))
	if e != nil {
		log.Fatal("invalid DB configuration")
	}
	config.MaxConns = int32(number("DB_MAX_OPEN_CONNS", 6))
	config.ConnConfig.Tracer = poolTiming{}
	db, e := pgxpool.NewWithConfig(ctx, config)
	if e != nil {
		log.Fatal("pool init failed")
	}
	if os.Getenv("LOCAL_INIT") == "1" {
		if _, e = db.Exec(ctx, schema); e != nil {
			log.Fatal(e)
		}
	}
	origin := os.Getenv("PUBLIC_ORIGIN")
	if !strings.HasPrefix(origin, "https://") && !strings.HasPrefix(origin, "http://127.0.0.1:") {
		log.Fatal("invalid origin")
	}
	// Fail the new container before readiness if the account migration is missing.
	if _, e = db.Exec(ctx, "SELECT s.expires, a.verifier, m.account, h.last_role FROM sessions s, accounts a, members m, role_runs h LIMIT 0"); e != nil {
		log.Fatal("account schema or grants missing")
	}
	a := newApp(db, origin, secret("create_hash"), secret("session_key"))
	a.inviteHash = secret("invite_hash")
	a.tracks = loadTracks()
	if len(a.tracks) > 0 {
		a.audioKey = []byte(secret("audio_key"))
		if len(a.audioKey) < 32 {
			log.Fatal("逐风专用密钥长度不足")
		}
	}
	if err := a.initConsole(ctx, secret("admin_hash")); err != nil {
		log.Fatalf("管理服务初始化失败 %T，请核对管理来源、数据库升级和管理员配置", err)
	}
	go a.cleanup()
	serve := func(addr string, h http.Handler) {
		srv := &http.Server{Addr: addr, Handler: h, ReadTimeout: 12 * time.Second, WriteTimeout: 16 * time.Second, IdleTimeout: 70 * time.Second, MaxHeaderBytes: 12288}
		log.Fatal(srv.ListenAndServe())
	}
	go serve(env("ADMIN_LISTEN", "127.0.0.1:18082"), http.HandlerFunc(a.management))
	serve(env("LISTEN", "127.0.0.1:18081"), a.routes())
}
