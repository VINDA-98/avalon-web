package main

import (
	"encoding/json"
	"reflect"
	"slices"
	"testing"
)

func TestAllLineupsAndHunts(t *testing.T) {
	t.Run("classicShuffle", func(t *testing.T) { checkLineupsAndHunts(t, false) })
	t.Run("enhancedShuffle", func(t *testing.T) { checkLineupsAndHunts(t, true) })
}

func checkLineupsAndHunts(t *testing.T, enhanced bool) {
	profiles := map[[4]int]bool{}
	games := 0
	for n := 5; n <= 10; n++ {
		for mask := 0; mask < 256; mask++ {
			c := Config{N: n, First: 1, Twins: mask&1 != 0, Lady: mask&2 != 0, Early: mask&4 != 0, Assassin: mask&8 != 0, Morgana: mask&16 != 0, Percy: mask&32 != 0, Mordred: mask&64 != 0, Oberon: mask&128 != 0}
			c.RoleVariety = enhanced
			deck, err := c.deck()
			if err != nil {
				continue
			}
			var runs []roleRun
			if enhanced {
				for _, role := range deck {
					h := roleRun{role: role, same: 3}
					if initialRed(role) {
						h.red = 3
					}
					runs = append(runs, h)
				}
			}
			slices.Sort(deck)
			profiles[[4]int{n, mask & 1, mask & 2, mask & 4}] = true
			for _, mode := range []string{"classic", "continuous", "hunt"} {
				c.Hunt = mode
				r := Room{Members: make([]Member, n), Config: c}
				if err := r.deal(runs...); err != nil {
					t.Fatal(err)
				}
				got := slices.Clone(r.Roles)
				slices.Sort(got)
				if !slices.Equal(deck, got) || r.Leader != c.First || (c.Lady && r.Lady != n) {
					t.Fatal("deal changed lineup, leader or lady", c, got)
				}
				for i := 1; i <= n; i++ {
					do(t, &r, i, Command{Kind: "deal"})
				}
				for q := 1; q <= 3; q++ {
					var team []int
					for i := 1; i <= n; i++ {
						if !r.red(i) {
							team = append(team, i)
						}
					}
					team = team[:sizes[n-5][q-1]]
					do(t, &r, r.Leader, Command{Kind: "propose", Team: team})
					for i := 1; i <= n; i++ {
						do(t, &r, i, Command{Kind: "vote", Value: true})
					}
					for _, i := range team {
						do(t, &r, i, Command{Kind: "mission", Value: true})
					}
					if r.Phase == "lady" {
						p := r.Lady
						s := 1
						for slices.Contains(r.Holders, s) {
							s++
						}
						do(t, &r, p, Command{Kind: "lady", Seat: s})
						do(t, &r, p, Command{Kind: "read"})
					}
					if r.Phase == "early" {
						for i := 1; i <= n; i++ {
							do(t, &r, i, Command{Kind: "early"})
						}
					}
				}
				k := r.assassin()
				if r.Phase != "kill" || r.Assailant != k {
					t.Fatal(c)
				}
				friends := r.private(k).Allies
				var allies, blues []int
				for _, h := range friends {
					allies = append(allies, h.Seat)
				}
				for i := 1; i <= n; i++ {
					if i != k && len(r.private(i).Allies) > 0 {
						t.Fatal("leaked team", c)
					}
					if r.red(i) {
						if i != k && !slices.Contains(allies, i) {
							t.Fatal("missing ally", c)
						}
						if r.play(k, Command{Kind: "kill", Stage: r.Stage, Seat: i}) == nil {
							t.Fatal("friendly fire", c)
						}
					} else {
						if slices.Contains(allies, i) {
							t.Fatal("blue ally", c)
						}
						if r.Roles[i-1] != merlin {
							blues = append(blues, i)
						}
					}
				}
				target := slices.Index(r.Roles, merlin) + 1
				one := r
				do(t, &one, k, Command{Kind: "kill", Seat: target})
				if one.Phase != "result" || mode != "hunt" && one.Winner != "红" || mode == "hunt" && one.Winner != "" {
					t.Fatal("first hit", c)
				}
				for _, s := range blues {
					stage := r.Stage
					do(t, &r, k, Command{Kind: "kill", Seat: s})
					if mode == "classic" {
						break
					}
					if r.Phase != "kill" || r.Stage <= stage || r.Target != 0 || r.Winner != "" || r.play(k, Command{Kind: "kill", Stage: stage, Seat: target}) == nil || r.play(k, Command{Kind: "kill", Stage: r.Stage, Seat: s}) == nil {
						t.Fatal("invalid second strike", c)
					}
					if v := (&App{}).view(&r, k, true); v.Members[target-1].Role != "" || v.Target != 0 {
						t.Fatal("premature reveal")
					}
					raw, err := json.Marshal(r)
					if err != nil {
						t.Fatal(err)
					}
					var restored Room
					if err = json.Unmarshal(raw, &restored); err != nil {
						t.Fatal(err)
					}
					r = restored
				}
				if mode != "classic" {
					do(t, &r, k, Command{Kind: "kill", Seat: target})
				}
				if r.Phase != "result" || mode == "hunt" && r.Winner != "" || mode != "hunt" && r.Winner != "蓝" {
					t.Fatal("winner", c)
				}
				r.lobby()
				if len(r.Attempts) > 0 || len(r.Roles) > 0 || len(r.History) > 0 || r.Target != 0 || r.Config.Hunt != mode || r.Config.RoleVariety != enhanced {
					t.Fatal("stale game", c)
				}
				games++
			}
		}
	}
	if len(profiles) != 36 {
		t.Fatal(len(profiles))
	}
	t.Logf("%d player/expansion profiles, %d lineups, %d games", len(profiles), games/3, games)
}

