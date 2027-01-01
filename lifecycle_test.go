package main

import (
	"testing"
	"time"
)

func TestRematchPreservesOfflineAndReleasesVacated(t *testing.T) {
	for _, release := range []bool{false, true} {
		r := sample()
		r.Members = []Member{{Name: "left"}, {Name: "host", Session: "owner", Tab: "ctrl", Ready: true}, {Name: "offline", Session: "bound", Ready: true}, {Name: "also left"}, {Name: "deputy", Session: "d"}}
		r.Host = 2
		r.Deputy = 5
		r.Spectators = []Spectator{{Name: "observer", Session: "o"}}
		r.finish("蓝", "end")
		a := newApp(nil, "", "", "")
		v := a.view(&r, 2, true)
		if !v.Members[0].Left || v.Members[2].Left || a.view(&r, 3, true).Members[0].Left {
			t.Fatal("incorrect empty seat")
		}
		if err := a.manage(&r, 2, Command{Kind: "again", Stage: r.Stage, ReleaseLeft: release}, "ctrl", ""); err != nil {
			t.Fatal(err)
		}
		if !r.Locked || r.Phase != "lobby" || len(r.Roles) != 0 || len(r.Spectators) != 1 || r.seat("bound") == 0 || r.Host != r.seat("owner") || r.Deputy != r.seat("d") {
			t.Fatal("unsafe rematch")
		}
		if r.Host != 2 || r.seat("bound") != 3 || r.Deputy != 5 || len(r.Members) != 5 {
			t.Fatal("rematch renumbered seats")
		}
		if release != (r.seated() == 3) || r.has(1) == release || r.has(4) == release || r.join("guest", "new", "other") == nil {
			t.Fatal("unexpected vacancy")
		}
		for _, m := range r.Members {
			if m.Ready {
				t.Fatal("stale ready")
			}
		}
	}
}
func TestVacateOrRecoverExpiresOffer(t *testing.T) {
	for _, leave := range []bool{false, true} {
		r := sample()
		r.Host = 1
		r.Deputy = 2
		r.Offer = 2
		r.Members[0] = Member{Session: "owner", Tab: "a"}
		r.Members[1] = Member{Session: "old", Tab: "b"}
		a := newApp(nil, "", "", "")
		if leave {
			r.finish("蓝", "end")
			if err := a.manage(&r, 2, Command{Kind: "leave", Stage: r.Stage}, "b", ""); err != nil || r.Offer != 0 || r.Deputy != 0 {
				t.Fatal("vacated seat kept authority")
			}
		}
		u := account{ID: "owner2", device: "fresh"}
		c := Command{Kind: "switchDevice", Code: r.Code, Seat: 2, Key: a.transferProof(&r, u, "old", time.Now().Unix()+60)}
		err := a.switchDevice(&r, u, r.Members[1].Session, "c", c)
		if leave {
			if err == nil {
				t.Fatal("vacated seat must not be claimed")
			}
			continue
		}
		if err != nil {
			t.Fatal(err)
		}
		if r.Offer != 0 || r.NoticeRev == 0 || a.manage(&r, 2, Command{Kind: "accept", Stage: r.Stage}, "c", "") == nil {
			t.Fatal("expired offer accepted")
		}
	}
}
func TestFourCharacterPlayerName(t *testing.T) {
	for _, test := range []struct{ input, want string }{
		{"  月下骑士  ", "月下骑士"}, {"ABCD", "ABCD"}, {"ＡＢ１２", "AB12"}, {"12345", ""}, {"月下骑士长", ""}, {"风\u200b月", ""}, {"A😀BC", "A😀BC"},
	} {
		if got := cleanName(test.input); got != test.want {
			t.Errorf("cleanName(%q)=%q", test.input, got)
		}
	}
	if cleanLabel("四个字的房间", 12) == "" {
		t.Fatal("room title incorrectly capped")
	}
}
func TestLiveRoomClosure(t *testing.T) {
	a := newApp(nil, "", "", "")
	for _, phase := range []string{"deal", "propose", "vote", "mission", "lady", "read", "early", "kill"} {
		t.Run(phase, func(t *testing.T) {
			r := sample()
			r.Host, r.Code, r.Phase, r.Rev = 1, "ABCDEFGH", phase, 7
			r.Members[0].Tab, r.Members[1].Tab = "host", "guest"
			r.Spectators = []Spectator{{Session: "watcher"}}
			cmd := Command{Kind: "close", Code: "GH", Stage: r.Stage, Rev: r.Rev}
			deny := func(seat int, tab string, c Command) {
				t.Helper()
				if a.manage(&r, seat, c, tab, "") == nil || r.Phase != phase {
					t.Errorf("unexpected %s by seat %d on %s", c.Kind, seat, tab)
				}
			}
			deny(2, "guest", cmd)
			deny(1, "old-tab", cmd)
			bad := cmd
			bad.Kind = "leave"
			deny(1, "host", bad)
			deny(2, "guest", bad)
			bad = cmd
			bad.Rev--
			deny(1, "host", bad)
			bad = cmd
			bad.Stage--
			deny(1, "host", bad)
			bad = cmd
			bad.Code = "AB"
			deny(1, "host", bad)
			for _, paused := range []bool{false, true} {
				room := r
				room.Paused = paused
				if err := a.manage(&room, 1, cmd, "host", ""); err != nil {
					t.Fatal(err)
				}
				if room.Phase != "closed" || room.Winner != "" || room.Code != "" || len(room.Members)+len(room.Spectators)+len(room.Roles) != 0 {
					t.Fatal("room not cleared")
				}
			}
		})
	}
}

