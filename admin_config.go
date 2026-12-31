package main

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/hkdf"
	"crypto/sha256"
	"errors"
	"net/url"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/pquerna/otp/totp"
)

type settings struct {
	Registration, Creation                                               bool
	Limit, Watchers, Recycle, Offline, Inherit, Hours, Minutes, Recovery int
}
type policies struct {
	settings
	Version        int64
	create, invite string
}
type consoleState struct {
	origin             string
	cipher             cipher.AEAD
	write              sync.Mutex
	options            atomic.Pointer[policies]
	requests, failures atomic.Uint64
}

func defaults() settings {
	return settings{true, true, 20, 2, 60, 45, 120, 24, 10, 120}
}

func (a *App) policy() policies {
	if p := a.admin.options.Load(); p != nil {
		return *p
	}
	return policies{settings: defaults(), create: a.key, invite: a.inviteHash}
}

func (s settings) valid() bool {
	return s.Limit >= 1 && s.Limit <= 100 && s.Watchers >= 0 && s.Watchers <= 2 && s.Recycle >= 5 && s.Recycle <= 1440 && s.Offline >= 40 && s.Offline <= 120 && s.Inherit >= s.Offline && s.Inherit <= 900 && s.Hours >= 1 && s.Hours <= 168 && s.Minutes >= 2 && s.Minutes <= 60 && s.Recovery >= 30 && s.Recovery <= 300
}

func (a *App) loadPolicy(ctx context.Context) error {
	p := policies{settings: defaults()}
	err := a.db.QueryRow(ctx, `SELECT $1::jsonb || options,version,create_hash,invite_hash,NOT value FROM system_config,settings WHERE name='pause'`, defaults()).Scan(&p.settings, &p.Version, &p.create, &p.invite, &p.Creation)
	if err != nil {
		return err
	}
	if !p.valid() {
		return errors.New("invalid settings")
	}
	if p.create == "" {
		p.create = a.key
	}
	if p.invite == "" {
		p.invite = a.inviteHash
	}
	a.admin.options.Store(&p)
	return nil
}

func (a *App) initConsole(ctx context.Context, verifier, otp string) error {
	origin := env("ADMIN_ORIGIN", "http://127.0.0.1:18082")
	u, e := url.Parse(origin)
	if e != nil || u.Host == "" || u.User != nil || origin != u.Scheme+"://"+u.Host || !(u.Scheme == "https" || u.Scheme == "http" && u.Hostname() == "127.0.0.1") {
		return errors.New("invalid console origin")
	}
	a.admin.origin = origin
	k, e := hkdf.Key(sha256.New, []byte(a.pepper), nil, "avalon/console/totp/v2", 32)
	if e != nil {
		return e
	}
	block, e := aes.NewCipher(k)
	if e != nil {
		return e
	}
	a.admin.cipher, e = cipher.NewGCMWithRandomNonce(block)
	if e != nil {
		return e
	}
	if _, e = totp.GenerateCode(otp, time.Now()); e != nil {
		return e
	}
	_, e = a.db.Exec(ctx, `INSERT INTO admin_accounts(login,role,verifier,otp) VALUES('admin','root',$1,$2) ON CONFLICT DO NOTHING`, verifier, a.sealOTP("admin", otp))
	if e != nil {
		return e
	}
	var sealed []byte
	if e = a.db.QueryRow(ctx, "SELECT otp FROM admin_accounts WHERE login='admin' AND enabled AND role='root'").Scan(&sealed); e != nil {
		return e
	}
	if _, e = a.admin.cipher.Open(nil, nil, sealed, []byte("admin")); e != nil {
		return e
	}
	return a.loadPolicy(ctx)
}

func (a *App) sealOTP(login, otp string) []byte {
	return a.admin.cipher.Seal(nil, nil, []byte(otp), []byte(login))
}

func (a *App) maintenance(ctx context.Context) {
	for _, stmt := range []string{
		`DELETE FROM close_notices WHERE expires<=now()`,
		`DELETE FROM admin_sessions WHERE expires<=now()`,
		`DELETE FROM admin_audit_logs WHERE created<now()-interval '30 days'`,
		`DELETE FROM room_close_logs WHERE created<now()-interval '30 days'`,
		`DELETE FROM announcements WHERE ends<now()-interval '30 days'`,
		`DELETE FROM online_samples WHERE at<now()-interval '8 days'`,
		`INSERT INTO online_samples SELECT date_trunc('minute',now()),count(DISTINCT account) FROM sessions WHERE revoked_at IS NULL AND expires>now() AND seen>now()-interval '50 seconds' ON CONFLICT DO NOTHING`,
	} {
		if _, err := a.db.Exec(ctx, stmt); err != nil {
			a.admin.failures.Add(1)
			return
		}
	}
}

