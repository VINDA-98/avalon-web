package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestAdminPauseAndAccess(t *testing.T) {
	a := newApp(nil, "", "", "")
	r := sample()
	r.Host, r.Code = 1, "ABCDEFGH"
	r.Members[0].Tab = "owner"
	r.setPause(true, true)
	for _, kind := range []string{"pause", "abort", "vote", "close"} {
		if a.manage(&r, 1, Command{Kind: kind, Stage: r.Stage, Rev: r.Rev, Code: "GH"}, "owner", "") == nil {
			t.Fatal(kind)
		}
	}
	if allowed("viewer", "rooms/x/close") || allowed("operator", "users/x/logout") || !allowed("operator", "rooms/x/close") {
		t.Fatal("role boundaries")
	}
	if !defaults().valid() {
		t.Fatal("bad default configuration")
	}
}

type consoleFixture struct {
	*App
	ctx   context.Context
	t     *testing.T
	actor administrator
	pass  string
}

func newConsoleTest(t *testing.T) *consoleFixture {
	t.Helper()
	socket := os.Getenv("AVALON_TEST_SOCKET")
	if socket == "" {
		t.Skip("requires isolated local test DB socket")
	}
	if !filepath.IsAbs(socket) {
		t.Fatal("test DB must be a local socket")
	}
	ctx := context.Background()
	config, err := pgxpool.ParseConfig("user=postgres dbname=postgres port=55439 sslmode=disable")
	if err != nil {
		t.Fatal(err)
	}
	config.ConnConfig.Host = socket
	ns := pgx.Identifier{"qa_" + token(12)}.Sanitize()
	config.ConnConfig.RuntimeParams["search_path"] = ns
	db, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(db.Close)
	if _, err = db.Exec(ctx, "CREATE SCHEMA "+ns); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if _, err := db.Exec(ctx, "DROP SCHEMA "+ns+" CASCADE"); err != nil {
			t.Error(err)
		}
	})
	f := &consoleFixture{App: newApp(db, "http://127.0.0.1:5197", hash(token(16), token(16)), token(32)), ctx: ctx, t: t, pass: token(24), actor: administrator{Login: "admin", Role: "root", sid: token(32)}}
	f.exec(schema)
	f.exec("INSERT INTO accounts(id,handle,name,verifier) VALUES('older','older','旧名','unused')")
	f.exec(schema)
	t.Setenv("ADMIN_ORIGIN", "http://127.0.0.1:18182")
	if err = f.initConsole(ctx, hash(f.pass, token(16))); err != nil {
		t.Fatal(err)
	}
	f.exec("INSERT INTO admin_sessions VALUES($1,'admin',now()+interval '10 minutes')", f.actor.sid)
	return f
}

func (f *consoleFixture) exec(sql string, args ...any) {
	f.t.Helper()
	if _, e := f.db.Exec(f.ctx, sql, args...); e != nil {
		f.t.Fatal(e)
	}
}

func (f *consoleFixture) write(path string, c mutation) object {
	f.t.Helper()
	c.Op = token(16)
	c.Reason = "测试操作"
	o, e := f.consoleWrite(f.ctx, f.actor, path, c)
	if e != nil {
		f.t.Fatal(path, e)
	}
	return o
}

func (f *consoleFixture) read(path string) any {
	f.t.Helper()
	v, e := f.consoleRead(f.ctx, f.actor, path, url.Values{})
	if e != nil {
		f.t.Fatal(path, e)
	}
	return v
}

func (f *consoleFixture) room(phase string) Room {
	f.t.Helper()
	r := sample()
	r.rotate()
	r.ID = token(18)
	r.Host = 1
	r.Phase = phase
	r.Title = "测试"
	r.Game = 1
	for i := range r.Members {
		r.Members[i] = Member{Name: fmt.Sprint(i + 1), Session: token(16), Tab: token(16)}
		f.touch(r.Members[i].Session)
	}
	r.Spectators = []Spectator{{Name: "观众", Session: token(16), Tab: token(16)}}
	tx, e := f.db.Begin(f.ctx)
	if e != nil {
		f.t.Fatal(e)
	}
	defer tx.Rollback(f.ctx)
	if e = save(f.ctx, tx, &r, map[string]bool{}, ""); e != nil {
		f.t.Fatal(e)
	}
	if e = tx.Commit(f.ctx); e != nil {
		f.t.Fatal(e)
	}
	return r
}