func TestHostAbortKeepsRoom(t *testing.T) {
	a := newApp(nil, "", "", "")
	for _, phase := range []string{"deal", "propose", "vote", "mission", "lady", "read", "early", "kill"} {
		t.Run(phase, func(t *testing.T) {
			r := sample()
			r.ID, r.Code, r.Invite, r.Hash = "room", "ABCDEFGH", "link", "hash"
			r.Host, r.Phase, r.Rev, r.Game = 1, phase, 5, 1
			r.Members[0] = Member{Session: "owner", Tab: "current", Ready: true}
			r.Members[1] = Member{Session: "other", Tab: "guest", Ready: true}
			r.WatchEnabled = true
			r.Spectators = []Spectator{{Session: "watcher"}}
			r.Votes = map[int]bool{1: true}
			cfg := r.Config
			cmd := Command{Kind: "abort", Rev: r.Rev, Stage: r.Stage}
			deny := func(seat int, tab string, c Command) {
				t.Helper()
				if a.manage(&r, seat, c, tab, "") == nil || r.Phase != phase {
					t.Fatal("unexpected abort", seat, tab)
				}
			}
			deny(2, "guest", cmd)
			deny(1, "old-tab", cmd)
			stale := cmd
			stale.Rev--
			deny(1, "current", stale)
			stale = cmd
			stale.Stage--
			deny(1, "current", stale)
			if err := a.manage(&r, 1, cmd, "current", ""); err != nil {
				t.Fatal(err)
			}
			if r.Phase != "lobby" || !r.Locked || r.Paused || r.Stage <= cmd.Stage || r.Winner != "" || r.NoticeRev != r.Rev+1 {
				t.Fatal("expected locked lobby without a result")
			}
			if r.ID != "room" || r.Code != "ABCDEFGH" || r.Invite != "link" || r.Hash != "hash" || r.Config != cfg || r.Host != 1 || r.Game != 1 {
				t.Fatal("room changed")
			}
			if len(r.Members) != 8 || r.Members[0].Session != "owner" || r.Members[1].Session != "other" || !r.WatchEnabled || len(r.Spectators) != 1 || r.Spectators[0].Session != "watcher" {
				t.Fatal("lost participants")
			}
			if r.Members[0].Ready || r.Members[1].Ready || len(r.Roles)+len(r.Plan)+len(r.Votes)+len(r.History)+len(r.Checks) != 0 {
				t.Fatal("private data or ready state survived")
			}
			for _, invalid := range []string{"lobby", "result"} {
				r.Phase = invalid
				cmd.Stage = r.Stage
				if a.manage(&r, 1, cmd, "current", "") == nil {
					t.Fatalf("accepted abort in %s", invalid)
				}
			}
		})
	}
}

