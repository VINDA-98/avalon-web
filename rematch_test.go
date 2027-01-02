package main

import (
	"encoding/json"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"
)

func rematchTable(t *testing.T) (*App, Room, Command) {
	t.Helper()
	a := &App{seen: map[string]time.Time{}}
	r := sample()
	r.Game, r.Host, r.Deputy, r.Speaker = 4, 1, 2, 4
	r.Title, r.ID, r.Code, r.Invite, r.Hash = "圆桌", "demo", "code", "invite", "hash"
	r.Config.Hunt = "continuous"
	r.Config.RoleVariety = true
	r.WatchEnabled = true
	r.Spectators = []Spectator{{Name: "旁观"}}
	for i := range r.Members {
		name := strconv.Itoa(i + 1)
		r.Members[i] = Member{Name: name, Session: name, Tab: name, NextReady: i != 0}
		a.touch(name)
	}
	untilEarly(t, &r)
	r.EarlyUsed = true
	r.Attempts = []int{2}
	r.finish("蓝", "测试")
	game := r.Game
	return a, r, Command{Kind: "rematch", Stage: r.Stage, Game: &game, Rev: r.Rev}
}

func TestRematchGuards(t *testing.T) {
	for _, scenario := range []string{"guest", "cancel", "away", "left", "vacant", "missing", "park", "paused", "admin", "staleGame", "noGame", "oldTab", "staleStage", "oldRevision", "transfer", "wrongPhase"} {
		t.Run(scenario, func(t *testing.T) {
			a, r, c := rematchTable(t)
			me, tab := 1, "1"
			switch scenario {
			case "guest":
				me, tab = 2, "2"
			case "cancel":
				r.Members[1].NextReady = false
			case "away":
				delete(a.seen, "2")
			case "left":
				r.vacate(2)
			case "vacant":
				r.Members[2].Vacant = true
			case "missing":
				r.Members = r.Members[:7]
			case "park":
				r.HostAway = true
			case "paused":
				r.Paused = true
			case "admin":
				r.AdminPaused = true
			case "staleGame":
				(*c.Game)--
			case "noGame":
				c.Game = nil
			case "oldTab":
				tab = "old"
			case "staleStage":
				c.Stage--
			case "oldRevision":
				c.Rev--
			case "transfer":
				r.transfer(2)
			case "wrongPhase":
				r.Phase = "kill"
			}
			before, _ := json.Marshal(r)
			if a.manage(&r, me, c, tab, "") == nil {
				t.Fatal("unauthorized redeal")
			}
			after, _ := json.Marshal(r)
			if string(after) != string(before) {
				t.Fatal("rejected action changed the round")
			}
		})
	}
}

func TestRematchPreservesTableOnly(t *testing.T) {
	a, r, c := rematchTable(t)
	for _, v := range []bool{false, true, true} {
		if err := a.manage(&r, 3, Command{Kind: "nextReady", Stage: r.Stage, Value: v}, "3", ""); err != nil || r.Members[2].NextReady != v || r.Phase != "result" || len(r.History) != 2 || len(r.private(8).Checks) != 1 {
			t.Fatal("ready lost review")
		}
	}
	r.transfer(2)
	if r.Members[1].NextReady || a.manage(&r, 2, c, "2", "") == nil {
		t.Fatal("former owner must opt in")
	}
	r.Members[0].NextReady = true
	cfg := r.Config
	delete(a.seen, "8")
	if a.manage(&r, 2, c, "2", "") == nil {
		t.Fatal("offline ready seat")
	}
	a.touch("8")
	if err := a.manage(&r, 2, c, "2", ""); err != nil {
		t.Fatal(err)
	}
	if r.Game != 5 || r.Stage != c.Stage+2 || r.Phase != "deal" || r.Config != cfg || r.ID != "demo" || r.Title != "圆桌" || r.Code != "code" || r.Hash != "hash" || r.Invite != "invite" || r.Host != 2 || r.Speaker != 4 || len(r.Spectators) != 1 || !r.WatchEnabled || !r.Locked {
		t.Fatal("room not preserved")
	}
	if len(r.Roles) != 8 || len(r.History)+len(r.Votes)+len(r.Checks)+len(r.Attempts)+r.Blue+r.Red+r.Quest != 0 || r.EarlyUsed || r.Winner != "" || len(r.Holders) != 1 {
		t.Fatal("round leaked")
	}
	for i, m := range r.Members {
		if m.Ready || m.NextReady || m.Session != strconv.Itoa(i+1) || len(r.private(i+1).Checks) > 0 {
			t.Fatal("seat leaked")
		}
	}
	if a.manage(&r, 2, c, "2", "") == nil || r.Game != 5 {
		t.Fatal("duplicate deal")
	}
}

func TestResultAdjustment(t *testing.T) {
	a, r, c := rematchTable(t)
	r.vacate(7)
	delete(a.seen, "3")
	v := a.view(&r, 1, true)
	if slices.Contains(v.NextSeats, 7) || !slices.Contains(v.NextSeats, 3) || v.Members[2].Online || !v.Members[2].NextReady {
		t.Fatal("away vs departed")
	}
	c.Kind, c.ReleaseLeft = "again", true
	if err := a.manage(&r, 1, c, "1", ""); err != nil || r.Phase != "lobby" || r.seated() != 7 || !r.Members[6].Vacant || !r.Members[2].Ready || r.Members[2].Session != "3" || r.Members[2].NextReady {
		t.Fatal("adjustment lost seats or preparation", err)
	}
}

func TestReadingScopeThroughResult(t *testing.T) {
	a, r, _ := rematchTable(t)
	r.Flipped = true
	if r.red(7) {
		t.Fatal("fixture should have converted")
	}
	for i := 0; i <= 8; i++ {
		v, _ := json.Marshal(a.view(&r, i, true))
		if strings.Contains(string(v), "Checks") {
			t.Fatal("public reading")
		}
		if i == 0 {
			continue
		}
		checks := r.private(i).Checks
		if i == 8 {
			if !slices.Equal(checks, []Reading{{Quest: 2, From: 8, To: 7, Red: true}}) {
				t.Fatal("changed historical side")
			}
		} else if len(checks) != 0 {
			t.Fatal("received another player's reading")
		}
	}
}

func TestReviewDuringLineupChanges(t *testing.T) {
	a, r, c := rematchTable(t)
	r.Quest = 3
	r.Flipped = true
	c.Unlock = true
	r.vacate(7)
	c.Kind, c.ReleaseLeft = "again", true
	if err := a.manage(&r, 1, c, "1", ""); err != nil {
		t.Fatal(err)
	}
	check := r.Members[7].LastCheck
	if check == nil || check.Name != "7" || !check.Swapped || !check.Red || check.Quest != 2 {
		t.Fatal("lost original target or side")
	}
	if a.view(&r, 1, true).CanReview || a.view(&r, 0, true).CanReview || a.view(&r, 8, false).CanReview || !a.view(&r, 8, true).CanReview {
		t.Fatal("wrong audience")
	}
	r.exchange(8, 2, false)
	if r.Members[1].LastCheck != check || r.Members[7].LastCheck != nil {
		t.Fatal("snapshot attached to chair")
	}
	if err := r.join("新人", "x", "new"); err != nil {
		t.Fatal(err)
	}
	if a.view(&r, 7, true).CanReview {
		t.Fatal("new seat received memory")
	}
	if err := r.deal(); err != nil || r.Members[1].LastCheck != nil {
		t.Fatal("snapshot retained after redeal")
	}
}