func (f *consoleFixture) load(id string) Room {
	f.t.Helper()
	var r Room
	if e := f.db.QueryRow(f.ctx, "SELECT doc FROM rooms WHERE id=$1", id).Scan(&r); e != nil {
		f.t.Fatal(e)
	}
	return r
}

func (f *consoleFixture) apiCall(path string, c mutation, cookie *http.Cookie, origin string) *httptest.ResponseRecorder {
	b, _ := json.Marshal(c)
	q := httptest.NewRequest("POST", f.admin.origin+"/admin/api/v2/"+path, bytes.NewReader(b))
	q.Header.Set("Origin", origin)
	q.Header.Set("X-Console", "2")
	if cookie != nil {
		q.AddCookie(cookie)
	}
	w := httptest.NewRecorder()
	f.management(w, q)
	return w
}

func TestConsoleSessionAndReceipt(t *testing.T) {
	f := newConsoleTest(t)
	origin := f.admin.origin
	login := mutation{Login: "admin", Pass: f.pass}
	for _, pass := range []string{"", token(12)} {
		if f.apiCall("auth/login", mutation{Login: "admin", Pass: pass}, nil, origin).Code != 403 {
			t.Fatal("incorrect credentials accepted")
		}
	}
	if f.apiCall("auth/login", login, nil, "https://wrong.invalid").Code != 404 {
		t.Fatal("origin")
	}
	w := f.apiCall("auth/login", login, nil, origin)
	if w.Code != 200 {
		t.Fatal("admin login", w.Code)
	}
	cookie := w.Result().Cookies()[0]
	if !cookie.HttpOnly || cookie.SameSite != http.SameSiteStrictMode || cookie.Path != "/admin/" {
		t.Fatal("cookie scope")
	}
	w = f.apiCall("auth/login", login, nil, origin)
	if w.Code != 200 || f.apiCall("auth/logout", mutation{}, cookie, origin).Code != 401 {
		t.Fatal("repeat login must replace the old session")
	}
	cookie = w.Result().Cookies()[0]
	r := f.room("mission")
	path := "rooms/" + r.ID + "/close"
	c := mutation{Op: token(18), Value: true, Rev: int64(r.Rev), Code: r.Code}
	for _, confirm := range []string{"", "rooms/" + r.ID + "/pause"} {
		c.Confirm = confirm
		if f.apiCall(path, c, cookie, origin).Code != 400 || f.load(r.ID).Rev != r.Rev {
			t.Fatal("missing or mismatched confirmation changed the room")
		}
	}
	c.Confirm = path
	if f.apiCall(path, c, cookie, "https://wrong.invalid").Code != 404 {
		t.Fatal("cross-origin write")
	}
	if f.apiCall(path, c, nil, origin).Code != 401 {
		t.Fatal("unauthorized")
	}
	for range 2 {
		w = f.apiCall(path, c, cookie, origin)
		if w.Code != 200 {
			t.Fatal("close", w.Code, w.Body.String())
		}
	}
	f.read("operations/" + c.Op)
	if f.apiCall("auth/logout", mutation{}, cookie, origin).Code != 200 || f.apiCall(path, c, cookie, origin).Code != 401 {
		t.Fatal("logout")
	}
}

func TestConsoleCloseAllStages(t *testing.T) {
	f := newConsoleTest(t)
	for _, phase := range []string{"lobby", "deal", "propose", "vote", "mission", "lady", "read", "early", "kill", "result"} {
		r := f.room(phase)
		b, _ := json.Marshal(f.read("rooms/" + r.ID))
		for _, secret := range []string{r.Invite, r.Members[0].Session, r.Spectators[0].Tab, "Votes", "Roles", "Assailant", "Checks", "History", "WatchCode"} {
			if bytes.Contains(b, []byte(secret)) {
				t.Fatal("projection exposed private data")
			}
		}
		path := "rooms/" + r.ID + "/close"
		c := mutation{Code: r.Code, Rev: int64(r.Rev) - 1, Value: true, Op: token(16)}
		if _, e := f.consoleWrite(f.ctx, f.actor, path, c); !errors.Is(e, stale) {
			t.Fatal("stale close", e)
		}
		c.Rev++
		f.write(path, c)
		var ok bool
		e := f.db.QueryRow(f.ctx, `SELECT NOT EXISTS(SELECT FROM rooms WHERE id=$1) AND NOT EXISTS(SELECT FROM members WHERE room=$1) AND EXISTS(SELECT FROM issued WHERE code=$2) AND EXISTS(SELECT FROM room_close_logs WHERE room=$1) AND EXISTS(SELECT FROM close_notices WHERE sid=$3)`, r.ID, r.Code, r.Spectators[0].Session).Scan(&ok)
		if e != nil || !ok {
			t.Fatal(phase, e)
		}
	}
}

