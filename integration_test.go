package main

import (
	"bytes"
	"context"
	"encoding/json"
	"github.com/jackc/pgx/v5/pgxpool"
	"net/http/httptest"
	"os"
	"sync"
	"testing"
)

func TestLastBallotRetry(t *testing.T) {
	dsn := os.Getenv("AVALON_TEST_SOCKET")
	if dsn == "" {
		t.Skip("requires isolated local test DB socket")
	}
	ctx := context.Background()
	db, e := pgxpool.New(ctx, "user=postgres dbname=postgres host="+dsn+" port=55439 sslmode=disable")
	if e != nil {
		t.Fatal(e)
	}
	defer db.Close()
	app := newApp(db, "http://127.0.0.1:5197", "unused", token(32))
	raw := token(32)
	sid := sign(app.pepper, "sid"+raw)
	uid := token(16)
	if _, err := db.Exec(ctx, "INSERT INTO accounts(id,name,handle,verifier) VALUES($1,$1,$1,'unused')", uid); err != nil {
		t.Fatal(err)
	}
	defer db.Exec(ctx, "DELETE FROM accounts WHERE id=$1", uid)
	if _, err := db.Exec(ctx, "INSERT INTO sessions(sid,account) VALUES($1,$2)", sid, uid); err != nil {
		t.Fatal(err)
	}
	tab := token(14)
	r := sample()
	r.ID = token(18)
	r.rotate()
	r.Members[7].Session = sid
	r.Members[7].Tab = tab
	do(t, &r, 1, Command{Kind: "propose", Team: []int{1, 2, 3}})
	for i := 1; i <= 7; i++ {
		do(t, &r, i, Command{Kind: "vote", Value: true})
	}
	tx, e := db.Begin(ctx)
	if e != nil {
		t.Fatal(e)
	}
	if e = save(ctx, tx, &r, map[string]bool{}, ""); e != nil {
		t.Fatal(e)
	}
	if e = tx.Commit(ctx); e != nil {
		t.Fatal(e)
	}
	defer db.Exec(ctx, "DELETE FROM rooms WHERE id=$1", r.ID)
	cmd := Command{Op: token(20), Kind: "vote", Value: false, Room: r.ID, Stage: r.Stage}
	post := func(body Command, tab string) int {
		payload, _ := json.Marshal(body)
		q := httptest.NewRequest("POST", "/api/v1/action", bytes.NewReader(payload))
		w := httptest.NewRecorder()
		q.Header.Set("Cookie", "avalon="+raw+"."+sign(app.pepper, "cookie"+raw))
		q.Header.Set("X-Tab", tab)
		q.Header.Set("X-CSRF", sign(app.pepper, "csrf"+sid))
		q.Header.Set("Origin", app.origin)
		app.api(w, q)
		return w.Code
	}
	if post(cmd, token(20)) != 409 {
		t.Fatal("other tab voted")
	}
	var wg sync.WaitGroup
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if code := post(cmd, tab); code != 200 {
				t.Errorf("retry: %d", code)
			}
		}()
	}
	wg.Wait()
	cmd.Op = token(20)
	if post(cmd, tab) != 409 {
		t.Fatal("stale command accepted")
	}
	var final Room
	if e = db.QueryRow(ctx, "SELECT doc FROM rooms WHERE id=$1", r.ID).Scan(&final); e != nil {
		t.Fatal(e)
	}
	if len(final.History) != 1 || len(final.History[0].No) != 1 || final.Phase != "mission" || final.Rev != 2 {
		t.Fatal("duplicate final ballot")
	}
}