func TestReservedHost(t *testing.T) {
	a := newApp(nil, "", "", "")
	r := sample()
	r.Host, r.Phase, r.Invite = 1, "lobby", "fixture"
	r.Members[0].Tab, r.Members[1].Tab = "host", "guest"
	run := func(kind string, n int) error {
		return a.manage(&r, n, Command{Kind: kind, Stage: r.Stage, Rev: r.Rev}, r.Members[n-1].Tab, "")
	}
	if run("park", 2) == nil || run("park", 1) != nil {
		t.Fatal("reservation owner")
	}
	v := a.project(&r, 1, "host")
	if !v.Parked || v.Invite != "" || a.project(&r, 2, "guest").Parked || run("lock", 1) == nil || run("ready", 2) != nil {
		t.Fatal("reserved permissions")
	}
	if run("return", 1) != nil || r.HostAway || a.project(&r, 1, "host").Invite == "" {
		t.Fatal("return")
	}
	r.Phase = "vote"
	if run("park", 1) == nil || run("abort", 2) == nil || run("pause", 2) == nil {
		t.Fatal("protected game")
	}
	if e := a.manage(&r, 1, Command{Kind: "pause", Value: true, Stage: r.Stage, Rev: r.Rev}, "host", ""); e != nil || run("abort", 1) != nil || !r.Locked || r.Phase != "lobby" {
		t.Fatal("paused abort", e)
	}
}