func TestConsoleInterventions(t *testing.T) {
	f := newConsoleTest(t)
	r := f.room("vote")
	change := func(action string, c mutation) {
		t.Helper()
		c.Rev = int64(r.Rev)
		c.Code = r.Code
		f.write("rooms/"+r.ID+"/"+action, c)
		r = f.load(r.ID)
	}
	old := r.Code
	change("rotate", mutation{})
	if old == r.Code || r.Phase != "vote" {
		t.Fatal("rotate")
	}
	change("transfer", mutation{Seat: 2})
	change("pause", mutation{})
	if r.Host != 2 || !r.AdminPaused {
		t.Fatal("pause/transfer")
	}
	change("resume", mutation{})
	change("pause", mutation{})
	change("abort", mutation{})
	if r.Phase != "lobby" || !r.Locked || len(r.Roles) > 0 || r.Paused {
		t.Fatal("abort")
	}
	change("remove-spectator", mutation{Seat: 1})
	change("kick", mutation{Seat: 1})
	change("reset-password", mutation{Secret: f.pass, Value: true})
	if r.seated() != 7 || r.has(1) || r.Host != 2 || len(r.Spectators) != 0 || !validHash(f.pass, r.Hash) {
		t.Fatal("room state")
	}
	other := f.room("deal")
	results := f.write("rooms/batch-close", mutation{Text: "2", Value: true, Rooms: []targetRoom{{r.ID, r.Code, int64(r.Rev)}, {other.ID, other.Code, 0}}})["Results"].([]object)
	if results[0]["OK"] != true || results[1]["OK"] != false || f.load(other.ID).Phase != "deal" {
		t.Fatal(results)
	}
}

func TestConsoleUsersAndOriginalSeat(t *testing.T) {
	f := newConsoleTest(t)
	ctx := f.ctx
	f.write("users/older/nickname", mutation{Text: "新昵称", Rev: 1})
	user := f.read("users/older").(object)
	if user["login"] != "旧名" || user["name"] != "新昵称" {
		t.Fatal("rename")
	}
	f.write("users/older/logout", mutation{Rev: 2})
	f.write("users/older/deactivate", mutation{Rev: 3})
	f.write("users/older/restore", mutation{Rev: 4})
	r := f.room("vote")
	raw := token(32)
	old := sign(f.pepper, "sid"+raw)
	before := r.Members[0].Session
	r.Members[0].Session = old
	r.Votes[1] = true
	f.exec("UPDATE rooms SET doc=$1 WHERE id=$2", r, r.ID)
	f.exec("UPDATE members SET sid=$1,account='older' WHERE sid=$2", old, before)
	f.exec("INSERT INTO sessions(sid,account) SELECT $1,id FROM accounts WHERE id='older'", old)
	temp := token(24)
	f.write("users/older/reset-password", mutation{Rev: 5, Secret: temp, Value: true, RoomRev: int64(r.Rev), Room: r.ID})
	if _, e := f.account(ctx, old, true, true); !errors.Is(e, pgx.ErrNoRows) {
		t.Fatal("revoked session renewed")
	}
	// Existing player login flow; old name stays the login identifier.
	f.exec("UPDATE accounts SET handle='旧名' WHERE id='older'")
	auth := func(pass, newPass string) *httptest.ResponseRecorder {
		q := httptest.NewRequest("POST", "/api/v1/action", nil)
		q.Header.Set("X-Tab", token(16))
		w := httptest.NewRecorder()
		f.authenticate(ctx, w, q, Command{Kind: "login", Name: "旧名", Pass: pass, NewPass: newPass}, old, account{})
		return w
	}
	if auth(temp, "").Code != 428 {
		t.Fatal("mandatory change")
	}
	w := auth(temp, token(24))
	if w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	q := httptest.NewRequest("GET", "/api/v1/view", nil)
	q.AddCookie(w.Result().Cookies()[0])
	next := f.cookie(w, q, false)
	r = f.load(r.ID)
	if next == old || r.seat(next) != 1 || !r.Votes[1] || r.Roles[0] != merlin {
		t.Fatal("lost seat or vote")
	}
	if _, e := f.account(ctx, next, true, true); e != nil {
		t.Fatal(e)
	}
	f.write("users/older/ban", mutation{Rev: 6, Scope: "banned", RoomRev: int64(r.Rev), Room: r.ID, End: time.Now().Add(time.Hour).Unix()})
	if !f.load(r.ID).AdminPaused {
		t.Fatal("ban must pause")
	}
	f.write("users/older/unban", mutation{Rev: 7, Room: r.ID})
	if _, e := f.account(ctx, next, true, true); !errors.Is(e, pgx.ErrNoRows) {
		t.Fatal("unban restored revoked authorization")
	}
	b, _ := json.Marshal(f.read("audit-logs"))
	if strings.Contains(string(b), temp) {
		t.Fatal("logged credentials")
	}
}

