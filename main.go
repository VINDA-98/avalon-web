package main

import (
	"context"
	_ "embed"
	"fmt"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/pquerna/otp/totp"
	"io"
	"log"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"
)

func newApp(pool *pgxpool.Pool, origin, key, pepper string) *App {
	return &App{db: pool, origin: origin, key: key, pepper: pepper, slots: make(chan struct{}, number("AUTH_MAX_CONCURRENCY", 2)), started: time.Now(), seen: map[string]time.Time{}, offline: map[string]time.Time{}, limits: map[string]limit{}, streams: map[chan bool]string{}}
}
func (a *App) routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/api/v1/", a.api)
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
			if now.Sub(t) > 10*time.Minute {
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
				if a.online(m.Session, 60) {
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
			if now.Sub(a.offline[id]) >= time.Hour {
				_, _ = a.db.Exec(ctx, "DELETE FROM rooms WHERE id=$1 AND (doc->>'Rev')::bigint=$2", id, r.Rev)
				a.broadcast(ids(&r))
				delete(a.offline, id)
			}
		}
		cancel()
	}
}

type adminState struct {
	sync.Mutex
	sid, last string
	until     time.Time
	hash, otp string
}

//go:embed deploy/admin.html
var adminPage string

func (a *App) management(w http.ResponseWriter, q *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Frame-Options", "DENY")
	if q.Host != "127.0.0.1:18082" {
		http.NotFound(w, q)
		return
	}
	if q.URL.Path == "/" && q.Method == "GET" {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		io.WriteString(w, adminPage)
		return
	}
	if q.URL.Path != "/admin/api/v1" || q.Method != "POST" || q.Header.Get("Origin") != "http://127.0.0.1:18082" {
		http.NotFound(w, q)
		return
	}
	q.Body = http.MaxBytesReader(w, q.Body, 2048)
	if q.ParseForm() != nil {
		fail(w, 400, "请求无效")
		return
	}
	f := q.PostForm
	kind := f.Get("kind")
	a.admin.Lock()
	defer a.admin.Unlock()
	ctx, cancel := context.WithTimeout(q.Context(), 6*time.Second)
	defer cancel()
	cookie, _ := q.Cookie("admin")
	if kind != "login" && (cookie == nil || a.admin.sid == "" || cookie.Value != a.admin.sid || time.Now().After(a.admin.until)) {
		fail(w, 403, "请重新验证")
		return
	}
	if kind == "logout" {
		a.admin.sid = ""
		reply(w, true)
		return
	}
	if kind != "list" {
		code := f.Get("otp")
		if !a.permit("admin", 8) || code == a.admin.last || !totp.Validate(code, a.admin.otp) || !validHash(f.Get("pass"), a.admin.hash) {
			fail(w, 403, "验证失败，请使用新动态码")
			return
		}
		a.admin.last = code
		if kind == "login" {
			a.admin.sid = token(32)
			a.admin.until = time.Now().Add(10 * time.Minute)
			http.SetCookie(w, &http.Cookie{Name: "admin", Value: a.admin.sid, HttpOnly: true, SameSite: http.SameSiteStrictMode, Path: "/admin/", MaxAge: 600})
		} else {
			reason := strings.TrimSpace(f.Get("reason"))
			id := f.Get("id")
			if len(reason) < 3 || len(reason) > 300 {
				fail(w, 400, "请填写简短原因")
				return
			}
			tx, e := a.db.Begin(ctx)
			if e != nil {
				dbfail(w, e)
				return
			}
			defer tx.Rollback(ctx)
			var old map[string]bool
			switch kind {
			case "stop", "resume":
				_, e = tx.Exec(ctx, "UPDATE settings SET value=$1 WHERE name='pause'", kind == "stop")
			case "close", "transfer":
				var r Room
				if tx.QueryRow(ctx, "SELECT doc FROM rooms WHERE id=$1 FOR UPDATE", id).Scan(&r) != nil || f.Get("code") != r.Code {
					fail(w, 400, "房号已变更")
					return
				}
				old = ids(&r)
				c := r.Code
				if kind == "close" {
					r.closeRoom()
				} else {
					i := 0
					fmt.Sscan(f.Get("seat"), &i)
					if !r.has(i) || !a.online(r.Members[i-1].Session, 45) || fmt.Sprint(r.Rev) != f.Get("rev") {
						fail(w, 409, "请刷新后选在线座位")
						return
					}
					r.transfer(i)
				}
				e = save(ctx, tx, &r, old, c)
			default:
				fail(w, 400, "未知操作")
				return
			}
			if e == nil {
				_, e = tx.Exec(ctx, "INSERT INTO audit(action,room,reason) VALUES ($1,$2,$3)", kind, id, reason)
			}
			if e != nil || tx.Commit(ctx) != nil {
				dbfail(w, e)
				return
			}
			a.broadcast(old)
		}
	}
	var stopped bool
	if e := a.db.QueryRow(ctx, "SELECT value FROM settings WHERE name='pause'").Scan(&stopped); e != nil {
		dbfail(w, e)
		return
	}
	rows, e := a.db.Query(ctx, "SELECT doc FROM rooms ORDER BY changed DESC")
	if e != nil {
		dbfail(w, e)
		return
	}
	defer rows.Close()
	list := []any{}
	for rows.Next() {
		var r Room
		if e = rows.Scan(&r); e != nil {
			dbfail(w, e)
			return
		}
		online := []int{}
		for i, m := range r.Members {
			if a.online(m.Session, 45) {
				online = append(online, i+1)
			}
		}
		list = append(list, map[string]any{"ID": r.ID, "Code": r.Code, "Rev": r.Rev, "Phase": r.Phase, "Seats": len(r.Members), "Online": online, "Paused": r.Paused})
	}
	reply(w, map[string]any{"Rooms": list, "Stop": stopped})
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
	if _, e = db.Exec(ctx, "SELECT s.expires, a.verifier, m.account FROM sessions s, accounts a, members m LIMIT 0"); e != nil {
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
	a.admin.hash = secret("admin_hash")
	a.admin.otp = secret("admin_otp")
	go a.cleanup()
	serve := func(addr string, h http.Handler) {
		srv := &http.Server{Addr: addr, Handler: h, ReadTimeout: 12 * time.Second, WriteTimeout: 16 * time.Second, IdleTimeout: 70 * time.Second, MaxHeaderBytes: 12288}
		log.Fatal(srv.ListenAndServe())
	}
	go serve(env("ADMIN_LISTEN", "127.0.0.1:18082"), http.HandlerFunc(a.management))
	serve(env("LISTEN", "127.0.0.1:18081"), a.routes())
}
