package main

import (
	"context"
	"errors"
	"github.com/jackc/pgx/v5"
	"golang.org/x/text/cases"
	"net"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

type account struct {
	ID    string `json:"-"`
	Name  string
	Until int64
}
type hallRoom struct {
	Title, Code, Owner, Phase                string
	Seats, N, Spectators                     int
	Locked, WatchEnabled, Twins, Lady, Early bool
	Mine, Watching, Invited                  bool
	MySeat                                   int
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
const currentSession = `s.sid=$1 AND (s.expires>now() OR EXISTS (
 SELECT FROM members m JOIN rooms r ON r.id=m.room
 WHERE m.sid=s.sid AND m.account=s.account
 AND r.doc->>'Phase' NOT IN ('lobby','result','closed')
 AND (r.doc->'Members') @> jsonb_build_array(jsonb_build_object('Session',s.sid))))`

func (a *App) account(ctx context.Context, sid string, view, resume bool) (account, error) {
	var u account
	sql := `SELECT a.id,a.name,extract(epoch from s.expires)::bigint FROM sessions s JOIN accounts a ON s.account=a.id WHERE ` + currentSession
	if view {
		sql = `UPDATE sessions s SET seen=now(),expires=CASE WHEN $2 OR s.expires<=now() THEN now()+interval '24 hours' ELSE s.expires END FROM accounts a WHERE s.account=a.id AND ` + currentSession + ` RETURNING a.id,a.name,extract(epoch from s.expires)::bigint`
		err := a.db.QueryRow(ctx, sql, sid, resume).Scan(&u.ID, &u.Name, &u.Until)
		return u, err
	}
	err := a.db.QueryRow(ctx, sql, sid).Scan(&u.ID, &u.Name, &u.Until)
	// A deciding vote can arrive just after the deadline, before the next
	// view. Renew here while the seat is still protected by the current stage.
	if err == nil && u.Until <= time.Now().Unix() {
		return a.account(ctx, sid, true, false)
	}
	return u, err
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
	if name == "" || utf8.RuneCountInString(c.Pass) < 8 || len(c.Pass) > 128 || strings.TrimSpace(c.Pass) == "" || len(c.Key) > 128 {
		fail(w, 400, "玩家名限 1–4 个字符，账号密码至少 8 位且不超过 128 字节")
		return
	}
	reg := c.Kind == "register"
	if reg && env("REGISTRATION_PAUSED", "") == "1" {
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
	select {
	case a.slots <- struct{}{}:
		defer func() { <-a.slots }()
	case <-time.After(3 * time.Second):
		fail(w, 429, "验证排队中，请稍后再试")
		return
	}
	var id, stored string
	if reg {
		if !validHash(strings.TrimSpace(c.Key), a.inviteHash) {
			a.backoff(penalty, true)
			fail(w, 403, "请核对注册邀请码")
			return
		}
		stored = hash(c.Pass, token(16))
		id = token(18)
	} else {
		err := a.db.QueryRow(ctx, "SELECT id,verifier FROM accounts WHERE handle=$1", key).Scan(&id, &stored)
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
	}
	tx, e := a.db.Begin(ctx)
	if e != nil {
		dbfail(w, e)
		return
	}
	defer tx.Rollback(ctx)
	if reg {
		tag, e := tx.Exec(ctx, "INSERT INTO accounts(id,handle,name,verifier) VALUES($1,$2,$3,$4) ON CONFLICT(handle) DO NOTHING", id, key, name, stored)
		if e != nil {
			dbfail(w, e)
			return
		}
		if tag.RowsAffected() == 0 {
			fail(w, 409, "这个玩家名已注册")
			return
		}
	}
	raw := token(32)
	// Re-authentication on the original browser can restore a waiting seat.
	var bound bool
	if e = tx.QueryRow(ctx, "SELECT EXISTS(SELECT FROM members WHERE sid=$1 AND account=$2)", sid, id).Scan(&bound); e != nil {
		dbfail(w, e)
		return
	}
	if bound {
		_, e = tx.Exec(ctx, "UPDATE sessions SET seen=now(), expires=now()+interval '24 hours' WHERE sid=$1 AND account=$2", sid, id)
	} else {
		_, e = tx.Exec(ctx, "INSERT INTO sessions(sid,account) VALUES($1,$2)", sign(a.pepper, "sid"+raw), id)
	}
	if e != nil {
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
	if !bound {
		a.setBrowser(w, raw)
	}
	reply(w, true)
}
func (a *App) lobby(ctx context.Context, u account) (hall, error) {
	return a.hallFor(ctx, u, "")
}
func (a *App) hallFor(ctx context.Context, u account, invite string) (hall, error) {
	h := hall{Rooms: []hallRoom{}, People: []hallPlayer{}}
	rows, e := a.db.Query(ctx, `SELECT r.doc, COALESCE((SELECT m.sid FROM members m WHERE m.room=r.id AND m.account=$1),'') FROM rooms r ORDER BY r.changed DESC`, u.ID)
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
		h.Rooms = append(h.Rooms, hallRoom{r.Title, r.Code, r.Members[r.Host-1].Name, phase, len(r.Members), c.N, len(r.Spectators), r.Locked, r.watchEnabled(), c.Twins, c.Lady, c.Early, mine != "", r.spectator(mine) >= 0, invite != "" && invite == r.Invite, r.seat(mine)})
	}
	if e = rows.Err(); e != nil {
		return h, e
	}
	rows, e = a.db.Query(ctx, `SELECT a.name,CASE WHEN r.id IS NULL OR (r.doc->>'HostAway'='true' AND r.doc->'Members'->((r.doc->>'Host')::int - 1)->>'Session'=m.sid) THEN '在大厅' WHEN r.doc->>'Phase' IN ('lobby','result') THEN '房间中' ELSE '游戏中' END
 FROM accounts a LEFT JOIN members m ON m.account=a.id LEFT JOIN rooms r ON m.room=r.id
 WHERE EXISTS (SELECT FROM sessions s WHERE s.account=a.id AND s.expires>now() AND s.seen>now()-interval '50 seconds')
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
