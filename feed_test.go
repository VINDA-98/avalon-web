package main

import (
	"encoding/json"
	"slices"
	"strings"
	"testing"
)

func TestControllerProjection(t *testing.T) {
	a := newApp(nil, "", "", "")
	r := sample()
	r.ID = "table"
	r.Host = 1
	r.Phase = "deal"
	r.Members[0] = Member{Name: "A", Session: "private-session", Tab: "private-controller"}
	r.Members[1] = Member{Name: "B", Session: "other", Tab: "other-controller"}
	r.Hash = "private-hash"
	r.Invite = "private-invite"
	for _, pair := range [][2]string{{"other", "private-controller"}, {"", "private-controller"}, {"spectator", "other-controller"}, {"other", ""}} {
		if a.playerFrame(&r, pair[0], pair[1]) != nil {
			t.Fatal("unexpected control")
		}
	}
	frame := a.playerFrame(&r, "other", "other-controller")
	if frame == nil || frame.View.Me != 2 || !frame.View.Control || frame.View.Plan != nil || frame.View.Invite != "" {
		t.Fatal("projection")
	}
	b, _ := json.Marshal(frame)
	if strings.Contains(string(b), "private-") || strings.Contains(string(b), "other-controller") {
		t.Fatal("private data")
	}
	for _, m := range frame.View.Members {
		if m.Role != "" || m.Color != "" {
			t.Fatal("identity leaked")
		}
	}
	r.HostAway = true
	if a.playerFrame(&r, "private-session", "private-controller") != nil {
		t.Fatal("parked")
	}
}
func TestLatestAndDelivery(t *testing.T) {
	a := newApp(nil, "", "", "")
	r := Room{ID: "table", Members: []Member{{Session: "first", Tab: "tab"}, {Session: "second"}}, Phase: "deal", Rev: 9, Game: 2, Stage: 42}
	f := &roomFeed{room: r.ID, sid: "first", tab: "tab"}
	a.feeds = map[chan bool]*roomFeed{make(chan bool): f}
	f.offer(&r)
	stale := r
	stale.Rev--
	stale.Members = nil
	f.offer(&stale)
	a.acceptReceipt(f, dealReceipt{Game: 1, Stage: 42})
	if f.latest != &r || len(a.missing(&r)) != 2 {
		t.Fatal("stale update")
	}
	a.acceptReceipt(f, dealReceipt{Game: 2, Stage: 42})
	if !slices.Equal(a.missing(&r), []int{2}) || len(r.Votes) != 0 {
		t.Fatal("delivery changed play")
	}
	next := r
	next.Rev++
	next.Members = []Member{{Session: "first", Tab: "new-tab"}}
	f.offer(&next)
	f.offer(&r)
	if !f.invalid || f.latest != nil || len(a.missing(&r)) != 2 {
		t.Fatal("control revived")
	}
	g := &roomFeed{room: r.ID, sid: "first", tab: "tab"}
	g.offer(nil)
	g.offer(&r)
	if g.latest != nil {
		t.Fatal("admin revocation lost")
	}
}
