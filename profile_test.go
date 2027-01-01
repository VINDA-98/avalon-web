package main

import (
	"bytes"
	"encoding/json"
	"net/http/httptest"
	"sort"
	"testing"
)

func TestProfileAcrossDevicesAndConcurrentSeatClaims(t *testing.T) {
	f := newConsoleTest(t)
	type client struct{ raw, sid, tab string }
	login := func(id string) client {
		raw := token(32)
		sid := sign(f.pepper, "sid"+raw)
		f.exec("INSERT INTO sessions(sid,account) VALUES($1,$2)", sid, id)
		return client{raw, sid, token(16)}
	}
	send := func(u client, c Command) int {
		c.Op = token(16)
		buf, _ := json.Marshal(c)
		req := httptest.NewRequest("POST", "/api/v1/action", bytes.NewReader(buf))
		req.Header.Set("Origin", f.origin)
		req.Header.Set("X-CSRF", sign(f.pepper, "csrf"+u.sid))
		req.Header.Set("X-Tab", u.tab)
		req.Header.Set("Cookie", "avalon="+u.raw+"."+sign(f.pepper, "cookie"+u.raw))
		w := httptest.NewRecorder()
		f.api(w, req)
		return w.Code
	}
	f.exec("INSERT INTO accounts(id,handle,name,verifier,login_name,display_key) VALUES ('one','abc','北风','unused','ABC','北风'),('two','two','冬','unused','two','冬')")
	a, b, second := login("one"), login("two"), login("one")
	profile := func(n string, v int) Command { return Command{Kind: "profile", Name: n, Rev: v} }
	if send(a, profile("冬", 1)) != 409 || send(b, profile("ＡＢＣ", 1)) != 409 || send(a, profile("     ", 1)) != 400 || send(a, profile("夜色", 1)) != 200 || send(second, profile("新名", 1)) != 409 {
		t.Fatal("conflicting, invalid or stale nickname accepted")
	}
	u, err := f.account(f.ctx, second.sid, true, false)
	if err != nil || u.Name != "夜色" || u.Login != "ABC" || u.Version != 2 {
		t.Fatal("account profile did not sync")
	}
	r := Room{ID: token(16), Config: sample().Config, Phase: "lobby", Host: 1}
	r.rotate()
	if r.join(u.Name, a.sid, a.tab) != nil || r.join("冬", b.sid, b.tab) != nil {
		t.Fatal("fixture seats")
	}
	tx, err := f.db.Begin(f.ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(f.ctx)
	if err = save(f.ctx, tx, &r, map[string]bool{}, ""); err != nil {
		t.Fatal(err)
	}
	if err = tx.Commit(f.ctx); err != nil {
		t.Fatal(err)
	}
	if send(second, profile("星光", 2)) != 409 || send(a, Command{Kind: "rename", Name: "房内", Stage: r.Stage, Room: r.ID}) != 409 {
		t.Fatal("changed name while bound")
	}
	results := make(chan int, 2)
	for _, p := range []client{a, b} {
		go func() { results <- send(p, Command{Kind: "move", Stage: r.Stage, Seat: 8, Room: r.ID}) }()
	}
	statuses := []int{<-results, <-results}
	sort.Ints(statuses)
	after := f.load(r.ID)
	if statuses[0] != 200 || statuses[1] != 409 || after.seated() != 2 || after.seat(a.sid) == 0 || after.seat(b.sid) == 0 || !after.has(8) || after.Host != after.seat(a.sid) {
		t.Fatal("double assignment", statuses)
	}
	h, err := f.lobby(f.ctx, u)
	if err != nil || len(h.Rooms) != 1 || h.Rooms[0].Seats != 2 || h.Rooms[0].Owner != "夜色" || h.Rooms[0].MySeat != after.Host {
		t.Fatal("hall mapping")
	}
	rooms, err := f.consoleRooms(f.ctx, r.ID)
	if err != nil || len(rooms) != 1 || rooms[0]["Occupied"] != 2 || rooms[0]["Seats"].([]object)[7]["Name"] != after.Members[7].Name {
		t.Fatal("console indices")
	}
}
