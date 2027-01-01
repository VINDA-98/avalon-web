package main

import (
	"testing"
	"time"
)

func TestSeatChoiceAndRoles(t *testing.T) {
	a := newApp(nil, "", "", "test")
	r := Room{Config: sample().Config, Host: 1, Phase: "lobby"}
	for _, id := range []string{"A", "B", "C"} {
		if err := r.join(id, id, "tab"); err != nil {
			t.Fatal(err)
		}
		a.touch(id)
		r.Members[r.seat(id)-1].Ready = true
	}
	r.Deputy = 2
	r.Speaker = 2
	before := r.Stage
	run := func(me int, kind string, n int) error {
		return a.manage(&r, me, Command{Kind: kind, Stage: r.Stage, Rev: r.Rev, Seat: n}, "tab", "")
	}
	for _, seat := range []int{-1, 0, 1, 2, 3, 9} {
		if run(2, "move", seat) == nil {
			t.Fatal("invalid move", seat)
		}
	}
	if run(2, "move", 8) != nil || r.seated() != 3 || r.seat("B") != 8 || r.has(2) || r.Speaker != 8 || r.Deputy != 8 || r.Members[7].Ready || !r.Members[0].Ready {
		t.Fatal("incorrect seat projection after move")
	}
	if a.manage(&r, 3, Command{Kind: "move", Stage: before, Seat: 8}, "tab", "") == nil || run(3, "move", 8) == nil {
		t.Fatal("stale target")
	}
	if run(1, "start", 0) == nil || run(1, "kick", 2) == nil || run(8, "kick", 1) == nil || run(1, "deputy", 2) == nil {
		t.Fatal("empty chair or privilege")
	}
	if run(1, "move", 7) != nil || r.Host != 7 || run(7, "kick", 3) != nil || r.seat("C") != 0 || r.seat("B") != 8 || r.seated() != 2 {
		t.Fatal("kick caused seat drift")
	}
	if a.manage(&r, 7, Command{Kind: "config", Config: Config{N: 5}, Stage: r.Stage}, "tab", "") == nil {
		t.Fatal("high seats truncated")
	}
	for _, id := range []string{"D", "E", "F", "G", "H", "I"} {
		if err := r.join(id, id, "tab"); err != nil {
			t.Fatal(err)
		}
		a.touch(id)
	}
	if r.seat("D") != 1 || r.seat("I") != 6 || r.Host != 7 || r.seated() != 8 || r.join("X", "X", "tab") == nil {
		t.Fatal("holes not refilled")
	}
	for i := range r.Members {
		r.Members[i].Ready = true
	}
	if run(1, "inviteSwap", 2) != nil || run(7, "start", 0) != nil || r.Phase != "deal" || len(r.SeatRequests) != 0 || run(1, "move", 2) == nil || run(2, "inviteSwap", 1) == nil || run(7, "kick", 3) == nil || run(7, "rename", 1) == nil {
		t.Fatal("deal must freeze seating")
	}
}
func TestMutualExchangeRequiresConsent(t *testing.T) {
	a := newApp(nil, "", "", "test")
	r := Room{Config: sample().Config, Host: 1, Phase: "lobby"}
	for _, id := range []string{"A", "B", "C"} {
		if err := r.join(id, id, "tab"); err != nil {
			t.Fatal(err)
		}
		a.touch(id)
	}
	send := func() error { return a.manage(&r, 2, Command{Kind: "inviteSwap", Seat: 1, Stage: r.Stage}, "tab", "") }
	reply := func(n int, id string, accept bool) error {
		return a.manage(&r, n, Command{Kind: "replySwap", Key: id, Value: accept, Stage: r.Stage}, "tab", "")
	}
	if send() != nil || send() == nil || a.view(&r, 0, true).SeatRequest != nil || a.view(&r, 3, true).SeatRequest != nil || a.view(&r, 2, false).SeatRequest != nil {
		t.Fatal("wrong audience")
	}
	q := r.requestFor(1)
	if q == nil || reply(2, q.ID, true) == nil || reply(3, q.ID, true) == nil || reply(1, "bad", true) == nil || reply(1, q.ID, false) != nil {
		t.Fatal("confirmation binding")
	}
	if send() != nil {
		t.Fatal("retry")
	}
	r.SeatRequests[0].Until = time.Now().Unix() - 1
	if reply(1, r.SeatRequests[0].ID, true) == nil || send() != nil {
		t.Fatal("expired request")
	}
	id := r.requestFor(1).ID
	if reply(2, id, false) != nil || send() != nil || reply(1, id, true) == nil {
		t.Fatal("replay")
	}
	id = r.requestFor(1).ID
	if reply(1, id, true) != nil || r.Host != 2 || r.seat("A") != 2 || r.seat("B") != 1 || reply(1, id, true) == nil {
		t.Fatal("swap self or double accept")
	}
}
