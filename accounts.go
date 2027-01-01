package main

import (
	"context"
	"errors"
	"net"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"golang.org/x/text/cases"
)

type account struct {
	device  string
	ID      string `json:"-"`
	Name    string
	Login   string
	Version int64
	Until   int64
}
type hallRoom struct {
	Title, Code, Owner, Phase                                 string
	Seats, N, Spectators                                      int
	Locked, WatchEnabled, Twins, Lady, Early, DefaultPassword bool
	Mine, Watching, Invited                                   bool
	MySeat                                                    int
	Transfer                                                  string `json:",omitempty"`
}
type hallPlayer struct{ Name, Status string }
type hall struct {
	Rooms  []hallRoom
	People []hallPlayer
}

func (r *Room) inGame() bool {
	switch r.Phase {
	case "", "lobby", "result", "closed":
		return false
	}
	return true
}

func source(q *http.Request) string {
	if ip := q.Header.Get("X-Real-IP"); ip != "" {
		return ip
	}
	host, _, e := net.SplitHostPort(q.RemoteAddr)
	if e == nil {
		return host
	}
	return q.RemoteAddr
}

// An expired account session is usable only by its own active player.
// A spectator or a different device of the same account cannot prolong it.
const activeAccount = `a.status!='deleted' AND (a.status!='banned' OR a.ban_until<=now())`
const currentSession = `s.sid=$1 AND s.revoked_at IS NULL AND s.credential_version=a.credential_version AND ` + activeAccount + ` AND (NOT a.must_change) AND (s.expires>now() OR EXISTS (
 SELECT FROM members m JOIN rooms r ON r.id=m.room
 WHERE m.sid=s.sid AND m.account=s.account
 AND r.doc->>'Phase' NOT IN ('lobby','result','closed')
 AND (r.doc->'Members') @> jsonb_build_array(jsonb_build_object('Session',s.sid))))`

func (a *App) account(ctx context.Context, sid string, view, resume bool) (account, error) {
	u := account{device: sid}
	sql := `SELECT a.id,a.name,coalesce(a.login_name,a.name),a.version,extract(epoch from s.expires)::bigint FROM sessions s JOIN accounts a ON s.account=a.id WHERE ` + currentSession
	if view {
		sql = `UPDATE sessions s SET seen=now(),expires=CASE WHEN $2 OR s.expires<=now() THEN now()+$3*interval '1 hour' ELSE s.expires END FROM accounts a WHERE s.account=a.id AND ` + currentSession + ` RETURNING a.id,a.name,coalesce(a.login_name,a.name),a.version,extract(epoch from s.expires)::bigint`
		err := a.db.QueryRow(ctx, sql, sid, resume, a.policy().Hours).Scan(&u.ID, &u.Name, &u.Login, &u.Version, &u.Until)
		return u, err
	}
	err := a.db.QueryRow(ctx, sql, sid).Scan(&u.ID, &u.Name, &u.Login, &u.Version, &u.Until)
	// A deciding vote can arrive just after the deadline, before the next
	// view. Renew here while the seat is still protected by the current stage.
	if err == nil && u.Until <= time.Now().Unix() {
		return a.account(ctx, sid, true, false)
	}
	return u, err
}

