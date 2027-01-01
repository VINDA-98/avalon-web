package main

import (
	"context"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

type responseStats struct {
	http.ResponseWriter
	app   *App
	stats *requestTiming
	sent  bool
}

func (s *responseStats) Write(data []byte) (int, error) {
	if !s.sent {
		s.WriteHeader(http.StatusOK)
	}
	return s.ResponseWriter.Write(data)
}

func (s *responseStats) WriteHeader(code int) {
	if s.sent {
		return
	}
	s.sent = true
	// Internal only. The public proxy strips these two response headers.
	s.Header().Set("X-Avalon-Pool-Us", strconv.FormatInt(s.stats.pool.Load(), 10))
	s.Header().Set("X-Avalon-Queue-Us", strconv.FormatInt(s.stats.queue.Load(), 10))
	// Same-origin, duration-only. SQL can overlap verification and room locking.
	if code < 400 {
		t := s.stats
		for _, metric := range []struct {
			name string
			us   int64
		}{
			{"pool", t.pool.Load()}, {"queue", t.queue.Load()}, {"sql", t.sql.Load()}, {"verify", t.verify.Load()}, {"lock", t.lock.Load()}, {"commit", t.commit.Load()}, {"encode", t.encode.Load()},
		} {
			if metric.us > 0 {
				s.Header().Add("Server-Timing", metric.name+";dur="+strconv.FormatFloat(float64(metric.us)/1000, 'f', 2, 64))
			}
		}
	}
	if code >= 500 {
		s.app.admin.failures.Add(1)
	}
	s.ResponseWriter.WriteHeader(code)
}

func (s responseStats) Unwrap() http.ResponseWriter { return s.ResponseWriter }

func (a *App) measured(w http.ResponseWriter, r *http.Request) {
	a.admin.requests.Add(1)
	if r.URL.Path == "/api/v1/events" {
		a.api(w, r)
		return
	}
	stats := new(requestTiming)
	a.api(&responseStats{ResponseWriter: w, app: a, stats: stats}, r.WithContext(context.WithValue(r.Context(), timingKey{}, stats)))
}

func (a *App) playerMessages(ctx context.Context, sid string, v *View, response object) error {
	scope, room := "hall", ""
	if v != nil && !v.Parked {
		scope, room = "room", v.ID
	}
	var messages []string
	var closed bool
	e := a.db.QueryRow(ctx, `SELECT ARRAY(SELECT message FROM announcements WHERE enabled AND starts<=now() AND ends>now() AND (scope='all' OR (scope=$1 AND room=$2)) ORDER BY pinned DESC,starts DESC LIMIT 10), EXISTS(SELECT FROM close_notices WHERE sid=$3 AND expires>now())`, scope, room, sid).Scan(&messages, &closed)
	if e != nil {
		return e
	}
	if len(messages) > 0 {
		response["Announcements"] = messages
	}
	if closed {
		if v == nil {
			response["Closed"] = true
		}
		_, e = a.db.Exec(ctx, "DELETE FROM close_notices WHERE sid=$1", sid)
	}
	return e
}

func (a *App) queryObjects(ctx context.Context, sql string, args ...any) ([]object, error) {
	rows, e := a.db.Query(ctx, sql, args...)
	if e != nil {
		return nil, e
	}
	return pgx.CollectRows(rows, pgx.RowToMap)
}

func (a *App) consoleRead(ctx context.Context, actor administrator, path string, v url.Values) (any, error) {
	parts := strings.Split(path, "/")
	if len(parts) == 2 && parts[0] == "operations" {
		return receipt(ctx, a.db, actor.Login, parts[1])
	}
	if path == "auth/me" {
		return actor, nil
	}
	if path == "admins" {
		if actor.Role != "root" {
			return nil, denied
		}
		return a.queryObjects(ctx, "SELECT login,role,enabled,version FROM admin_accounts ORDER BY login")
	}
	if path == "rooms/closed" {
		return a.queryObjects(ctx, "SELECT code,kind,created,seats,watchers FROM room_close_logs ORDER BY created DESC LIMIT 500")
	}
	if path == "rooms" || path == "dashboard" || path == "system/health" || len(parts) == 2 && parts[0] == "rooms" {
		id := ""
		if parts[0] == "rooms" && len(parts) == 2 {
			id = parts[1]
		}
		rooms, e := a.consoleRooms(ctx, id)
		if e != nil {
			return nil, e
		}
		if id != "" {
			if len(rooms) == 0 {
				return nil, pgx.ErrNoRows
			}
			return rooms[0], nil
		}
		if path == "rooms" {
			return rooms, nil
		}
		a.mu.Lock()
		sockets := len(a.streams)
		a.mu.Unlock()
		var users, today, online, games, day int
		e = a.db.QueryRow(ctx, `SELECT (SELECT count(*) FROM accounts WHERE status!='deleted'),
  (SELECT count(*) FROM accounts WHERE created>=date_trunc('day',now(),'Asia/Shanghai')),
  (SELECT count(DISTINCT account) FROM sessions WHERE revoked_at IS NULL AND seen>now()-interval '50 seconds' AND expires>now()),
  (SELECT count(*) FROM game_completions WHERE finished>=date_trunc('day',now(),'Asia/Shanghai')),
  (SELECT count(*) FROM game_completions WHERE finished>now()-interval '24 hours')`).Scan(&users, &today, &online, &games, &day)
		if e != nil {
			return nil, e
		}
		cfg := a.policy()
		return object{"Rooms": rooms, "Users": users, "New": today, "Online": online, "Games": games, "Day": day, "Sockets": sockets, "DB": a.db.Stat().AcquiredConns(), "MaxDB": a.db.Stat().MaxConns(), "Since": a.started, "Version": env("APP_VERSION", "v2"), "Requests": a.admin.requests.Load(), "Failures": a.admin.failures.Load(), "Limit": cfg.Limit, "Creation": cfg.Creation}, nil
	}
	if path == "statistics" {
		return a.queryObjects(ctx, `WITH dates AS (SELECT (now() AT TIME ZONE 'Asia/Shanghai')::date-n AS d FROM generate_series(0,6)n)
 SELECT to_char(d,'MM-DD') AS day,
 (SELECT count(*) FROM game_completions WHERE (finished AT TIME ZONE 'Asia/Shanghai')::date=d) AS games,
 (SELECT count(*) FROM accounts WHERE (created AT TIME ZONE 'Asia/Shanghai')::date=d) AS users,
 (SELECT max(people) FROM online_samples WHERE (at AT TIME ZONE 'Asia/Shanghai')::date=d) AS peak
 FROM dates ORDER BY d`)
	}
	if path == "system/config" {
		p := a.policy()
		return object{"Options": p.settings, "Rev": p.Version, "Paused": env("REGISTRATION_PAUSED", "") == "1"}, nil
	}
	if path == "announcements" {
		return a.queryObjects(ctx, `SELECT a.id,message,scope,coalesce(r.code,'') AS code,pinned,starts,ends,enabled,version FROM announcements a LEFT JOIN rooms r ON r.id=a.room ORDER BY a.starts DESC LIMIT 200`)
	}
	size, _ := strconv.Atoi(v.Get("size"))
	if size != 50 && size != 100 {
		size = 20
	}
	page, _ := strconv.Atoi(v.Get("page"))
	if page < 1 || page > 100000 {
		page = 1
	}
	if path == "audit-logs" {
		return a.queryObjects(ctx, `SELECT created,actor,action,target,reason,result,op,summary,count(*) OVER() AS total FROM admin_audit_logs
  WHERE ($1='' OR strpos(lower(concat_ws(' ',actor,action,target,reason,op,summary::text)),lower($1))>0)
  AND ($2='' OR result=$2 OR ($2='login' AND action='auth/login') OR ($2='errors' AND result<>'ok'))
  AND ($3='' OR created >= nullif($3,'')::timestamptz)
  AND ($4='' OR created < nullif($4,'')::timestamptz)
  ORDER BY seq DESC LIMIT $5 OFFSET $6`, v.Get("q"), v.Get("filter"), v.Get("from"), v.Get("to"), size, (page-1)*size)
	}
	if path == "users" || len(parts) == 2 && parts[0] == "users" {
		id := ""
		if len(parts) == 2 {
			id = parts[1]
		}
		users, e := a.queryObjects(ctx, `WITH u AS (
 SELECT a.id,coalesce(a.login_name,a.name) AS login,a.name,a.created,a.last_login_at,a.changed_at,a.version,
 CASE WHEN ban_until<=now() THEN 'normal' ELSE a.status END AS status,a.ban_until,a.ban_reason,a.must_change,
 coalesce(r.id,'') AS room,coalesce((r.doc->>'Rev')::bigint,0) AS room_rev,coalesce(r.code,'') AS code,coalesce(r.doc->>'Phase','') AS phase,
 coalesce((SELECT n FROM jsonb_array_elements(r.doc->'Members') WITH ORDINALITY x(p,n) WHERE p->>'Session'=m.sid),0) AS seat,
 coalesce(r.doc->'Members'->((r.doc->>'Host')::int-1)->>'Session'=m.sid,false) AS host,
 coalesce((r.doc->'Spectators') @> jsonb_build_array(jsonb_build_object('Session',m.sid)),false) AS watching,
 EXISTS(SELECT FROM sessions s WHERE s.account=a.id AND s.revoked_at IS NULL AND s.expires>now() AND seen>now()-interval '50 seconds') AS online,
 (SELECT max(seen) FROM sessions s WHERE s.account=a.id) AS seen
 FROM accounts a LEFT JOIN members m ON m.account=a.id LEFT JOIN rooms r ON r.id=m.room WHERE ($1='' OR a.id=$1))
 SELECT *,count(*) OVER() AS total FROM u WHERE ($2='' OR strpos(lower(concat_ws(' ',id,login,name,code)),lower($2))>0)
 AND ($3='' OR status=$3 OR $3='limited' AND status NOT IN ('normal','deleted') OR $3='online' AND online OR $3='offline' AND NOT online OR $3='host' AND host OR $3='watch' AND watching OR $3='hall' AND room='' OR $3='game' AND phase NOT IN ('','lobby','result'))
 AND ($4='' OR created >= nullif($4,'')::timestamptz) AND ($5='' OR created < nullif($5,'')::timestamptz)
 ORDER BY created DESC,id LIMIT $6 OFFSET $7`, id, v.Get("q"), v.Get("filter"), v.Get("from"), v.Get("to"), size, (page-1)*size)
		if e != nil {
			return nil, e
		}
		if id == "" {
			return users, nil
		}
		if len(users) == 0 {
			return nil, pgx.ErrNoRows
		}
		if actor.Role == "root" {
			devices, e := a.queryObjects(ctx, `SELECT device_id,seen,expires,EXISTS(SELECT FROM members m WHERE m.sid=s.sid) AS seated FROM sessions s WHERE account=$1 AND revoked_at IS NULL AND (expires>now() OR EXISTS(SELECT FROM members m WHERE m.sid=s.sid)) ORDER BY seen DESC`, id)
			if e != nil {
				return nil, e
			}
			users[0]["devices"] = devices
		}
		return users[0], nil
	}
	return nil, pgx.ErrNoRows
}

// Dedicated projection. Never serialize Room, player views or session identifiers.
func (a *App) consoleRooms(ctx context.Context, id string) ([]object, error) {
	rows, e := a.db.Query(ctx, "SELECT doc,changed FROM rooms WHERE $1='' OR id=$1 ORDER BY changed DESC", id)
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	out := []object{}
	for rows.Next() {
		var r Room
		var changed time.Time
		if e = rows.Scan(&r, &changed); e != nil {
			return nil, e
		}
		seats, watch := []object{}, []object{}
		online, active, host, ownerGone := 0, false, "", false
		entry := func(sid, name string) object {
			a.mu.Lock()
			seen := a.seen[sid]
			a.mu.Unlock()
			t := int64(0)
			if !seen.IsZero() {
				t = seen.Unix()
			}
			return object{"Name": name, "Seen": t, "Online": a.online(sid, a.policy().Offline), "Left": sid == ""}
		}
		for i, m := range r.Members {
			if m.Vacant {
				// Keep seat indices stable even for a console page opened before the rollout.
				seats = append(seats, object{"Vacant": true, "Name": "空位", "Left": true, "Online": false, "Seen": 0})
				continue
			}
			p := entry(m.Session, m.Name)
			if p["Online"] == true {
				online++
			}
			if a.online(m.Session, 120) {
				active = true
			}
			if i+1 == r.Host {
				host = m.Name
				ownerGone = !a.online(m.Session, a.policy().Inherit) && time.Since(a.started) > time.Duration(a.policy().Inherit)*time.Second
			}
			seats = append(seats, p)
		}
		for _, s := range r.Spectators {
			watch = append(watch, entry(s.Session, s.Name))
		}
		alerts := []string{}
		if !r.has(r.Host) {
			alerts = append(alerts, "房主缺失")
		}
		if ownerGone {
			alerts = append(alerts, "房主离线")
		}
		if r.Paused && r.PausedAt > 0 && time.Now().Unix()-r.PausedAt >= 600 {
			alerts = append(alerts, "暂停超过 10 分钟")
		}
		if online == 0 && time.Since(a.started) > time.Duration(a.policy().Offline)*time.Second {
			alerts = append(alerts, "全员离线")
		}
		if r.inGame() && !r.Paused && time.Since(changed) > 20*time.Minute {
			alerts = append(alerts, "20 分钟无进度")
		}
		out = append(out, object{"ID": r.ID, "Rev": r.Rev, "Code": r.Code, "Title": r.Title, "Host": r.Host, "Deputy": r.Deputy, "Owner": host, "Phase": r.Phase, "Live": r.inGame(), "Paused": r.Paused, "AdminPaused": r.AdminPaused, "PausedAt": r.PausedAt, "Game": r.Game, "Quest": r.Quest, "N": r.Config.N, "Seats": seats, "Occupied": r.seated(), "Watch": watch, "WatchEnabled": r.watchEnabled(), "Locked": r.Locked, "Online": online, "Active": active, "Changed": changed, "Created": r.CreatedAt, "Alerts": alerts})
	}
	return out, rows.Err()
}
