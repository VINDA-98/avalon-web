package main

import (
	"reflect"
	"slices"
	"testing"
)

func TestSpectatorBoundary(t *testing.T) {
	a := newApp(nil, "", "", "")
	r := sample()
	r.WatchEnabled = true
	r.Host = 1
	r.Members[0] = Member{Name: "房主", Session: "host", Tab: "tab", Ready: true}
	r.Members[1].Tab = "guest"
	r.rotate()
	r.Locked = true
	r.next("vote")
	r.Votes[3] = false
	issue := Command{Kind: "watchCode", Stage: r.Stage, Value: true}
	if r.watch("访客", "viewer", "tab", "") == nil || a.manage(&r, 2, issue, "guest", "") == nil || a.manage(&r, 1, issue, "wrong", "") == nil {
		t.Fatal("authorization required")
	}
	if a.manage(&r, 1, issue, "tab", "") == nil || r.watch("房主", "viewer", "tab", "u1") == nil {
		t.Fatal("legacy invitation or duplicate name")
	}
	if err := r.watch("访客", "viewer", "tab", "u1"); err != nil {
		t.Fatal(err)
	}
	if !ids(&r)["viewer"] || r.seat("viewer") != 0 {
		t.Fatal("invalid binding")
	}
	v := a.view(&r, 0, true)
	if !v.Spectating || v.Code != "" || v.Invite != "" || v.CanInherit || v.Done || v.Count != 1 || len(v.Members) != 8 {
		t.Fatal("invalid projection")
	}
	for i, m := range v.Members {
		if m.Role != r.Roles[i] || (m.Color == "红") != r.red(i+1) || a.project(&r, 1, "tab").Members[i].Role != "" || a.view(&r, 0, false).Members[i].Role != "" {
			t.Fatal("incorrect role access")
		}
	}
	if err := r.watch("第二位", "two", "tab", "u2"); err != nil {
		t.Fatal(err)
	}
	if r.watch("第三位", "three", "tab", "u3") == nil {
		t.Fatal("more than two")
	}
	before := a.project(&r, 1, "tab")
	for _, k := range []string{"watchMode", "start", "deal", "propose", "vote", "mission", "lady", "read", "early", "kill", "ready", "accept", "approve", "inherit", "watchCode", "removeSpectator", "pause", "pass", "close", "again", "swap", "rename", "config", "offer", "kick", "lock", "rotate", "abort", "deputy"} {
		c := Command{Kind: k, Stage: r.Stage, Value: true}
		if r.spectatorAction("viewer", "tab", c) == nil || a.manage(&r, 0, c, "tab", "") == nil {
			t.Fatalf("allowed %s", k)
		}
	}
	if !reflect.DeepEqual(before, a.project(&r, 1, "tab")) {
		t.Fatal("mutation")
	}
	if r.spectatorAction("viewer", "wrong", Command{Kind: "leave"}) == nil || r.spectatorAction("viewer", "tab", Command{Kind: "leave"}) != nil || !slices.Contains(r.Observed, "viewer") {
		t.Fatal("invalid leave")
	}
	if a.manage(&r, 1, Command{Kind: "removeSpectator", Name: "第二位", Stage: r.Stage}, "tab", "") != nil || len(r.Spectators) != 0 || ids(&r)["two"] {
		t.Fatal("removal failed")
	}
	if r.Stage != issue.Stage || len(r.Members) != 8 || !r.Members[0].Ready || len(r.Votes) != 1 {
		t.Fatal("observers affected play")
	}
}

func TestSpectatorRevocation(t *testing.T) {
	r := sample()
	r.WatchEnabled = true
	if r.watch("小夏", "a", "tab", "uid") != nil {
		t.Fatal("join")
	}
	r.blockSpectator(0)
	if !r.observed("b", "uid") || r.watch("新名", "b", "tab", "uid") == nil {
		t.Fatal("account not blocked")
	}
	if r.manageSpectators(Command{Kind: "allowSpectator", Seat: 1, Name: "小夏"}) != nil || r.watch("新名", "b", "tab", "uid") != nil || !r.observed("b", "uid") {
		t.Fatal("unblock must not grant a player seat")
	}
	r.blockSpectator(0)
	r.lobby()
	if r.watch("新名", "c", "tab", "uid") != nil {
		t.Fatal("block persisted to next game")
	}
}

func TestHostWatchMode(t *testing.T) {
	a := newApp(nil, "", "", "")
	r := sample()
	r.Host = 1
	r.Members[0].Tab = "host"
	r.Members[1].Tab = "friend"
	for _, phase := range []string{"lobby", "vote", "result"} {
		r.next(phase)
		cmd := Command{Kind: "watchMode", Stage: r.Stage, Value: true}
		issue := Command{Kind: "watchCode", Stage: r.Stage, Value: true}
		if a.manage(&r, 2, cmd, "friend", "") == nil || a.manage(&r, 1, cmd, "wrong", "") == nil || a.manage(&r, 1, issue, "host", "") == nil {
			t.Fatal("disabled or unauthorized", phase)
		}
		if a.manage(&r, 1, cmd, "host", "") != nil {
			t.Fatal("enable", phase)
		}
		for _, n := range []string{"guest1", "guest2"} {
			if r.watch(n, n, "watch", n) != nil {
				t.Fatal("join", phase)
			}
		}
		if len(a.project(&r, 2, "friend").Spectators) != 2 {
			t.Fatal("missing public roster")
		}
		cmd.Value = false
		if a.manage(&r, 1, cmd, "host", "") != nil || len(r.Spectators) != 0 || r.WatchEnabled || r.Stage != cmd.Stage {
			t.Fatal("close", phase)
		}
		if phase != "lobby" && !slices.Contains(r.Observed, "guest1") {
			t.Fatal("forgot previous observer")
		}
		cmd.Value = true
		if a.manage(&r, 1, cmd, "host", "") != nil {
			t.Fatal("reopen")
		}
		code := "u3"
		cmd.Value = false
		if a.manage(&r, 1, cmd, "host", "") != nil || r.watch("new", "new", "tab", code) == nil {
			t.Fatal("code survived shutdown")
		}
	}
}