func TestDeviceSwitchKeepsIndependentVotes(t *testing.T) {
	a := newApp(nil, "", "", "test")
	r := sample()
	r.Host = 1
	r.next("vote")
	r.Members[1].Session = "old2"
	r.Members[2].Session = "old3"
	r.Votes[2] = false
	r.Votes[3] = true
	for _, test := range []struct {
		seat      int
		old, next string
	}{{2, "old2", "new2"}, {3, "old3", "new3"}} {
		u := account{ID: test.next, device: test.next}
		c := Command{Kind: "switchDevice", Seat: test.seat, Code: r.Code, Key: a.transferProof(&r, u, test.old, time.Now().Unix()+60)}
		if err := a.switchDevice(&r, u, test.old, "next", c); err != nil {
			t.Fatal(err)
		}
		if r.seat(test.old) != 0 || r.seat(test.next) != test.seat || !a.view(&r, test.seat, true).Done || r.Votes[test.seat] != (test.seat == 3) {
			t.Fatal("binding or ballot changed")
		}
		if a.switchDevice(&r, u, test.next, "next", c) == nil {
			t.Fatal("replayed transfer")
		}
	}
}
func TestDeviceSwitchScope(t *testing.T) {
	a := newApp(nil, "", "", "test")
	r := sample()
	r.Host = 1
	r.Members[0] = Member{Session: "original", Tab: "first", Ready: true}
	r.HostAway = true
	u := account{ID: "abc", device: "new"}
	cmd := Command{Seat: 1, Code: r.Code, Key: a.transferProof(&r, u, "original", time.Now().Unix()+60)}
	invalid := cmd
	invalid.Key = a.transferProof(&r, u, "original", time.Now().Unix()-1)
	if a.switchDevice(&r, u, "original", "next", invalid) == nil {
		t.Fatal("expired confirmation")
	}
	invalid = cmd
	invalid.Seat = 2
	if a.switchDevice(&r, u, "original", "next", invalid) == nil {
		t.Fatal("different seat")
	}
	for _, bad := range []account{{ID: "xyz", device: "new"}, {ID: "abc", device: "third"}} {
		if a.switchDevice(&r, bad, "original", "next", cmd) == nil {
			t.Fatal("wrong account or session")
		}
	}
	r.ObservedAccounts = []string{"abc"}
	if a.switchDevice(&r, u, "original", "next", cmd) == nil {
		t.Fatal("observer switched into a player")
	}
	r.ObservedAccounts = nil
	if a.switchDevice(&r, u, "original", "next", cmd) != nil || r.HostAway || !r.Members[0].Ready || r.seat("new") != r.Host {
		t.Fatal("host could not resume")
	}
	r.Spectators = []Spectator{{Session: "viewer", Account: "observer"}}
	observer := account{ID: "observer", device: "newViewer"}
	cmd = Command{Seat: 0, Code: r.Code, Key: a.transferProof(&r, observer, "viewer", time.Now().Unix()+60)}
	if a.switchDevice(&r, observer, "viewer", "next", cmd) != nil || r.spectator("newViewer") != 0 || r.seat("newViewer") != 0 || r.spectator("viewer") != -1 {
		t.Fatal("spectator binding")
	}
}
func TestReadyWhileFillingAndCancelBeforeDeal(t *testing.T) {
	a := newApp(nil, "", "", "test")
	r := Room{Config: sample().Config, Phase: "lobby", Host: 1}
	for i := 1; i <= 8; i++ {
		id := string(rune('a' + i))
		if err := r.join(id, id, "tab"); err != nil {
			t.Fatal(err)
		}
		a.touch(id)
		if err := a.manage(&r, i, Command{Kind: "ready", Stage: r.Stage, Value: true}, "tab", ""); err != nil {
			t.Fatal(err)
		}
	}
	for _, m := range r.Members {
		if !m.Ready {
			t.Fatal("new arrival cleared readiness")
		}
	}
	if err := a.manage(&r, 2, Command{Kind: "ready", Stage: r.Stage, Value: false}, "tab", ""); err != nil || a.project(&r, 1, "tab").Members[1].Ready {
		t.Fatal("cancel did not reach host")
	}
	if a.manage(&r, 1, Command{Kind: "start", Stage: r.Stage}, "tab", "") == nil {
		t.Fatal("start while unready")
	}
	if err := a.manage(&r, 1, Command{Kind: "swap", Seat: 2, Other: 3, Stage: r.Stage}, "tab", ""); err != nil {
		t.Fatal(err)
	}
	for _, m := range r.Members {
		if m.Ready {
			t.Fatal("swapped room still ready")
		}
	}
}
func TestObserverIdentityAndSpeakerStayInScope(t *testing.T) {
	a := newApp(nil, "", "", "")
	r := sample()
	r.Host = 1
	r.Spectators = []Spectator{{Session: "spectator", Account: "observer"}}
	r.removeSpectator(0)
	if !r.observed("other-session", "observer") || !r.observed("spectator", "") || r.observed("fresh", "player") {
		t.Fatal("observer scope")
	}
	r.Members[1].Tab = "second"
	if a.manage(&r, 2, Command{Kind: "speaker", Stage: r.Stage, Value: true}, "second", "") != nil || r.Speaker != 2 {
		t.Fatal("volunteer")
	}
	r.lobby()
	if r.observed("spectator", "observer") {
		t.Fatal("observer status carried into rematch")
	}
	if err := a.manage(&r, 1, Command{Kind: "swap", Stage: r.Stage, Seat: 2, Other: 3}, "", ""); err != nil || r.Speaker != 3 {
		t.Fatal("seat swap lost speaker")
	}
	r.remove(3)
	if r.Speaker != 0 {
		t.Fatal("speaker transferred to unrelated seat")
	}
}
func TestDeviceFailureDelay(t *testing.T) {
	a := newApp(nil, "", "", "")
	for n := 1; n <= 5; n++ {
		delay := a.backoff("first", true)
		if (n < 4 && delay != 0) || (n == 4 && delay != 1) || (n == 5 && delay != 2) {
			t.Fatalf("unexpected delay at %d", n)
		}
	}
	if a.backoff("other", false) != 0 {
		t.Fatal("shared device failures")
	}
}