// The caller holds the same account lock used by room entry and admin edits.
// A seat on another device (including spectators and parked hosts) counts.
func updateProfile(ctx context.Context, tx pgx.Tx, w http.ResponseWriter, u account, c Command) {
	name := cleanName(c.Name)
	if name == "" {
		fail(w, 400, "昵称限 1–4 个可见字符")
		return
	}
	var bound bool
	if err := tx.QueryRow(ctx, "SELECT EXISTS(SELECT FROM members WHERE account=$1)", u.ID).Scan(&bound); err != nil {
		dbfail(w, err)
		return
	}
	if bound || c.Room != "" {
		fail(w, 409, "请先离开房间或退出观战，再到大厅修改昵称")
		return
	}
	if name == u.Name {
		reply(w, true)
		return
	}
	key := cases.Fold().String(name)
	// display_key is unique. Also reserve each account's original login name.
	var conflict bool
	if err := tx.QueryRow(ctx, "SELECT EXISTS(SELECT FROM accounts WHERE handle=$1 AND id<>$2)", key, u.ID).Scan(&conflict); err != nil {
		dbfail(w, err)
		return
	}
	if conflict {
		fail(w, 409, "这个昵称已被使用，请换一个")
		return
	}
	tag, err := tx.Exec(ctx, "UPDATE accounts SET name=$1,display_key=$2,version=version+1,changed_at=now() WHERE id=$3 AND version=$4", name, key, u.ID, c.Rev)
	var dbErr *pgconn.PgError
	if errors.As(err, &dbErr) && dbErr.Code == "23505" {
		fail(w, 409, "这个昵称已被使用，请换一个")
		return
	}
	if err != nil {
		dbfail(w, err)
		return
	}
	if tag.RowsAffected() != 1 {
		fail(w, 409, "账号资料有更新，请核对最新昵称再修改")
		return
	}
	if err = tx.Commit(ctx); err != nil {
		dbfail(w, err)
		return
	}
	reply(w, true)
}

