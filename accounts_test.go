package main

import (
	"context"
	"encoding/json"
	"errors"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"os"
	"strings"
	"testing"
	"time"
)

func TestRollingSessionAndPublicHall(t *testing.T) {
	socket := os.Getenv("AVALON_TEST_SOCKET")
	if socket == "" {
		t.Skip("requires isolated local test DB socket")
	}
	ctx := context.Background()
	db, err := pgxpool.New(ctx, "user=postgres dbname=postgres host="+socket+" port=55439 sslmode=disable")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	app := newApp(db, "", "", token(32))
	accountID, sid, other := token(16), token(32), token(32)
	name := shortCode()[:4]
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := db.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec("INSERT INTO accounts(id,handle,name,verifier) VALUES($1,$1,$2,'unused')", accountID, name)
	defer db.Exec(ctx, "DELETE FROM accounts WHERE id=$1", accountID)
	exec("INSERT INTO sessions(sid,account,expires) VALUES($1,$2,now()+interval '2 hours'),($3,$2,now()+interval '2 hours')", sid, accountID, other)
	u, err := app.account(ctx, sid, true, false)
	if err != nil || u.Until > time.Now().Add(3*time.Hour).Unix() {
		t.Fatal("poll extended session", err)
	}
	u, err = app.account(ctx, sid, true, true)
	if err != nil || u.Until < time.Now().Add(23*time.Hour).Unix() {
		t.Fatal("foreground did not renew", err)
	}
	r := sample()
	r.ID = token(18)
	r.Host = 1
	r.rotate()
	r.Members[0].Session = sid
	r.Members[0].Name = name
	r.Members = r.Members[:1]
	r.Roles = []string{merlin}
	r.Hash = token(20)
	r.Phase = "vote"
	r.Paused = true
	tx, err := db.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	if err = save(ctx, tx, &r, map[string]bool{}, ""); err != nil {
		t.Fatal(err)
	}
	if err = tx.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	defer db.Exec(ctx, "DELETE FROM rooms WHERE id=$1", r.ID)
	h, err := app.lobby(ctx, u)
	if err != nil {
		t.Fatal(err)
	}
	n := 0
	for _, p := range h.People {
		if p.Name == name {
			n++
			if p.Status != "游戏中" {
				t.Fatal(p.Status)
			}
		}
	}
	if n != 1 {
		t.Fatal("presence not deduplicated", n)
	}
	b, _ := json.Marshal(h)
	for _, key := range []string{sid, accountID, r.Invite, r.Hash, "Roles", "Members", "Votes", "WatchCode", "Holders", "History"} {
		if strings.Contains(string(b), key) {
			t.Fatal("unexpected private hall data")
		}
	}
	expire := func() { exec("UPDATE sessions SET expires=now()-interval '26 hours' WHERE account=$1", accountID) }
	expire()
	if _, e := app.account(ctx, other, true, true); !errors.Is(e, pgx.ErrNoRows) {
		t.Fatal("unbound browser restored")
	}
	if _, e := app.account(ctx, sid, true, true); e != nil {
		t.Fatal("active seat expired", e)
	}
	expire()
	exec("UPDATE rooms SET doc=jsonb_set(doc,'{Phase}','\"result\"') WHERE id=$1", r.ID)
	if _, e := app.account(ctx, sid, true, true); !errors.Is(e, pgx.ErrNoRows) {
		t.Fatal("expired postgame session renewed")
	}
}