func TestConsoleSettingsAndAnnouncements(t *testing.T) {
	f := newConsoleTest(t)
	s := defaults()
	s.Limit = 7
	s.Creation = false
	s.Registration = false
	f.write("system/config", mutation{Options: s, Rev: 1})
	if f.policy().settings != s {
		t.Fatal("config")
	}
	f.write("system/invite", mutation{Secret: f.pass, Rev: 2})
	if !validHash(f.pass, f.policy().invite) {
		t.Fatal("rotation")
	}
	current := f.policy()
	if e := f.loadPolicy(f.ctx); e != nil || f.policy() != current {
		t.Fatal("restart changed policy", e)
	}
	tx, e := f.db.Begin(f.ctx)
	if e != nil {
		t.Fatal(e)
	}
	defer tx.Rollback(f.ctx)
	previous := current
	previous.Version--
	if !errors.Is(previous.lockVersion(f.ctx, tx), stale) || current.lockVersion(f.ctx, tx) != nil {
		t.Fatal("outdated policy accepted")
	}
	if e = tx.Rollback(f.ctx); e != nil {
		t.Fatal(e)
	}

	f.write("announcements/save", mutation{Text: "仅在大厅", Scope: "hall", Start: time.Now().Unix() - 1, End: time.Now().Unix() + 600})
	h := object{}
	if e := f.playerMessages(f.ctx, "none", nil, h); e != nil || h["Announcements"] == nil {
		t.Fatal("missing announcement", e)
	}
	v := object{}
	if e := f.playerMessages(f.ctx, "none", &View{ID: "r"}, v); e != nil || v["Announcements"] != nil {
		t.Fatal("wrong audience", e)
	}
	f.maintenance(f.ctx)
	for _, path := range []string{"dashboard", "statistics", "system/config", "announcements", "admins", "users", "audit-logs", "rooms/closed"} {
		f.read(path)
	}
}

func TestConsolePermissionsAndRollback(t *testing.T) {
	f := newConsoleTest(t)
	pass := token(16)
	f.write("admins/add", mutation{Login: "reviewer", Scope: "viewer", Secret: pass})
	login := mutation{Login: "reviewer", Pass: pass}
	w := f.apiCall("auth/login", login, nil, f.admin.origin)
	if w.Code != 200 {
		t.Fatal(w.Code)
	}
	cookie := w.Result().Cookies()[0]
	c := mutation{Op: token(16), Confirm: "users/older/nickname", Reason: "测试操作", Rev: 1, Text: "误操作"}
	if f.apiCall("users/older/nickname", c, cookie, f.admin.origin).Code != 403 {
		t.Fatal("read-only role could mutate")
	}
	f.write("admins/toggle", mutation{Login: "reviewer", Rev: 1, Value: false})
	if f.apiCall("users/older/nickname", c, cookie, f.admin.origin).Code != 401 {
		t.Fatal("disabled session still active")
	}
	if f.apiCall("auth/login", login, nil, f.admin.origin).Code != 403 {
		t.Fatal("disabled account logged in")
	}
	r := f.room("mission")
	f.exec("ALTER TABLE admin_audit_logs ADD CONSTRAINT fail_write CHECK (action NOT LIKE 'rooms/%')")
	_, err := f.consoleWrite(f.ctx, f.actor, "rooms/"+r.ID+"/close", mutation{Value: true, Rev: int64(r.Rev), Code: r.Code, Reason: "模拟失败", Op: token(16)})
	if err == nil || f.load(r.ID).Rev != r.Rev || len(f.read("rooms/closed").([]object)) != 0 {
		t.Fatal("failed audit did not roll back close")
	}
}