func (a *App) authenticate(ctx context.Context, w http.ResponseWriter, q *http.Request, c Command, sid string, u account) {
	if c.Kind == "logout" {
		tx, e := a.db.Begin(ctx)
		if e != nil {
			dbfail(w, e)
			return
		}
		defer tx.Rollback(ctx)
		var lock string
		if e = tx.QueryRow(ctx, "SELECT sid FROM sessions WHERE sid=$1 FOR UPDATE", sid).Scan(&lock); e != nil {
			fail(w, 401, "请重新登录")
			return
		}
		tag, e := tx.Exec(ctx, "DELETE FROM sessions WHERE sid=$1 AND NOT EXISTS (SELECT FROM members WHERE sid=$1)", sid)
		if e != nil {
			dbfail(w, e)
			return
		}
		if tag.RowsAffected() == 0 {
			fail(w, 409, "请在结算并离开房间后退出登录")
			return
		}
		if e = tx.Commit(ctx); e != nil {
			dbfail(w, e)
			return
		}
		a.setBrowser(w, token(32))
		reply(w, true)
		return
	}
	if u.ID != "" {
		fail(w, 409, "当前设备已登录，请刷新页面")
		return
	}
	name := cleanName(c.Name)
	key := cases.Fold().String(name)
	if name == "" || !validPassword(c.Pass) || len(c.Key) > 128 {
		fail(w, 400, "玩家名限 1–4 个字符，账号密码至少 8 位且不超过 128 字节")
		return
	}
	reg := c.Kind == "register"
	if reg && (!a.policy().Registration || env("REGISTRATION_PAUSED", "") == "1") {
		fail(w, 403, "暂时停止注册，已有账号可正常登录")
		return
	}
	penalty := "fail:" + sid
	if seconds := a.backoff(penalty, false); seconds > 0 {
		w.Header().Set("Retry-After", strconv.Itoa(seconds))
		fail(w, 429, "请稍后再试")
		return
	}
	if !a.permit("auth:"+source(q), 60) || !a.permit("auth-device:"+sid, 12) || !a.permit("auth-name:"+key, 12) || !a.permit("auth-all", 240) || (reg && !a.permit("register:"+source(q), 24)) {
		w.Header().Set("Retry-After", "60")
		fail(w, 429, "尝试过多，请稍后再试")
		return
	}
	queueStart := time.Now()
	select {
	case a.slots <- struct{}{}:
		recordQueue(ctx, queueStart)
		defer func() { <-a.slots }()
	case <-time.After(3 * time.Second):
		recordQueue(ctx, queueStart)
		fail(w, 429, "验证排队中，请稍后再试")
		return
	}
	verifyAt := time.Now()
	var id, stored, replacement string
	var must bool
	cfg := a.policy()
	if reg {
		if !validHash(strings.TrimSpace(c.Key), cfg.invite) {
			a.backoff(penalty, true)
			fail(w, 403, "请核对注册邀请码")
			return
		}
		stored = hash(c.Pass, token(16))
		id = token(18)
	} else {
		err := a.db.QueryRow(ctx, "SELECT id,verifier,must_change FROM accounts WHERE handle=$1", key).Scan(&id, &stored, &must)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			dbfail(w, err)
			return
		}
		if id == "" {
			stored = a.key
		}
		if !validHash(c.Pass, stored) || id == "" {
			a.backoff(penalty, true)
			fail(w, 403, "玩家名或账号密码不正确")
			return
		}
		if must {
			if c.NewPass == "" {
				fail(w, 428, "请先设置自己的新密码")
				return
			}
			if c.NewPass == c.Pass || !validPassword(c.NewPass) {
				fail(w, 400, "请设置不同的新密码，至少8个字符，不超过128字节")
				return
			}
			replacement = hash(c.NewPass, token(16))
		}
	}
	recordDuration(ctx, "verify", verifyAt)
	tx, e := a.db.Begin(ctx)
	if e != nil {
		dbfail(w, e)
		return
	}
	defer tx.Rollback(ctx)
	if reg {
		if e = cfg.lockVersion(ctx, tx); errors.Is(e, stale) || !cfg.Registration {
			fail(w, 409, "注册设置已修改，请重新确认")
			return
		} else if e != nil {
			dbfail(w, e)
			return
		}
	}
	if _, e = tx.Exec(ctx, "SELECT pg_advisory_xact_lock(hashtext($1))", id); e != nil {
		dbfail(w, e)
		return
	}
	if reg {
		tag, e := tx.Exec(ctx, "INSERT INTO accounts(id,handle,name,verifier,login_name,display_key) VALUES($1,$2,$3,$4,$3,$2) ON CONFLICT DO NOTHING", id, key, name, stored)
		if e != nil {
			dbfail(w, e)
			return
		}
		if tag.RowsAffected() == 0 {
			fail(w, 409, "这个玩家名已注册")
			return
		}
	}
	// Recheck the verifier under the same account lock as reset/ban. Always
	// rotate the browser SID; a revoked browser token must never become valid again.
	var generation int64
	e = tx.QueryRow(ctx, `UPDATE accounts a SET last_login_at=now(),verifier=coalesce(nullif($3,''),verifier),
 must_change=false,credential_version=credential_version+CASE WHEN must_change THEN 1 ELSE 0 END
 WHERE id=$1 AND verifier=$2 AND `+activeAccount+` RETURNING credential_version`, id, stored, replacement).Scan(&generation)
	if errors.Is(e, pgx.ErrNoRows) {
		fail(w, 403, "账号不可用或密码已变化")
		return
	}
	if e != nil {
		dbfail(w, e)
		return
	}
	raw := token(32)
	next := sign(a.pepper, "sid"+raw)
	if _, e = tx.Exec(ctx, `INSERT INTO sessions(sid,account,credential_version,expires) VALUES($1,$2,$3,now()+$4*interval '1 hour')`, next, id, generation, cfg.Hours); e != nil {
		dbfail(w, e)
		return
	}
	var r Room
	var notify map[string]bool
	e = tx.QueryRow(ctx, `SELECT doc FROM rooms r JOIN members m ON m.room=r.id WHERE m.sid=$1 AND m.account=$2 FOR UPDATE OF r`, sid, id).Scan(&r)
	if e == nil {
		notify = ids(&r)
		if i := r.seat(sid); i > 0 {
			r.Members[i-1].Session = next
			r.Members[i-1].Tab = q.Header.Get("X-Tab")
		} else if i := r.spectator(sid); i >= 0 {
			r.Spectators[i].Session = next
			r.Spectators[i].Tab = q.Header.Get("X-Tab")
		} else {
			fail(w, 409, "席位已变化")
			return
		}
		if e = save(ctx, tx, &r, notify, r.Code); e != nil {
			dbfail(w, e)
			return
		}
	} else if !errors.Is(e, pgx.ErrNoRows) {
		dbfail(w, e)
		return
	}
	if e = tx.Commit(ctx); e != nil {
		dbfail(w, e)
		return
	}
	a.mu.Lock()
	delete(a.limits, penalty)
	a.mu.Unlock()
	a.setBrowser(w, raw)
	if notify != nil {
		a.broadcast(notify)
	}
	reply(w, true)
}

