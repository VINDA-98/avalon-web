package main

import (
	"encoding/json"
	"slices"
	"strings"
	"testing"
	"time"
)

func sample() Room {
	r := Room{Config: Config{N: 8, First: 1, Early: true, Twins: true, Lady: true, Morgana: true, Percy: true, Assassin: true}, Members: make([]Member, 8), Roles: []string{merlin, percy, blueL, knight, knight, killer, redL, witch}, Plan: []bool{false, false, true, false, false}, Leader: 1, Lady: 8, Holders: []int{8}}
	r.begin()
	return r
}
func do(t *testing.T, r *Room, i int, c Command) {
	t.Helper()
	c.Stage = r.Stage
	if e := r.play(i, c); e != nil {
		t.Fatalf("%s %d %v", c.Kind, i, e)
	}
}
func prop(t *testing.T, r *Room, team, yes string, fail int) {
	t.Helper()
	ns := []int{}
	for _, c := range team {
		ns = append(ns, int(c-'0'))
	}
	do(t, r, r.Leader, Command{Kind: "propose", Team: ns})
	for i := 1; i <= 8; i++ {
		do(t, r, i, Command{Kind: "vote", Value: strings.ContainsRune(yes, rune('0'+i))})
	}
	if r.Phase == "mission" {
		for _, i := range ns {
			do(t, r, i, Command{Kind: "mission", Value: i != fail})
		}
	}
}
func untilEarly(t *testing.T, r *Room) {
	prop(t, r, "134", "123458", 0)
	prop(t, r, "2457", "245678", 7)
	do(t, r, 8, Command{Kind: "lady", Seat: 7})
	do(t, r, 8, Command{Kind: "read"})
	if r.Phase != "early" || !r.Checks[0].Red {
		t.Fatal("wrong order")
	}
}
func TestFullTable(t *testing.T) {
	r := sample()
	untilEarly(t, &r)
	for i := 1; i <= 8; i++ {
		do(t, &r, i, Command{Kind: "early"})
	}
	if r.red(7) || !r.red(3) || r.canSucceed(3) || r.canFail(7) || !r.private(8).Checks[0].Red {
		t.Fatal("change")
	}
	prop(t, &r, "1347", "1347", 0)
	if r.Leader != 4 || r.Rejected != 1 || !r.Flipped {
		t.Fatal("tie")
	}
	prop(t, &r, "2347", "23457", 3)
	do(t, &r, 7, Command{Kind: "lady", Seat: 3})
	do(t, &r, 7, Command{Kind: "read"})
	prop(t, &r, "12357", "12357", 3)
	if r.Blue != 2 || r.Red != 2 {
		t.Fatal("quest four")
	}
	do(t, &r, 3, Command{Kind: "lady", Seat: 1})
	do(t, &r, 3, Command{Kind: "read"})
	prop(t, &r, "12456", "368", 0)
	prop(t, &r, "12457", "124578", 0)
	if r.Phase != "kill" || len(r.History) != 7 || len(r.Checks) != 3 {
		t.Fatal("end")
	}
	do(t, &r, 6, Command{Kind: "kill", Seat: 2})
	if r.Winner != "蓝" {
		t.Fatal("winner")
	}
}
func TestEarly(t *testing.T) {
	for _, k := range []int{6, 8} {
		for _, target := range []int{1, 2, 7} {
			r := sample()
			if k == 8 {
				r.Roles[5] = minion
			}
			untilEarly(t, &r)
			if e := r.play(2, Command{Kind: "early", Stage: r.Stage, Value: true}); e == nil {
				t.Fatal("wrong actor")
			}
			do(t, &r, k, Command{Kind: "early", Value: true})
			cmd := Command{Kind: "kill", Seat: target, Stage: r.Stage}
			do(t, &r, k, cmd)
			if (r.Winner == "红") != (target == 1) || r.Phase != "result" || r.play(k, cmd) == nil || len(r.History) != 2 || r.Flipped {
				t.Fatal("repeated or delayed kill")
			}
		}
	}
}
func TestConfigs(t *testing.T) {
	count := 0
	for n := 5; n <= 10; n++ {
		for m := 0; m < 8; m++ {
			c := Config{N: n, Early: m&1 != 0, Lady: m&2 != 0, Twins: m&4 != 0, Percy: true, Assassin: true, Morgana: true}
			deck, e := c.deck()
			if e != nil {
				if n >= 7 || m < 2 {
					t.Fatal(e)
				}
				continue
			}
			count++
			if len(deck) != n || !slices.Contains(deck, killer) {
				t.Fatal("deck")
			}
		}
	}
	if count != 36 {
		t.Fatal(count)
	}
}
func TestBallots(t *testing.T) {
	r := sample()
	for i := 0; i < 5; i++ {
		prop(t, &r, "134", "1", 0)
	}
	if r.Winner != "红" || r.Red != 0 {
		t.Fatal("rejections")
	}
	r = sample()
	do(t, &r, 1, Command{Kind: "propose", Team: []int{1, 2, 7}})
	for i := 1; i <= 8; i++ {
		do(t, &r, i, Command{Kind: "vote", Value: true})
	}
	for _, i := range []int{1, 7, 3} {
		if r.play(i, Command{Kind: "mission", Stage: r.Stage, Value: i != 1}) == nil {
			t.Fatal("illegal card")
		}
	}
	do(t, &r, 7, Command{Kind: "mission"})
	a := &App{}
	b, _ := json.Marshal(a.project(&r, 1, ""))
	for _, s := range []string{"Votes", "Hash", "Session", "Hints", "Checks", "Fail\":", "Secret", "\"Role\""} {
		if strings.Contains(string(b), s) {
			t.Fatal("private field " + s)
		}
	}
	if len(r.private(1).Hints) != 3 || len(r.private(7).Hints) > 0 {
		t.Fatal("visibility")
	}
}

