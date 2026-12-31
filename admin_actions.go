package main

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"golang.org/x/text/cases"
)

func validPassword(p string) bool {
	return utf8.RuneCountInString(p) >= 8 && len(p) <= 128 && strings.TrimSpace(p) != ""
}

func (a *App) consoleWrite(ctx context.Context, actor administrator, path string, c mutation) (object, error) {
	hashed := ""
	if c.Secret != "" {
		if !validPassword(c.Secret) {
			return nil, invalid("新密码至少 8 个字符且不超过 128 字节")
		}
		hashed = hash(c.Secret, token(16))
	}
	tx, e := a.db.Begin(ctx)
	if e != nil {
		return nil, e
	}
	defer tx.Rollback(ctx)
	var ok bool
	if e = tx.QueryRow(ctx, "SELECT EXISTS(SELECT FROM admin_sessions WHERE sid=$1 AND expires>now())", actor.sid).Scan(&ok); e != nil {
		return nil, e
	}
	if !ok {
		return nil, expired
	}
	notify := map[string]bool{}
	drop := map[string]bool{}
	out := object{"Op": c.Op, "Action": path, "OK": true}
	cfg := a.policy()
	target := c.ID
	parts := strings.Split(path, "/")
	if len(parts) == 3 {
		c.ID = parts[1]
		target = c.ID
	}
	switch {
	case path == "rooms/batch-close":
		if len(c.Rooms) < 1 || len(c.Rooms) > 100 || c.Text != fmt.Sprint(len(c.Rooms)) {
			return nil, invalid("请确认选中数量")
		}
		results := []object{}
		for _, item := range c.Rooms {
			if !identifier.MatchString(item.ID) {
				return nil, invalid("房间无效")
			}
			child, err := tx.Begin(ctx)
			if err != nil {
				return nil, err
			}
			tmp := map[string]bool{}
			row := object{"Code": item.Code, "OK": true}
			err = a.roomChange(ctx, child, "close", mutation{ID: item.ID, Code: item.Code, Rev: item.Rev, Value: c.Value}, hashed, tmp, row)
			if err != nil {
				if re := child.Rollback(ctx); re != nil {
					return nil, re
				}
				var p problem
				row["OK"] = false
				row["Error"] = "未能关闭，请刷新"
				if errors.As(err, &p) {
					row["Error"] = p.msg
				}
			} else {
				if err = child.Commit(ctx); err != nil {
					return nil, err
				}
				for k := range tmp {
					notify[k] = true
				}
			}
			results = append(results, row)
		}
		out["Results"] = results
		target = c.Text
	case len(parts) == 3 && parts[0] == "rooms":
		e = a.roomChange(ctx, tx, parts[2], c, hashed, notify, out)
		target = c.Code
	case len(parts) == 3 && parts[0] == "users":
		e = a.userChange(ctx, tx, parts[2], c, hashed, notify, drop)
	case parts[0] == "system" || parts[0] == "announcements":
		e = a.systemChange(ctx, tx, path, c, hashed, &cfg)
	case parts[0] == "admins" || parts[0] == "auth":
		e = a.manageAdmins(ctx, tx, actor, path, c, hashed)
		target = c.Login
	default:
		e = invalid("未知操作")
	}
	if e != nil {
		return nil, e
	}
	if _, e = tx.Exec(ctx, `INSERT INTO admin_audit_logs(actor,action,target,reason,result,op,summary) VALUES($1,$2,$3,$4,'ok',$5,$6)`, actor.Login, path, target, strings.TrimSpace(c.Reason), c.Op, out); e != nil {
		return nil, e
	}
	if e = tx.Commit(ctx); e != nil {
		return nil, e
	}
	// Publish only the committed snapshot. A later database outage must not
	// leave the old configuration in memory or mark a successful write failed.
	if parts[0] == "system" {
		a.admin.options.Store(&cfg)
	}
	a.mu.Lock()
	for s := range drop {
		delete(a.seen, s)
	}
	if parts[0] == "announcements" || parts[0] == "system" {
		for _, sid := range a.streams {
			notify[sid] = true
		}
	}
	a.mu.Unlock()
	a.broadcast(notify)
	return out, nil
}