func TestConsoleConcurrentFinalVoteAndClose(t *testing.T) {
	f := newConsoleTest(t)
	r := f.room("propose")
	do(t, &r, 1, Command{Kind: "propose", Team: []int{1, 2, 3}})
	for i := 1; i <= 7; i++ {
		do(t, &r, i, Command{Kind: "vote", Value: true})
	}
	raw := token(32)
	sid := sign(f.pepper, "sid"+raw)
	f.exec("INSERT INTO sessions(sid,account) VALUES($1,'older')", sid)
	f.exec("UPDATE members SET sid=$1,account='older' WHERE sid=$2", sid, r.Members[7].Session)
	r.Members[7].Session = sid
	f.exec("UPDATE rooms SET doc=$1 WHERE id=$2", r, r.ID)
	body, _ := json.Marshal(Command{Kind: "vote", Value: true, Stage: r.Stage, Room: r.ID, Op: token(18)})
	q := httptest.NewRequest("POST", "/api/v1/action", bytes.NewReader(body))
	q.Header.Set("Cookie", "avalon="+raw+"."+sign(f.pepper, "cookie"+raw))
	q.Header.Set("X-Tab", r.Members[7].Tab)
	q.Header.Set("X-CSRF", sign(f.pepper, "csrf"+sid))
	q.Header.Set("Origin", f.origin)
	voted := make(chan int, 1)
	go func() { w := httptest.NewRecorder(); f.api(w, q); voted <- w.Code }()
	_, e := f.consoleWrite(f.ctx, f.actor, "rooms/"+r.ID+"/close", mutation{Value: true, Rev: int64(r.Rev), Code: r.Code, Reason: "并发测试", Op: token(16)})
	status := <-voted
	if e == nil {
		if status != 403 || len(f.read("rooms").([]object)) != 0 {
			t.Fatal("closed room revived", status)
		}
	} else if !errors.Is(e, stale) || status != 200 || f.load(r.ID).Phase != "mission" {
		t.Fatal("illegal race result", status, e)
	}
}

func TestConsoleNicknameAndSingleDeviceLogout(t *testing.T) {
	f := newConsoleTest(t)
	r := f.room("lobby")
	r.Members[1].Ready = true
	sid := r.Members[1].Session
	other := token(32)
	f.exec("UPDATE rooms SET doc=$1 WHERE id=$2", r, r.ID)
	f.exec("INSERT INTO sessions(sid,account,device_id) VALUES ($1,'older','seated'),($2,'older','other')", sid, other)
	f.exec("UPDATE members SET account='older' WHERE sid=$1", sid)
	action := func(kind string, c mutation) {
		t.Helper()
		c.Room = r.ID
		c.RoomRev = int64(r.Rev)
		f.write("users/older/"+kind, c)
		r = f.load(r.ID)
	}
	action("nickname", mutation{Text: "新玩家", Rev: 1, Value: true})
	if r.Members[1].Name != "新玩家" || r.Members[1].Ready || f.read("users/older").(object)["login"] != "旧名" {
		t.Fatal("nickname did not sync independently from login")
	}
	action("logout", mutation{Device: "other", Rev: 2})
	if _, e := f.account(f.ctx, other, true, true); !errors.Is(e, pgx.ErrNoRows) {
		t.Fatal("revoked device still authorized", e)
	}
	if _, e := f.account(f.ctx, sid, true, true); e != nil || r.Members[1].Tab == "" {
		t.Fatal("unaffected device lost control", e)
	}
	action("logout", mutation{Device: "seated", Rev: 3})
	if r.Members[1].Tab != "" || r.seat(sid) != 2 || f.online(sid, 45) {
		t.Fatal("logout should clear control but preserve seat")
	}
}

