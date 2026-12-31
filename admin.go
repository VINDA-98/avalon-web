package main

import (
	"context"
	"embed"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

//go:embed web/console
var consoleFiles embed.FS

type object = map[string]any
type mutation struct {
	Login, Pass, Op, Confirm, Reason, Code, Secret, Text, Scope, Room, Device, ID string
	RoomRev, Rev, Start, End                                                      int64
	Seat                                                                          int
	Value                                                                         bool
	Options                                                                       settings
	Rooms                                                                         []targetRoom
}
type targetRoom struct {
	ID, Code string
	Rev      int64
}
type administrator struct {
	Login, Role string
	Until       int64
	sid         string
}
type problem struct {
	status int
	msg    string
}

func (p problem) Error() string { return p.msg }

func invalid(s string) error { return problem{400, s} }

var stale = problem{409, "记录已更新，请刷新后重新确认"}
var denied = problem{403, "无此操作权限"}
var expired = problem{401, "登录已过期，请重新登录"}
var badProof = problem{403, "管理账号或密码错误"}
var identifier = regexp.MustCompile(`^[a-zA-Z0-9_-]{12,64}$`)
var loginName = regexp.MustCompile(`^[a-zA-Z][a-zA-Z0-9_-]{2,31}$`)

func adminFail(w http.ResponseWriter, e error) {
	var p problem
	var db *pgconn.PgError
	switch {
	case errors.As(e, &p):
		fail(w, p.status, p.msg)
	case errors.Is(e, pgx.ErrNoRows):
		fail(w, 404, "记录不存在或已被移除")
	case errors.As(e, &db) && db.Code == "23505":
		fail(w, 409, "名称或操作编号已使用")
	default:
		dbfail(w, e)
	}
}

func (a *App) management(w http.ResponseWriter, q *http.Request) {
	h := w.Header()
	h.Set("Cache-Control", "no-store")
	h.Set("X-Frame-Options", "DENY")
	h.Set("Referrer-Policy", "no-referrer")
	h.Set("Cross-Origin-Resource-Policy", "same-origin")
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
	u, _ := url.Parse(a.admin.origin)
	if u == nil || q.Host != u.Host {
		http.NotFound(w, q)
		return
	}
	const prefix = "/admin/api/v2/"
	if !strings.HasPrefix(q.URL.Path, prefix) {
		if (q.Method != "GET" && q.Method != "HEAD") || q.URL.Path != "/" && !strings.HasPrefix(q.URL.Path, "/assets/") {
			http.NotFound(w, q)
			return
		}
		sub, _ := fs.Sub(consoleFiles, "web/console/dist")
		if _, e := fs.Stat(sub, "index.html"); e != nil {
			fail(w, 503, "请先构建管理端")
			return
		}
		http.FileServer(http.FS(sub)).ServeHTTP(w, q)
		return
	}
	if q.Header.Get("X-Console") != "2" || q.Method != "GET" && q.Header.Get("Origin") != a.admin.origin || q.Header.Get("Origin") != "" && q.Header.Get("Origin") != a.admin.origin {
		http.NotFound(w, q)
		return
	}
	path := strings.TrimPrefix(q.URL.Path, prefix)
	ctx, cancel := context.WithTimeout(q.Context(), 12*time.Second)
	defer cancel()
	var c mutation
	if q.Method != "GET" {
		if q.Method != "POST" && q.Method != "PATCH" && q.Method != "PUT" {
			fail(w, 405, "方法不支持")
			return
		}
		dec := json.NewDecoder(http.MaxBytesReader(w, q.Body, 32768))
		dec.DisallowUnknownFields()
		if dec.Decode(&c) != nil || dec.Decode(&struct{}{}) != io.EOF {
			fail(w, 400, "请求格式错误")
			return
		}
		a.admin.write.Lock()
		defer a.admin.write.Unlock()
		if path == "auth/login" {
			if e := a.loginAdmin(ctx, w, c); e != nil {
				adminFail(w, e)
			}
			return
		}
	}
	cookie, e := q.Cookie("avalon_console")
	if e != nil {
		if path == "auth/me" && q.Method == "GET" {
			reply(w, nil)
			return
		}
		adminFail(w, expired)
		return
	}
	actor := administrator{sid: sign(a.pepper, "console:"+cookie.Value)}
	e = a.db.QueryRow(ctx, `SELECT a.login,a.role,extract(epoch from s.expires)::bigint FROM admin_accounts a JOIN admin_sessions s USING(login) WHERE s.sid=$1 AND s.expires>now() AND a.enabled`, actor.sid).Scan(&actor.Login, &actor.Role, &actor.Until)
	if errors.Is(e, pgx.ErrNoRows) {
		e = expired
	}
	if e != nil {
		adminFail(w, e)
		return
	}
	if q.Method == "GET" {
		out, e := a.consoleRead(ctx, actor, path, q.URL.Query())
		if e != nil {
			adminFail(w, e)
			return
		}
		reply(w, out)
		return
	}
	if path == "auth/logout" {
		if _, e = a.db.Exec(ctx, "DELETE FROM admin_sessions WHERE sid=$1", actor.sid); e != nil {
			adminFail(w, e)
			return
		}
		a.consoleCookie(w, "", -1)
		reply(w, true)
		return
	}
	for _, s := range []string{c.Pass, c.Secret} {
		if len(s) >= 6 && strings.Contains(c.Reason, s) {
			adminFail(w, invalid("原因中不能包含凭据"))
			return
		}
	}
	if !identifier.MatchString(c.Op) || c.Confirm != path || path == "" {
		adminFail(w, invalid("请重新确认本次操作"))
		return
	}
	if len(c.Reason) > 300 {
		adminFail(w, invalid("操作原因过长"))
		return
	}
	if out, e := receipt(ctx, a.db, actor.Login, c.Op); e == nil {
		if out["Action"] != path {
			adminFail(w, stale)
			return
		}
		reply(w, out)
		return
	} else if !errors.Is(e, pgx.ErrNoRows) {
		adminFail(w, e)
		return
	}
	if !allowed(actor.Role, path) {
		adminFail(w, denied)
		return
	}
	if path == "auth/password" {
		if e = a.prove(ctx, actor.Login, c.Pass); e != nil {
			a.rejected(ctx, actor.Login, path, "verification")
			adminFail(w, e)
			return
		}
	}
	out, e := a.consoleWrite(ctx, actor, path, c)
	if e != nil {
		a.rejected(ctx, actor.Login, path, "failed")
		adminFail(w, e)
		return
	}
	reply(w, out)
}

func allowed(role, path string) bool {
	if path == "auth/password" {
		return true
	}
	return role == "root" || role == "operator" && strings.HasPrefix(path, "rooms/")
}

func (a *App) rejected(ctx context.Context, actor, path, result string) {
	if len(path) > 120 {
		return
	}
	if !loginName.MatchString(actor) {
		actor = "unknown"
	}
	_, _ = a.db.Exec(ctx, `INSERT INTO admin_audit_logs(actor,action,target,reason,result) VALUES($1,$2,'','',$3)`, actor, path, result)
}

func (a *App) consoleCookie(w http.ResponseWriter, raw string, ttl int) {
	http.SetCookie(w, &http.Cookie{Name: "avalon_console", Value: raw, MaxAge: ttl, Path: "/admin/", HttpOnly: true, SameSite: http.SameSiteStrictMode, Secure: strings.HasPrefix(a.admin.origin, "https://")})
}

func (a *App) prove(ctx context.Context, name, pass string) error {
	if !a.permit("console", 12) {
		return problem{429, "尝试过多，请稍后再试"}
	}
	if !loginName.MatchString(name) || pass == "" || len(pass) > 256 {
		return badProof
	}
	var verifier string
	e := a.db.QueryRow(ctx, "SELECT verifier FROM admin_accounts WHERE login=$1 AND enabled", name).Scan(&verifier)
	if errors.Is(e, pgx.ErrNoRows) {
		// Keep the same password verification cost for unavailable accounts.
		verifier = "unavailable."
	} else if e != nil {
		return e
	}
	if !validHash(pass, verifier) {
		return badProof
	}
	return nil
}

func (a *App) loginAdmin(ctx context.Context, w http.ResponseWriter, c mutation) error {
	if e := a.prove(ctx, c.Login, c.Pass); e != nil {
		if errors.Is(e, badProof) {
			a.rejected(ctx, c.Login, "auth/login", "failed")
		}
		return e
	}
	raw := token(32)
	ttl := a.policy().Minutes * 60
	tx, e := a.db.Begin(ctx)
	if e != nil {
		return e
	}
	defer tx.Rollback(ctx)
	if _, e = tx.Exec(ctx, "DELETE FROM admin_sessions WHERE login=$1", c.Login); e != nil {
		return e
	}
	if _, e = tx.Exec(ctx, `INSERT INTO admin_sessions(sid,login,expires) VALUES($1,$2,now()+$3*interval '1 second')`, sign(a.pepper, "console:"+raw), c.Login, ttl); e != nil {
		return e
	}
	if _, e = tx.Exec(ctx, `INSERT INTO admin_audit_logs(actor,action,target,reason,result) VALUES($1,'auth/login','','','ok')`, c.Login); e != nil {
		return e
	}
	if e = tx.Commit(ctx); e != nil {
		return e
	}
	a.consoleCookie(w, raw, ttl)
	reply(w, true)
	return nil
}

func receipt(ctx context.Context, db interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}, actor, op string) (object, error) {
	var out object
	e := db.QueryRow(ctx, `SELECT summary FROM admin_audit_logs WHERE actor=$1 AND op=$2`, actor, op).Scan(&out)
	return out, e
}