func (a *App) roomChange(ctx context.Context, tx pgx.Tx, action string, c mutation, hashed string, notify map[string]bool, out object) error {
	var r Room
	e := tx.QueryRow(ctx, "SELECT doc FROM rooms WHERE id=$1 FOR UPDATE", c.ID).Scan(&r)
	if e != nil {
		return e
	}
	if int64(r.Rev) != c.Rev || r.Code != c.Code {
		return stale
	}
	old := ids(&r)
	live := r.inGame()
	switch action {
	case "close":
		if live && !c.Value {
			return invalid("进行中房间需要确认立即终止游戏")
		}
		if e = logClose(ctx, tx, &r, "admin"); e != nil {
			return e
		}
		// Keep a private notification for known sessions, even if their socket was offline.
		if _, e = tx.Exec(ctx, `INSERT INTO close_notices SELECT sid,now()+interval '24 hours' FROM members WHERE room=$1 ON CONFLICT(sid) DO UPDATE SET expires=excluded.expires`, r.ID); e != nil {
			return e
		}
		r.closeRoom()
	case "rotate":
		r.rotate()
		out["NewCode"] = r.Code
	case "title":
		r.Title = cleanLabel(c.Text, 12)
		if r.Title == "" {
			return invalid("房间名称限 1–12 个字符")
		}
	case "reset-password":
		if hashed == "" || validHash(c.Secret, a.policy().create) {
			return invalid("请设置独立的房间密码")
		}
		r.Hash = hashed
		r.revokeCode()
		r.Recoveries = nil
		if c.Value {
			r.Locked = true
			r.rotate()
			out["NewCode"] = r.Code
		}
	case "lock":
		if r.Phase != "lobby" {
			return stale
		}
		r.Locked = c.Value
	case "transfer":
		if !r.has(c.Seat) || r.Host == c.Seat || !a.online(r.Members[c.Seat-1].Session, a.policy().Offline) {
			return invalid("请选择其他在线玩家")
		}
		r.transfer(c.Seat)
	case "kick":
		if !r.has(c.Seat) || r.Host == c.Seat || live {
			return invalid("请先移交房主或中止本局")
		}
		if r.Phase == "lobby" {
			r.remove(c.Seat)
		} else {
			if r.Members[c.Seat-1].Session == "" {
				return stale
			}
			r.vacate(c.Seat)
		}
	case "remove-spectator":
		if c.Seat < 1 || c.Seat > len(r.Spectators) {
			return stale
		}
		r.removeSpectator(c.Seat - 1)
		r.revokeCode()
	case "watch", "revoke-watch":
		kind := "watchMode"
		if action == "revoke-watch" {
			kind = "watchCode"
			c.Value = false
		}
		if e = r.manageSpectators(Command{Kind: kind, Value: c.Value}); e != nil {
			return stale
		}
	case "pause", "resume":
		if !live || r.Paused == (action == "pause") {
			return stale
		}
		r.setPause(action == "pause", true)
	case "abort":
		if !live || !r.Paused {
			return invalid("请先暂停对局")
		}
		r.lobby()
		r.Locked = true
	default:
		return invalid("未知房间操作")
	}
	if action != "close" && action != "transfer" {
		r.NoticeRev = r.Rev + 1
		r.Notice = map[string]string{"pause": "管理员已暂停对局", "resume": "管理员已恢复对局", "abort": "管理员已中止本局", "rotate": "管理员已更换房号", "reset-password": "管理员已重置房间密码"}[action]
	}
	if e = save(ctx, tx, &r, old, c.Code); e != nil {
		return e
	}
	for s := range old {
		notify[s] = true
	}
	return nil
}

func (r *Room) setPause(paused, admin bool) {
	r.Paused = paused
	r.AdminPaused = admin && paused
	r.Stage++
	r.PausedAt = 0
	if paused {
		r.PausedAt = time.Now().Unix()
	}
}

func (r *Room) vacate(seat int) {
	if r.Offer == seat {
		r.Offer = 0
	}
	if r.Deputy == seat {
		r.Deputy = 0
	}
	if r.Speaker == seat {
		r.Speaker = 0
	}
	r.Members[seat-1].Session = ""
	r.Members[seat-1].Tab = ""
	r.Recoveries = nil
}