func TestConsoleWatchBanAndRoomBulletin(t *testing.T) {
	f := newConsoleTest(t)
	r := f.room("mission")
	sid := r.Spectators[0].Session
	r.Spectators[0].Account = "older"
	r.WatchEnabled = true
	r.WatchCode = "123456"
	f.exec("UPDATE rooms SET doc=$1 WHERE id=$2", r, r.ID)
	f.exec("INSERT INTO sessions(sid,account) VALUES ($1,'older')", sid)
	f.exec("UPDATE members SET account='older' WHERE sid=$1", sid)
	f.write("users/older/ban", mutation{Rev: 1, Scope: "watch", Room: r.ID, RoomRev: int64(r.Rev)})
	r = f.load(r.ID)
	if len(r.Spectators) != 0 || !r.observed(sid, "older") || r.WatchCode != "" || r.Paused {
		t.Fatal("incorrect watch ban")
	}
	if _, e := f.account(f.ctx, sid, true, false); e != nil {
		t.Fatal("watch restriction affected ordinary login", e)
	}
	now := time.Now().Unix()
	f.write("announcements/save", mutation{Text: "本房通知", Scope: "room", Code: r.Code, Start: now - 1, End: now + 600})
	check := func(id string, visible bool) {
		t.Helper()
		m := object{}
		if e := f.playerMessages(f.ctx, sid, &View{ID: id}, m); e != nil || (m["Announcements"] != nil) != visible {
			t.Fatal("incorrect announcement scope", e)
		}
	}
	check("other", false)
	check(r.ID, true)
	f.write("rooms/"+r.ID+"/rotate", mutation{Code: r.Code, Rev: int64(r.Rev)})
	check(r.ID, true)
	notes := f.read("announcements").([]map[string]any)
	if notes[0]["code"] == r.Code {
		t.Fatal("announcement should follow the room after rotation")
	}
	f.write("announcements/remove", mutation{ID: notes[0]["id"].(string), Rev: 1})
	check(r.ID, false)
}

func TestConsoleAdminCredentialPersistence(t *testing.T) {
	f := newConsoleTest(t)
	next := token(24)
	w := f.apiCall("auth/login", mutation{Login: "admin", Pass: f.pass}, nil, f.admin.origin)
	cookie := w.Result().Cookies()[0]
	const path = "auth/password"
	c := mutation{Secret: next, Op: token(16), Confirm: path}
	if f.apiCall(path, c, cookie, f.admin.origin).Code != 403 {
		t.Fatal("changing own credentials requires the current password")
	}
	c.Pass = f.pass
	if f.apiCall(path, c, cookie, f.admin.origin).Code != 200 {
		t.Fatal("change credentials")
	}
	var count int
	if e := f.db.QueryRow(f.ctx, "SELECT count(*) FROM admin_sessions WHERE login='admin'").Scan(&count); e != nil || count != 0 {
		t.Fatal("old session persisted", e)
	}
	if e := f.initConsole(f.ctx, hash(f.pass, token(16))); e != nil {
		t.Fatal(e)
	}
	if !errors.Is(f.prove(f.ctx, "admin", f.pass), badProof) {
		t.Fatal("bootstrap overwrote new password")
	}
	if err := f.prove(f.ctx, "admin", next); err != nil {
		t.Fatal(err)
	}
}

func TestConsoleUpgradeAndRateLimit(t *testing.T) {
	f := newConsoleTest(t)
	// Recreate legacy constraints, then run the same upgrade twice.
	f.exec("ALTER TABLE admin_accounts ADD COLUMN otp bytea NOT NULL DEFAULT 'previous', ADD COLUMN last_step bigint NOT NULL DEFAULT 0")
	f.exec("ALTER TABLE admin_accounts ALTER COLUMN otp DROP DEFAULT")
	f.exec(schema)
	f.exec(schema)
	if err := f.initConsole(f.ctx, hash(token(12), token(16))); err != nil {
		t.Fatal(err)
	}
	f.write("admins/add", mutation{Login: "reviewer", Scope: "viewer", Secret: token(16)})
	if err := f.prove(f.ctx, "admin", f.pass); err != nil {
		t.Fatal("existing account failed after upgrade", err)
	}
	for i := 1; i < 12; i++ {
		if !errors.Is(f.prove(f.ctx, "admin", ""), badProof) {
			t.Fatal("missing credentials accepted")
		}
	}
	if f.apiCall("auth/login", mutation{Login: "admin", Pass: f.pass}, nil, f.admin.origin).Code != 429 {
		t.Fatal("login not rate limited")
	}
}