func (a *App) manageAdmins(ctx context.Context, tx pgx.Tx, actor administrator, path string, c mutation, hashed string) error {
	name := actor.Login
	switch path {
	case "auth/password":
		if hashed == "" || c.Secret == c.Pass {
			return invalid("请设置不同的新密码")
		}
		if _, e := tx.Exec(ctx, "UPDATE admin_accounts SET verifier=$1,version=version+1 WHERE login=$2", hashed, name); e != nil {
			return e
		}
	case "admins/add":
		name = c.Login
		if !loginName.MatchString(name) || c.Scope != "viewer" && c.Scope != "operator" || hashed == "" {
			return invalid("管理员账号、角色或密码无效")
		}
		_, e := tx.Exec(ctx, "INSERT INTO admin_accounts(login,role,verifier) VALUES($1,$2,$3)", name, c.Scope, hashed)
		return e
	case "admins/toggle":
		name = c.Login
		tag, e := tx.Exec(ctx, "UPDATE admin_accounts SET enabled=$1,version=version+1 WHERE login=$2 AND role!='root' AND version=$3", c.Value, name, c.Rev)
		if e != nil {
			return e
		}
		if tag.RowsAffected() == 0 {
			return stale
		}
	default:
		return invalid("未知操作")
	}
	_, e := tx.Exec(ctx, "DELETE FROM admin_sessions WHERE login=$1", name)
	return e
}