func logClose(ctx context.Context, tx pgx.Tx, r *Room, kind string) error {
	_, e := tx.Exec(ctx, `INSERT INTO room_close_logs(room,code,kind,seats,watchers) VALUES($1,$2,$3,$4,$5)`, r.ID, r.Code, kind, len(r.Members), len(r.Spectators))
	return e
}

func (a *App) recycle(ctx context.Context, r Room) {
	tx, e := a.db.Begin(ctx)
	if e != nil {
		return
	}
	defer tx.Rollback(ctx)
	tag, e := tx.Exec(ctx, `DELETE FROM rooms WHERE id=$1 AND (doc->>'Rev')::bigint=$2`, r.ID, r.Rev)
	if e != nil || tag.RowsAffected() != 1 || logClose(ctx, tx, &r, "idle") != nil || tx.Commit(ctx) != nil {
		return
	}
	a.broadcast(ids(&r))
}

// Serialize changes to registration and room secrets with operations that
// just verified those secrets outside their transaction.
func (p policies) lockVersion(ctx context.Context, tx pgx.Tx) error {
	var v int64
	if e := tx.QueryRow(ctx, "SELECT version FROM system_config WHERE id=1 FOR SHARE").Scan(&v); e != nil {
		return e
	}
	if v != p.Version {
		return stale
	}
	return nil
}

func (a *App) systemChange(ctx context.Context, tx pgx.Tx, action string, c mutation, hashed string, cfg *policies) error {
	switch action {
	case "system/config", "system/invite", "system/create":
		if action == "system/config" {
			if !c.Options.valid() {
				return invalid("配置范围无效，请检查时间和容量")
			}
			cfg.settings = c.Options
		} else {
			if hashed == "" || validHash(c.Secret, cfg.create) || validHash(c.Secret, cfg.invite) {
				return invalid("请使用独立的新口令")
			}
			if action == "system/create" {
				cfg.create = hashed
			} else {
				cfg.invite = hashed
			}
		}
		if _, e := tx.Exec(ctx, "SELECT pg_advisory_xact_lock(5173341221)"); e != nil {
			return e
		}
		tag, e := tx.Exec(ctx, `UPDATE system_config SET version=version+1,options=$1,create_hash=CASE WHEN $5='system/create' THEN $2 ELSE create_hash END,invite_hash=CASE WHEN $5='system/invite' THEN $3 ELSE invite_hash END WHERE version=$4`, cfg.settings, cfg.create, cfg.invite, c.Rev, action)
		if e != nil {
			return e
		}
		if tag.RowsAffected() != 1 {
			return stale
		}
		cfg.Version++
		_, e = tx.Exec(ctx, "UPDATE settings SET value=$1 WHERE name='pause'", !cfg.Creation)
		return e
	case "announcements/save":
		msg := strings.TrimSpace(c.Text)
		if len([]rune(msg)) < 1 || len([]rune(msg)) > 240 || c.End <= c.Start || c.End <= time.Now().Unix() || c.Scope != "all" && c.Scope != "hall" && c.Scope != "room" {
			return invalid("请检查公告内容、范围及起止时间")
		}
		if c.Scope == "room" {
			if e := tx.QueryRow(ctx, "SELECT id FROM rooms WHERE code=$1", c.Code).Scan(&c.Room); e != nil {
				return invalid("目标房间已失效")
			}
		} else {
			c.Room = ""
		}
		if c.ID == "" {
			_, e := tx.Exec(ctx, `INSERT INTO announcements(id,message,scope,room,pinned,starts,ends) VALUES($1,$2,$3,$4,$5,to_timestamp($6),to_timestamp($7))`, token(18), msg, c.Scope, c.Room, c.Value, c.Start, c.End)
			return e
		}
		tag, e := tx.Exec(ctx, `UPDATE announcements SET message=$1,scope=$2,room=$3,pinned=$4,starts=to_timestamp($5),ends=to_timestamp($6),version=version+1,enabled=true WHERE id=$7 AND version=$8`, msg, c.Scope, c.Room, c.Value, c.Start, c.End, c.ID, c.Rev)
		if e != nil {
			return e
		}
		if tag.RowsAffected() == 0 {
			return stale
		}
		return nil
	case "announcements/remove":
		tag, e := tx.Exec(ctx, "UPDATE announcements SET enabled=false,version=version+1 WHERE id=$1 AND version=$2", c.ID, c.Rev)
		if e != nil {
			return e
		}
		if tag.RowsAffected() == 0 {
			return stale
		}
		return nil
	}
	return invalid("未知设置")
}