func TestPrivateRecognitionDoesNotFollowBladeOrCurrentColour(t *testing.T) {
	r := sample()
	for _, flipped := range []bool{false, true} {
		r.Flipped = flipped
		for seat, want := range map[int][]Hint{
			1: {{6, "初始红方"}, {7, "初始红方"}, {8, "初始红方"}},
			2: {{1, "梅林候选"}, {8, "梅林候选"}},
			3: nil, 4: nil, 5: nil, 7: nil,
			6: {{7, "初始红兰"}, {8, witch}},
			8: {{6, "初始队友"}, {7, "初始红兰"}},
		} {
			if got := r.private(seat).Hints; !slices.Equal(got, want) {
				t.Fatalf("seat %d flipped=%v: %v", seat, flipped, got)
			}
		}
	}
	r.Roles[2], r.Roles[6] = hidden, loner
	if !slices.Equal(r.private(6).Hints, []Hint{{3, "初始队友"}, {8, witch}}) || len(r.private(7).Hints) != 0 {
		t.Fatal("hidden roles must not be named")
	}
	r.Roles[5] = knight
	if s := r.private(8); !s.Assassin || !slices.Equal(s.Hints, []Hint{{3, "初始队友"}}) {
		t.Fatal("holding the blade must not confer extra vision")
	}
}

func TestAbsentSeatOnlyShowsPresenceOfTeamBallot(t *testing.T) {
	r := sample()
	a := &App{seen: map[string]time.Time{}}
	r.Members[0].Session = "away"
	for _, phase := range []string{"deal", "vote", "mission", "early"} {
		r.next(phase)
		if a.view(&r, 2, true).Members[0].BallotCast {
			t.Fatal("no submission yet")
		}
		for _, vote := range []bool{true, false} {
			r.Votes[1] = vote
			for _, me := range []int{0, 2} {
				if a.view(&r, me, true).Members[0].BallotCast != (phase == "vote") {
					t.Fatalf("unexpected submission indicator in %s", phase)
				}
			}
		}
	}
	r.Phase = "vote"
	a.touch("away")
	if a.view(&r, 2, true).Members[0].BallotCast {
		t.Fatal("clear the indicator on reconnect")
	}
}

func TestPendingConfirmationsAreStageScoped(t *testing.T) {
	a := &App{}
	r := sample()
	r.Host = 1
	r.Members[0].Session = "player"
	r.Members[0].Tab = "controlling-tab"
	for _, phase := range []string{"deal", "early"} {
		r.next(phase)
		// A private read is not an acknowledgement. Both confirmation
		// stages must start over, independent of lobby readiness.
		r.Members[5].Ready = true
		_ = r.private(6)
		full := a.project(&r, 1, r.Members[0].Tab)
		if !slices.Equal(full.PendingConfirmations, []int{1, 2, 3, 4, 5, 6, 7, 8}) {
			t.Fatal("incorrect initial roster", full.PendingConfirmations)
		}
		for _, seat := range []int{8, 3, 1, 5, 7, 2} {
			do(t, &r, seat, Command{Kind: phase})
		}
		want := []int{4, 6}
		frame := a.playerFrame(&r, r.Members[0].Session, r.Members[0].Tab)
		if frame == nil || !slices.Equal(frame.View.PendingConfirmations, want) {
			t.Fatal("missing player update")
		}
		for _, me := range []int{0, 1, 4, 6} {
			v := a.view(&r, me, true)
			if v.Count != 6 || !slices.Equal(v.PendingConfirmations, want) || v.Done != (me == 1) {
				t.Fatalf("%s wrong progress for seat %d", phase, me)
			}
			if me != 0 && (v.Assailant != 0 || v.Members[5].Role != "" || v.Members[5].Color != "") {
				t.Fatal("public confirmation leaked private information")
			}
		}
		do(t, &r, 6, Command{Kind: phase})
		if !slices.Equal(a.view(&r, 1, true).PendingConfirmations, []int{4}) {
			t.Fatal("did not remove confirmed seat")
		}
		do(t, &r, 4, Command{Kind: phase})
		if r.Phase != "propose" || len(a.view(&r, 1, true).PendingConfirmations) > 0 {
			t.Fatal("stale pending list after last confirmation")
		}
	}
	r.next("early")
	do(t, &r, 6, Command{Kind: "early", Value: true})
	if r.Phase != "kill" || len(a.view(&r, 1, true).PendingConfirmations) > 0 {
		t.Fatal("early assassination must immediately end confirmation")
	}
	for _, phase := range []string{"lobby", "vote", "mission", "lady", "read", "result"} {
		r.next(phase)
		r.Checks = []Reading{{From: 1, To: 2}}
		r.Votes[1] = false
		b, err := json.Marshal(a.view(&r, 2, true))
		if err != nil || strings.Contains(string(b), "PendingConfirmations") {
			t.Fatalf("unexpected public roster during %s", phase)
		}
	}
}