func (a *App) userChange(ctx context.Context, tx pgx.Tx, action string, c mutation, hashed string, notify, drop map[string]bool) error {
	if _, e := tx.Exec(ctx, "SELECT pg_advisory_xact_lock(hashtext($1))", c.ID); e != nil {
		return e
	}
	var version int64
	var state string
	e := tx.QueryRow(ctx, "SELECT version,status FROM accounts WHERE id=$1 FOR UPDATE", c.ID).Scan(&version, &state)
	if e != nil {
		return e
	}
	if version != c.Rev {
		return stale
	}
	if state == "deleted" && action != "restore" {
		return invalid("请先恢复此账号")
	}
	revoked := action == "logout" || action == "reset-password" || action == "deactivate" || action == "ban" && c.Scope == "banned"
	if action != "logout" {
		c.Device = ""
	}
	rows, e := tx.Query(ctx, `SELECT sid FROM sessions WHERE account=$1 AND ($2='' OR device_id=$2) FOR UPDATE`, c.ID, c.Device)
	if e != nil {
		return e
	}
	for rows.Next() {
		var sid string
		if e = rows.Scan(&sid); e != nil {
			rows.Close()
			return e
		}
		notify[sid] = true
		if revoked {
			drop[sid] = true
		}
	}
	if e = rows.Err(); e != nil {
		return e
	}
	if c.Device != "" && len(drop) == 0 {
		return stale
	}
	var r Room
	var bound string
	e = tx.QueryRow(ctx, `SELECT r.doc,m.sid FROM rooms r JOIN members m ON m.room=r.id WHERE m.account=$1 FOR UPDATE OF r`, c.ID).Scan(&r, &bound)
	if e != nil && !errors.Is(e, pgx.ErrNoRows) {
		return e
	}
	e = nil // an unseated account has no room to synchronize
	old := ids(&r)
	changed := false
	if (c.Room != r.ID || c.RoomRev != int64(r.Rev)) && (revoked || action == "ban" || action == "nickname" && c.Value) {
		return stale
	}
	switch action {
	case "nickname":
		name := cleanName(c.Text)
		if name == "" {
			return invalid("昵称限 1–4 个可见字符")
		}
		key := cases.Fold().String(name)
		tag, err := tx.Exec(ctx, `UPDATE accounts SET name=$1,display_key=$2 WHERE id=$3 AND NOT EXISTS(SELECT FROM accounts WHERE handle=$2 AND id<>$3)`, name, key, c.ID)
		if err != nil {
			return err
		}
		if tag.RowsAffected() != 1 {
			return invalid("昵称与其他账号冲突")
		}
		if c.Value {
			seat := r.seat(bound)
			watch := r.spectator(bound)
			if r.Phase != "lobby" || seat == 0 && watch < 0 {
				return stale
			}
			if n := r.named(name); n != 0 && n != seat {
				return invalid("本桌有同名玩家")
			}
			for i, s := range r.Spectators {
				if i != watch && strings.EqualFold(name, s.Name) {
					return invalid("本桌有同名观战者")
				}
			}
			if seat > 0 {
				r.Members[seat-1].Name = name
				r.Members[seat-1].Ready = false
				r.Recoveries = nil
			} else {
				r.Spectators[watch].Name = name
			}
			changed = true
		}
	case "reset-password":
		if hashed == "" {
			return invalid("请输入新密码")
		}
		_, e = tx.Exec(ctx, "UPDATE accounts SET verifier=$1,must_change=$2 WHERE id=$3", hashed, c.Value, c.ID)
	case "logout":
	case "ban":
		if c.Scope != "banned" && c.Scope != "create" && c.Scope != "join" && c.Scope != "watch" {
			return invalid("请选择限制类型")
		}
		if c.End != 0 && c.End <= time.Now().Unix() {
			return invalid("解除时间需晚于当前时间")
		}
		_, e = tx.Exec(ctx, `UPDATE accounts SET status=$1,ban_until=to_timestamp(nullif($2::bigint,0)),ban_reason=$3 WHERE id=$4`, c.Scope, c.End, c.Reason, c.ID)
		if c.Scope == "banned" && r.seat(bound) > 0 && r.inGame() {
			r.setPause(true, true)
			changed = true
		}
	case "deactivate", "restore", "unban":
		if action == "deactivate" && bound != "" {
			return invalid("请先处理用户所在房间")
		}
		if action == "restore" && state != "deleted" {
			return stale
		}
		status := "normal"
		if action == "deactivate" {
			status = "deleted"
		}
		_, e = tx.Exec(ctx, "UPDATE accounts SET status=$1,ban_until=NULL,ban_reason='' WHERE id=$2", status, c.ID)
	default:
		return invalid("未知账号操作")
	}
	if e != nil {
		return e
	}
	if revoked {
		if _, e = tx.Exec(ctx, "UPDATE sessions SET revoked_at=now() WHERE account=$1 AND ($2='' OR device_id=$2)", c.ID, c.Device); e != nil {
			return e
		}
		if c.Device == "" {
			if _, e = tx.Exec(ctx, "UPDATE accounts SET credential_version = credential_version + 1 WHERE id=$1", c.ID); e != nil {
				return e
			}
		}
		if r.ID != "" {
			if drop[bound] {
				if i := r.spectator(bound); i >= 0 {
					r.removeSpectator(i)
					r.revokeCode()
				} else if seat := r.seat(bound); seat > 0 {
					m := &r.Members[seat-1]
					m.Ready = false
					m.Tab = ""
					if r.Speaker == seat {
						r.Speaker = 0
					}
				}
				changed = true
			}
			for _, req := range r.Recoveries {
				if drop[req.SID] {
					changed = true
				}
			}
			if changed {
				r.Recoveries = nil
			}
		}
	}
	if action == "ban" && c.Scope == "watch" {
		if i := r.spectator(bound); i >= 0 {
			r.removeSpectator(i)
			r.revokeCode()
			changed = true
		}
	}
	if changed {
		if e = save(ctx, tx, &r, old, r.Code); e != nil {
			return e
		}
		for sid := range old {
			notify[sid] = true
		}
	}
	_, e = tx.Exec(ctx, "UPDATE accounts SET version=version+1,changed_at=now() WHERE id=$1", c.ID)
	return e
}