func TestOnlyPublicReceipts(t *testing.T) {
	a := &App{}
	for _, phase := range []string{"vote", "mission"} {
		r := sample()
		r.next(phase)
		r.Team = []int{1, 3, 6}
		r.Votes[6] = false
		for _, seat := range []int{0, 1, 2, 6} {
			v := a.view(&r, seat, true)
			r.Votes[6] = true
			if !reflect.DeepEqual(v, a.view(&r, seat, true)) {
				t.Fatal("vote direction leaked")
			}
			want := []int{1, 2, 3, 4, 5, 7, 8}
			if phase == "mission" {
				want = []int{1, 3}
			}
			if !slices.Equal(v.PendingActions, want) {
				t.Fatal("ineligible roster")
			}
			r.Votes[6] = false
		}
		r.next("propose")
		if a.view(&r, 2, true).PendingActions != nil {
			t.Fatal("old signal")
		}
	}
}

func TestNextReadyOnlyHostCanRestart(t *testing.T) {
	r := sample()
	r.Host = 1
	for i := range r.Members {
		r.Members[i].Session = string(rune(65 + i))
		r.Members[i].Tab = "tab"
	}
	r.DefaultPassword = true
	a := &App{}
	action := func(me int, kind string, v bool) error {
		return a.manage(&r, me, Command{Kind: kind, Value: v, Stage: r.Stage, Rev: r.Rev, ReleaseLeft: true}, "tab", "")
	}
	if action(3, "nextReady", true) == nil {
		t.Fatal("not settled")
	}
	r.finish("红", "测试")
	stale := r.Stage
	if action(1, "nextReady", true) == nil {
		t.Fatal("host cannot pre-ready")
	}
	if action(2, "nextReady", true) != nil {
		t.Fatal("prepare for transfer")
	}
	r.transfer(2)
	if r.Members[1].NextReady {
		t.Fatal("incoming host retained player readiness")
	}
	r.transfer(1)
	if action(3, "nextReady", true) != nil || action(3, "nextReady", false) != nil || r.Members[2].NextReady || action(3, "nextReady", true) != nil || action(3, "again", false) == nil || r.Phase != "result" {
		t.Fatal("ready flow")
	}
	r.vacate(2)
	for _, me := range []int{0, 1, 3} {
		v := a.view(&r, me, true)
		if slices.Contains(v.NextSeats, 2) || !slices.Contains(v.NextSeats, 3) || !v.Members[2].NextReady {
			t.Fatal("invalid next game roster")
		}
	}
	if action(1, "again", false) != nil || r.has(2) || !r.Members[2].Ready || r.Members[2].NextReady || !r.DefaultPassword || r.Phase != "lobby" || !r.Locked {
		t.Fatal("lost rematch")
	}
	if a.manage(&r, 2, Command{Kind: "ready", Stage: stale}, "tab", "") == nil {
		t.Fatal("late ready")
	}
	r.Locked = false
	if r.join("新朋友", "fresh", "incoming") != nil || r.seat("fresh") != 2 || r.seat("C") != 3 || !r.Members[2].Ready {
		t.Fatal("replacement moved another chair")
	}
	r.resetReady()
	if r.Members[2].Ready {
		t.Fatal("config invalidation")
	}
}