func (a *App) lobby(ctx context.Context, u account) (hall, error) {
	return a.hallFor(ctx, u, "")
}

func (a *App) hallFor(ctx context.Context, u account, invite string) (hall, error) {
	return a.hallQuery(ctx, u, invite, "")
}
func (a *App) hallQuery(ctx context.Context, u account, invite, code string) (hall, error) {
	h := hall{Rooms: []hallRoom{}, People: []hallPlayer{}}
	rows, e := a.db.Query(ctx, `SELECT r.doc, COALESCE((SELECT m.sid FROM members m WHERE m.room=r.id AND m.account=$1),'') FROM rooms r WHERE $2::text='' OR r.code=$2 ORDER BY r.changed DESC`, u.ID, code)
	if e != nil {
		return h, e
	}
	defer rows.Close()
	for rows.Next() {
		var r Room
		var mine string
		if e = rows.Scan(&r, &mine); e != nil {
			return h, e
		}
		if !r.has(r.Host) {
			continue
		}
		c := r.Config
		phase := r.Phase
		if r.inGame() {
			phase = "playing"
		}
		summary := hallRoom{
			Title: r.Title, Code: r.Code, Owner: r.Members[r.Host-1].Name, Phase: phase,
			Seats: r.seated(), N: c.N, Spectators: len(r.Spectators), Locked: r.Locked,
			DefaultPassword: r.DefaultPassword, WatchEnabled: r.watchEnabled(), Twins: c.Twins, Lady: c.Lady, Early: c.Early,
			Mine: mine != "", Watching: r.spectator(mine) >= 0, Invited: invite != "" && invite == r.Invite, MySeat: r.seat(mine),
		}
		if mine != "" && mine != u.device && (summary.MySeat > 0 || summary.Watching) {
			until := time.Now().Unix() + int64(a.policy().Recovery)
			summary.Transfer = a.transferProof(&r, u, mine, until)
		}
		h.Rooms = append(h.Rooms, summary)
	}
	if e = rows.Err(); e != nil || code != "" {
		return h, e
	}
	rows, e = a.db.Query(ctx, `SELECT a.name,CASE WHEN r.id IS NULL OR (r.doc->>'HostAway'='true' AND r.doc->'Members'->((r.doc->>'Host')::int - 1)->>'Session'=m.sid) THEN '在大厅' WHEN r.doc->>'Phase' IN ('lobby','result') THEN '房间中' ELSE '游戏中' END
 FROM accounts a LEFT JOIN members m ON m.account=a.id LEFT JOIN rooms r ON m.room=r.id
 WHERE EXISTS (SELECT FROM sessions s WHERE s.account=a.id AND s.revoked_at IS NULL AND s.credential_version=a.credential_version AND s.expires>now() AND s.seen>now()-interval '50 seconds')
 ORDER BY (a.id=$1) DESC,a.name`, u.ID)
	if e != nil {
		return h, e
	}
	defer rows.Close()
	for rows.Next() {
		var p hallPlayer
		if e = rows.Scan(&p.Name, &p.Status); e != nil {
			return h, e
		}
		h.People = append(h.People, p)
	}
	return h, rows.Err()
}

// Back off only this browser's consecutive failures. Friends on the same Wi-Fi
// keep the independent device budgets and the existing shared source limit.
func (a *App) backoff(key string, failed bool) int {
	a.mu.Lock()
	defer a.mu.Unlock()
	l := a.limits[key]
	if time.Since(l.at) > time.Minute {
		l = limit{}
	}
	if failed {
		l.at = time.Now()
		l.n++
		a.limits[key] = l
	}
	if l.n < 4 {
		return 0
	}
	delay := time.Second << min(l.n-4, 5)
	left := time.Until(l.at.Add(delay))
	if left <= 0 {
		return 0
	}
	return int((left + time.Second - 1) / time.Second)
}
