package main

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	_ "embed"
	"encoding/base64"
	"encoding/json"
	"errors"
	"github.com/coder/websocket"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/crypto/argon2"
	"io"
	"log"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"
)

//go:embed deploy/schema.sql
var schema string

type limit struct {
	at time.Time
	n  int
}
type App struct {
	tracks                          map[string]track
	audioKey                        []byte
	db                              *pgxpool.Pool
	origin, key, pepper, inviteHash string
	slots                           chan struct{}
	started                         time.Time
	mu                              sync.Mutex
	seen                            map[string]time.Time
	limits                          map[string]limit
	streams                         map[chan bool]string
	feeds                           map[chan bool]*roomFeed
	offline                         map[string]time.Time
	admin                           consoleState
}

func env(k, def string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return def
}
func number(k string, def int) int {
	n, e := strconv.Atoi(os.Getenv(k))
	if e != nil || n < 1 || n > 32 {
		return def
	}
	return n
}
func secret(name string) string {
	b, e := os.ReadFile(env("SECRET_DIR", "/run/secrets") + "/" + name)
	if e != nil || len(b) < 16 {
		log.Fatal("缺少私密配置 ", name)
	}
	return strings.TrimSpace(string(b))
}
func token(n int) string {
	b := make([]byte, n)
	if _, e := rand.Read(b); e != nil {
		panic(e)
	}
	return base64.RawURLEncoding.EncodeToString(b)
}
func shortCode() string {
	const chars = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
	s := ""
	for i := 0; i < 8; i++ {
		s += string(chars[random(len(chars))])
	}
	return s
}
func sign(k, s string) string {
	h := hmac.New(sha256.New, []byte(k))
	h.Write([]byte(s))
	return base64.RawURLEncoding.EncodeToString(h.Sum(nil))
}
func hash(pass, salt string) string {
	return salt + "." + base64.RawURLEncoding.EncodeToString(argon2.IDKey([]byte(pass), []byte(salt), 2, 19*1024, 1, 32))
}
func validHash(pass, stored string) bool {
	salt, _, ok := strings.Cut(stored, ".")
	return ok && hmac.Equal([]byte(hash(pass, salt)), []byte(stored))
}
func (a *App) permit(k string, n int) bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	l := a.limits[k]
	if time.Since(l.at) > time.Minute {
		l = limit{time.Now(), 0}
	}
	if l.n >= n || len(a.limits) > 50000 {
		return false
	}
	l.n++
	a.limits[k] = l
	return true
}
func (a *App) online(sid string, n int) bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	return sid != "" && time.Since(a.seen[sid]) < time.Duration(n)*time.Second
}
func (a *App) touch(s string)                { a.mu.Lock(); a.seen[s] = time.Now(); a.mu.Unlock() }
func (a *App) broadcast(ids map[string]bool) { a.publish(ids, nil) }
func (a *App) publish(ids map[string]bool, r *Room) {
	a.mu.Lock()
	defer a.mu.Unlock()
	for ch, sid := range a.streams {
		if ids[sid] {
			if f := a.feeds[ch]; f != nil {
				f.offer(r)
			}
			select {
			case ch <- true:
			default:
			}
		}
	}
}
func ids(r *Room) map[string]bool {
	out := map[string]bool{}
	for _, p := range r.Members {
		if p.Session != "" {
			out[p.Session] = true
		}
	}
	for _, p := range r.Spectators {
		if p.Session != "" {
			out[p.Session] = true
		}
	}
	return out
}
func (a *App) stream(w http.ResponseWriter, q *http.Request, sid string) {
	a.mu.Lock()
	count := 0
	for _, s := range a.streams {
		if s == sid {
			count++
		}
	}
	if count >= 5 || len(a.streams) >= 400 {
		a.mu.Unlock()
		http.Error(w, "busy", 429)
		return
	}
	ch := make(chan bool, 1)
	a.streams[ch] = sid
	a.mu.Unlock()
	defer func() { a.mu.Lock(); delete(a.streams, ch); delete(a.feeds, ch); a.mu.Unlock() }()
	conn, e := websocket.Accept(w, q, &websocket.AcceptOptions{Subprotocols: []string{feedProtocol}})
	if e != nil {
		return
	}
	defer conn.CloseNow()
	if conn.Subprotocol() == feedProtocol {
		a.runFeed(q.Context(), conn, ch, sid)
		return
	}
	ctx := conn.CloseRead(q.Context())
	beat := time.NewTicker(15 * time.Second)
	defer beat.Stop()
	for {
		t := []byte("update")
		select {
		case <-ctx.Done():
			return
		case <-ch:
		case <-beat.C:
			t = []byte("heartbeat")
		}
		c, cancel := context.WithTimeout(ctx, 4*time.Second)
		e = conn.Write(c, websocket.MessageText, t)
		cancel()
		if e != nil {
			return
		}
	}
}
func reply(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	start := time.Now()
	data, err := json.Marshal(v)
	if err != nil {
		fail(w, 500, "暂时无法读取，请重新同步")
		return
	}
	if s, ok := w.(*responseStats); ok {
		s.stats.encode.Store(time.Since(start).Microseconds())
	}
	_, _ = w.Write(append(data, '\n'))
}
func fail(w http.ResponseWriter, n int, s string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(n)
	json.NewEncoder(w).Encode(map[string]string{"Error": s})
}
func dbfail(w http.ResponseWriter, e error) {
	log.Printf("storage: %T", e)
	fail(w, 503, "服务暂时繁忙，请重新同步")
}
func (a *App) cookie(w http.ResponseWriter, q *http.Request, issue bool) string {
	c, e := q.Cookie(a.cookieName())
	var raw string
	if e == nil {
		v, s, _ := strings.Cut(c.Value, ".")
		if len(v) == 43 && hmac.Equal([]byte(sign(a.pepper, "cookie"+v)), []byte(s)) {
			raw = v
		}
	}
	if raw == "" {
		if !issue {
			return ""
		}
		raw = token(32)
		a.setBrowser(w, raw)
	}
	return sign(a.pepper, "sid"+raw)
}

// The signed browser identifier is not the login lifetime. PostgreSQL
// checks the rolling deadline and active seat on every protected request.
func (a *App) refreshBrowser(w http.ResponseWriter, q *http.Request, sid string) {
	c, e := q.Cookie(a.cookieName())
	if e != nil {
		return
	}
	raw, _, ok := strings.Cut(c.Value, ".")
	if ok && sign(a.pepper, "sid"+raw) == sid {
		a.setBrowser(w, raw)
	}
}
func (a *App) cookieName() string {
	if strings.HasPrefix(a.origin, "https://") {
		return "__Host-avalon"
	}
	return "avalon"
}
func (a *App) setBrowser(w http.ResponseWriter, raw string) {
	secure := strings.HasPrefix(a.origin, "https://")
	http.SetCookie(w, &http.Cookie{Name: a.cookieName(), Value: raw + "." + sign(a.pepper, "cookie"+raw), HttpOnly: true, Secure: secure, SameSite: http.SameSiteLaxMode, Path: "/", MaxAge: 86400 * 90})
}
func (a *App) api(w http.ResponseWriter, q *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	ctx, cancel := context.WithTimeout(q.Context(), 10*time.Second)
	defer cancel()
	path := strings.TrimPrefix(q.URL.Path, "/api/v1/")
	if path == "view" && q.Method == "GET" {
		sid := a.cookie(w, q, true)
		tab := q.Header.Get("X-Tab")
		response := map[string]any{"CSRF": sign(a.pepper, "csrf"+sid), "View": nil, "Account": nil}
		cfg := a.policy()
		response["Limits"] = object{"Hours": cfg.Hours, "Watchers": cfg.Watchers, "Inherit": cfg.Inherit, "Recycle": cfg.Recycle}
		u, err := a.account(ctx, sid, true, q.Header.Get("X-Resume") == "1" && len(tab) >= 12)
		if errors.Is(err, pgx.ErrNoRows) {
			reply(w, response)
			return
		}
		if err != nil {
			dbfail(w, err)
			return
		}
		if q.Header.Get("X-Resume") == "1" {
			// Only refresh the already validated browser token on a foreground renewal.
			a.refreshBrowser(w, q, sid)
		}
		response["Account"] = u
		var room Room
		e := a.db.QueryRow(ctx, "SELECT doc FROM rooms r JOIN members m ON m.room=r.id WHERE m.sid=$1", sid).Scan(&room)
		var v *View
		if e == nil && room.seat(sid) > 0 {
			seat := room.seat(sid)
			if room.Members[seat-1].Tab == tab {
				a.touch(sid)
			}
			view := a.project(&room, seat, tab)
			if view.Control && !view.Parked && !view.Paused && len(a.tracks) > 0 {
				view.Recording = recordingProtocol
			}
			v = &view
		} else if i := room.spectator(sid); e == nil && i >= 0 {
			control := room.Spectators[i].Tab == tab
			if control {
				a.touch(sid)
			}
			view := a.view(&room, 0, control)
			v = &view
		} else if e != nil && !errors.Is(e, pgx.ErrNoRows) {
			dbfail(w, e)
			return
		}
		response["View"] = v
		if err := a.playerMessages(ctx, sid, v, response); err != nil {
			dbfail(w, err)
			return
		}
		if v == nil || v.Parked {
			h, err := a.hallFor(ctx, u, q.Header.Get("X-Invite"))
			if err != nil {
				dbfail(w, err)
				return
			}
			response["Hall"] = h
		}
		reply(w, response)
		return
	}
	sid := a.cookie(w, q, false)
	if q.Header.Get("Origin") != a.origin || sid == "" {
		fail(w, 403, "请从本站重新进入")
		return
	}
	u, err := a.account(ctx, sid, false, false)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		dbfail(w, err)
		return
	}
	if path == "events" && q.Method == "GET" {
		var active bool
		if u.ID == "" || a.db.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM members WHERE sid=$1)", sid).Scan(&active) != nil || !active {
			fail(w, 403, "会话已过期")
			return
		}
		a.stream(w, q, sid)
		return
	}
	tab := q.Header.Get("X-Tab")
	if q.Method != "POST" || len(tab) < 12 || len(tab) > 80 || q.Header.Get("X-CSRF") != sign(a.pepper, "csrf"+sid) {
		fail(w, 403, "会话已变化，请刷新")
		return
	}
	var c Command
	decoder := json.NewDecoder(http.MaxBytesReader(w, q.Body, 4096))
	decoder.DisallowUnknownFields()
	if decoder.Decode(&c) != nil || decoder.Decode(&struct{}{}) != io.EOF {
		fail(w, 400, "请求格式有误")
		return
	}
	if path == "action" && (c.Kind == "login" || c.Kind == "register" || c.Kind == "logout") {
		a.authenticate(ctx, w, q, c, sid, u)
		return
	}
	if u.ID == "" {
		fail(w, 401, "请重新登录")
		return
	}
	// Exact lookup uses the same authenticated projection as the hall.
	if path == "action" && c.Kind == "lookup" {
		code := strings.ToUpper(strings.TrimSpace(c.Code))
		if len(code) != 8 || strings.Trim(code, "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ") != "" {
			fail(w, 400, "请填写完整房号")
			return
		}
		if !a.permit("lookup:"+sid, 30) {
			fail(w, 429, "查询过快，请稍后再试")
			return
		}
		h, err := a.hallQuery(ctx, u, "", code)
		if err != nil {
			dbfail(w, err)
			return
		}
		reply(w, h.Rooms)
		return
	}
	if path == "peek" {
		var room Room
		e := a.db.QueryRow(ctx, "SELECT doc FROM rooms r JOIN members m ON m.room=r.id WHERE m.sid=$1 AND r.id=$2 AND EXISTS(SELECT FROM sessions WHERE sid=$1 AND revoked_at IS NULL)", sid, c.Room).Scan(&room)
		i := room.seat(sid)
		if e != nil || i == 0 || room.Members[i-1].Tab != tab || room.Paused || (room.HostAway && i == room.Host) {
			fail(w, 403, "请重新核对当前席位")
			return
		}
		if c.Kind == "lastCheck" {
			check := room.Members[i-1].LastCheck
			if room.Phase != "lobby" || room.Stage != c.Stage || c.Game == nil || *c.Game != room.Game || check == nil {
				fail(w, 403, "本局没有可回看的记录")
				return
			}
			reply(w, Secret{LastCheck: check})
			return
		}
		if c.Kind != "" {
			a.audio(w, c, sid)
			return
		}
		if room.Stage != c.Stage || len(room.Roles) == 0 {
			fail(w, 403, "请重新核对当前席位")
			return
		}
		reply(w, room.private(i))
		return
	}
	if path != "action" || len(c.Op) < 12 || len(c.Op) > 64 {
		fail(w, 400, "操作已失效")
		return
	}
	ip := source(q)
	if !a.permit("ops"+sid, 120) {
		fail(w, 429, "请稍后重试")
		return
	}
	cfg := a.policy()
	var newHash, roomID, prior string
	if c.Kind == "rename" {
		fail(w, 409, "房内不能改名，请离开房间后在大厅「我的账号」修改")
		return
	}
	if c.Kind == "recover" || c.Kind == "approve" {
		fail(w, 409, "换机方式已更新，请刷新页面后在新设备确认换机")
		return
	}
	switching := c.Kind == "switchDevice"
	entry := c.Kind == "create" || c.Kind == "join" || c.Kind == "watch"
	if switching && !a.permit("switch:"+u.ID, 8) {
		fail(w, 429, "换机过于频繁，请稍后再试")
		return
	}
	if entry || c.Kind == "pass" {
		if c.DefaultPassword {
			c.Pass = "123456"
		}
		if !a.permit("ip"+ip, 70) || !a.permit("login"+sid, 12) || !a.permit("total", 240) {
			fail(w, 429, "尝试过多，一分钟后再试")
			return
		}
		if c.Kind == "create" && strings.TrimSpace(c.Key) == "" {
			fail(w, 400, "请填写建房口令")
			return
		}
		if len(c.Pass) > 128 || strings.TrimSpace(c.Pass) == "" || len(c.Key) > 128 {
			fail(w, 400, "密码不能为空或过长")
			return
		}
		queued := time.Now()
		select {
		case a.slots <- struct{}{}:
			recordQueue(ctx, queued)
		case <-time.After(3 * time.Second):
			recordQueue(ctx, queued)
			fail(w, 429, "验证排队中，请稍后重试")
			return
		}
		verifyAt := time.Now()
		switch c.Kind {
		case "create", "pass":
			ok := c.Kind != "create" || validHash(c.Key, cfg.create)
			if ok && !validHash(c.Pass, cfg.create) {
				newHash = hash(c.Pass, token(16))
			}
			<-a.slots
			if newHash == "" {
				fail(w, 403, "请检查建房口令，并为本房设置不同的密码")
				return
			}
		default:
			c.Code = strings.TrimSpace(c.Code)
			e := a.db.QueryRow(ctx, "SELECT id,doc->>'Hash' FROM rooms WHERE code=$1 OR invite=$2", strings.ToUpper(c.Code), c.Code).Scan(&roomID, &prior)
			if e != nil {
				prior = a.key
			}
			ok := validHash(c.Pass, prior)
			<-a.slots
			if !ok || e != nil || !a.permit("join"+roomID, 60) {
				fail(w, 403, "房间入口或密码无效，请联系房主")
				return
			}
		}
		recordDuration(ctx, "verify", verifyAt)
	}
	tx, e := a.db.Begin(ctx)
	if e != nil {
		dbfail(w, e)
		return
	}
	defer tx.Rollback(context.Background())
	op := sign(sid, c.Op)
	var r Room
	var boundSID, boundRoom string
	// Serialize the credential check with revocation before taking a room lock.
	if _, e = tx.Exec(ctx, "SELECT pg_advisory_xact_lock(hashtext($1))", u.ID); e != nil {
		dbfail(w, e)
		return
	}
	var restriction string
	e = tx.QueryRow(ctx, `SELECT CASE WHEN a.ban_until<=now() THEN 'normal' ELSE a.status END,a.name FROM sessions s JOIN accounts a ON s.account=a.id WHERE `+currentSession+` AND a.id=$2 FOR UPDATE OF s`, sid, u.ID).Scan(&restriction, &u.Name)
	if e != nil {
		if errors.Is(e, pgx.ErrNoRows) {
			fail(w, 401, "请重新登录")
		} else {
			dbfail(w, e)
		}
		return
	}
	if c.Kind == "profile" {
		if !a.permit("profile:"+u.ID, 10) {
			fail(w, 429, "昵称修改过于频繁，请稍后再试")
			return
		}
		updateProfile(ctx, tx, w, u, c)
		return
	}
	if entry && (restriction == c.Kind || restriction == "join" && c.Kind == "watch") {
		fail(w, 403, "账号已被限制此操作")
		return
	}
	if c.Kind == "create" {
		if _, e = tx.Exec(ctx, "SELECT pg_advisory_xact_lock(5173341221)"); e != nil {
			dbfail(w, e)
			return
		}
	}
	if c.Kind == "create" || c.Kind == "pass" {
		if e = cfg.lockVersion(ctx, tx); errors.Is(e, stale) {
			fail(w, 409, "建房设置已更改，请重试")
			return
		} else if e != nil {
			dbfail(w, e)
			return
		}
	}
	if entry || switching {
		e = tx.QueryRow(ctx, "SELECT sid,room FROM members WHERE account=$1", u.ID).Scan(&boundSID, &boundRoom)
		if e != nil && !errors.Is(e, pgx.ErrNoRows) {
			dbfail(w, e)
			return
		}
		if boundSID == sid {
			reply(w, true)
			return
		}
		if switching {
			if boundSID == "" || boundRoom == "" {
				fail(w, 409, "原席位已失效，请刷新大厅")
				return
			}
			roomID = boundRoom
		} else if boundSID != "" {
			fail(w, 409, "该账号已有席位，请在大厅选择换机")
			return
		}
	}
	name := u.Name
	if (c.Kind == "join" || c.Kind == "watch") && c.Name != "" && cleanName(c.Name) != name {
		fail(w, 409, "房间统一使用账号昵称，请在大厅「我的账号」修改")
		return
	}
	old := map[string]bool{}
	oldCode := ""
	if c.Kind == "create" {
		// Existing rooms without Hunt keep their original single-strike rule.
		if c.Config.Hunt == "" {
			c.Config.Hunt = "continuous"
		}
		if _, e = c.Config.deck(); e != nil {
			fail(w, 400, e.Error())
			return
		}
		var paused bool
		if e = tx.QueryRow(ctx, "SELECT value OR (SELECT count(*) FROM rooms)>=COALESCE((SELECT (options->>'Limit')::int FROM system_config),20) FROM settings WHERE name='pause'").Scan(&paused); e != nil {
			dbfail(w, e)
			return
		}
		if paused {
			fail(w, 409, "暂时无法新建房间，请稍后再试")
			return
		}
		title := cleanLabel(c.Title, 12)
		if title == "" && c.Title != "" {
			fail(w, 400, "房间名限 1–12 个可见字符")
			return
		}
		if title == "" {
			title = name + "的圆桌"
		}
		r = Room{DefaultPassword: c.DefaultPassword, CreatedAt: time.Now().Unix(), Title: title, ID: token(18), Host: 1, Config: c.Config, Phase: "lobby", Hash: newHash}
		r.rotate()
		e = r.join(name, sid, tab)
	} else {
		if !entry && !switching {
			roomID = c.Room
		}
		lockAt := time.Now()
		if entry || switching {
			e = tx.QueryRow(ctx, "SELECT doc FROM rooms WHERE id=$1 FOR UPDATE", roomID).Scan(&r)
		} else {
			e = tx.QueryRow(ctx, "SELECT doc FROM rooms WHERE id=$1 AND EXISTS(SELECT 1 FROM members WHERE room=$1 AND sid=$2) FOR UPDATE", roomID, sid).Scan(&r)
		}
		recordDuration(ctx, "room", lockAt)
		if e != nil {
			if errors.Is(e, pgx.ErrNoRows) {
				fail(w, 403, "房间或席位已失效")
				return
			}
			dbfail(w, e)
			return
		}
		old = ids(&r)
		oldCode = r.Code
		if switching {
			// The account lock and room lock cover the old session, seat and saved binding.
			if err := a.switchDevice(&r, u, boundSID, tab, c); err != nil {
				fail(w, 409, err.Error())
				return
			}
			if _, e = tx.Exec(ctx, "UPDATE sessions SET revoked_at=now() WHERE sid=$1 AND account=$2 AND revoked_at IS NULL", boundSID, u.ID); e != nil {
				dbfail(w, e)
				return
			}
		} else if entry {
			if r.Hash != prior || (strings.ToUpper(c.Code) != r.Code && c.Code != r.Invite) {
				fail(w, 409, "入口已更换，请向房主索取新邀请")
				return
			}
			if c.Kind == "watch" {
				if len(r.Spectators) >= a.policy().Watchers {
					fail(w, 409, "观战人数已达上限")
					return
				}
				e = r.watch(name, sid, tab, u.ID)
			} else if r.observed(sid, u.ID) {
				e = errors.New("本局已查看全桌身份，只能以观战身份重入")
			} else {
				e = r.join(name, sid, tab)
			}
		} else {
			me := r.seat(sid)
			if me == 0 && r.spectator(sid) < 0 {
				fail(w, 403, "席位已转移")
				return
			}
			for _, s := range r.Ops {
				if s == op {
					reply(w, true)
					return
				}
			}
			if c.Game != nil && *c.Game != r.Game {
				fail(w, 409, "对局已更新，请重新操作")
				return
			}
			if me == 0 {
				e = r.spectatorAction(sid, tab, c)
			} else {
				previous := r.Phase
				if c.Kind == "close" {
					if err := logClose(ctx, tx, &r, "host"); err != nil {
						dbfail(w, err)
						return
					}
				}
				if me == r.Host && r.Config.RoleVariety &&
					(c.Kind == "start" && r.Phase == "lobby" || c.Kind == "rematch" && r.Phase == "result") {
					c.runs, e = loadRoleRuns(ctx, tx, &r)
					if e != nil {
						dbfail(w, e)
						return
					}
				}
				e = a.manage(&r, me, c, tab, newHash)
				if e == nil && previous != "result" && r.Phase == "result" {
					if err := recordCompletion(ctx, tx, &r); err != nil {
						dbfail(w, err)
						return
					}
				}
			}
		}
	}
	if e != nil {
		fail(w, 409, e.Error())
		return
	}
	r.Ops = append(r.Ops, op)
	if len(r.Ops) > 64 {
		r.Ops = r.Ops[1:]
	}
	if e = save(ctx, tx, &r, old, oldCode); e != nil {
		dbfail(w, e)
		return
	}
	commitAt := time.Now()
	if e = tx.Commit(ctx); e != nil {
		dbfail(w, e)
		return
	}
	recordDuration(ctx, "commit", commitAt)
	a.touch(sid)
	a.publish(old, &r)
	if q.Header.Get("X-Avalon-Snapshot") == "1" && snapshotAction(c.Kind) {
		if v := a.playerFrame(&r, sid, tab); v != nil {
			reply(w, v)
			return
		}
	}
	reply(w, true)
}
func save(ctx context.Context, tx pgx.Tx, r *Room, old map[string]bool, code string) error {
	if r.Phase == "closed" {
		_, e := tx.Exec(ctx, "DELETE FROM rooms WHERE id=$1", r.ID)
		return e
	}
	if code != r.Code {
		if _, e := tx.Exec(ctx, "INSERT INTO issued VALUES ($1)", r.Code); e != nil {
			return e
		}
	}
	r.Rev++
	_, e := tx.Exec(ctx, "INSERT INTO rooms (id,code,invite,doc) VALUES ($1,$2,$3,$4) ON CONFLICT(id) DO UPDATE SET code=excluded.code,invite=excluded.invite,doc=excluded.doc,changed=now()", r.ID, r.Code, r.Invite, r)
	if e != nil {
		return e
	}
	now := ids(r)
	for sid := range old {
		if !now[sid] {
			if _, e = tx.Exec(ctx, "DELETE FROM members WHERE sid=$1 AND room=$2", sid, r.ID); e != nil {
				return e
			}
		}
	}
	for sid := range now {
		if !old[sid] {
			if _, e = tx.Exec(ctx, "INSERT INTO members(sid,room,account) VALUES ($1,$2,(SELECT account FROM sessions WHERE sid=$1))", sid, r.ID); e != nil {
				return e
			}
			old[sid] = true
		}
	}
	return nil
}
