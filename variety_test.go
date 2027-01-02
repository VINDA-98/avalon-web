package main

import (
	"context"
	"encoding/json"
	"math/rand/v2"
	"os"
	"slices"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
)

func TestWeightedRoleDeals(t *testing.T) {
	// The first player has been red three times. Verify both ends of every
	// first-card interval in a deck with duplicates. No assignment is impossible.
	for n := 5; n <= 10; n++ {
		cards, err := (Config{N: n, Assassin: true}).deck()
		if err != nil {
			t.Fatal(err)
		}
		h := make([]roleRun, n)
		h[0] = roleRun{killer, 3, 3}
		unit := int64(1)
		for i := 1; i < n; i++ {
			unit *= int64(i * 16)
		}
		start := int64(0)
		for _, role := range cards {
			width := unit * h[0].weight(role, false)
			for _, x := range []int64{start, start + width - 1} {
				out := variedDeal(cards, h, func(total int64) int64 {
					if total <= x {
						t.Fatal("overflow")
					}
					return x
				})
				if out[0] != role {
					t.Fatal("interval", n, role, x, out)
				}
				want := slices.Clone(cards)
				slices.Sort(want)
				slices.Sort(out)
				if !slices.Equal(want, out) {
					t.Fatal("changed role counts")
				}
			}
			start += width
		}
		variedDeal(cards, h, func(total int64) int64 {
			if total != start {
				t.Fatal(total, start)
			}
			return 0
		})
	}
	for k := 1; k <= 3; k++ {
		h := roleRun{knight, k, 0}
		if !(0 < h.weight(knight, false) && h.weight(knight, false) < h.weight(knight, true) && h.weight(knight, true) < h.weight(merlin, false)) {
			t.Fatal("repeated commons", k)
		}
	}
}

func TestRoleVarietyDistribution(t *testing.T) {
	// Fixed seeds make regressions reproducible. Real games use drawTicket.
	const games = 20000
	cards, err := sampleConfig().deck()
	if err != nil {
		t.Fatal(err)
	}
	var base [6]int
	for _, enabled := range []bool{false, true} {
		rng := rand.New(rand.NewPCG(11, 27))
		history := make([]roleRun, len(cards))
		var counts [6]int
		for game := 0; game < games; game++ {
			var hand []string
			if enabled {
				hand = variedDeal(cards, history, rng.Int64N)
			} else {
				hand = slices.Clone(cards)
				rng.Shuffle(len(hand), func(i, j int) { hand[i], hand[j] = hand[j], hand[i] })
			}
			for i, role := range hand {
				h := &history[i]
				if h.role == role {
					counts[0]++
					if h.same >= 2 {
						counts[1]++
					}
					if h.same >= 3 {
						counts[2]++
					}
					h.same = min(h.same+1, 3)
				} else {
					h.role = role
					h.same = 1
				}
				if initialRed(role) {
					for j := 1; j <= h.red; j++ {
						counts[j+2]++
					}
					h.red = min(h.red+1, 3)
				} else {
					h.red = 0
				}
			}
		}
		t.Logf("enhanced=%v, games=%d, same 2/3/4+, red 2/3/4+ = %v", enabled, games, counts)
		if !enabled {
			base = counts
			continue
		}
		for i, v := range counts {
			if v >= base[i] || v == 0 {
				t.Fatal("expected fewer but still possible", i, v, base[i])
			}
		}
	}
}

func sampleConfig() Config {
	return Config{N: 8, RoleVariety: true, First: 1, Assassin: true, Morgana: true, Percy: true, Early: true, Lady: true, Twins: true}
}

func TestRoleRunsFollowAccount(t *testing.T) {
	socket := os.Getenv("AVALON_TEST_SOCKET")
	if socket == "" {
		t.Skip("requires isolated local test DB socket")
	}
	ctx := context.Background()
	db, e := pgxpool.New(ctx, "user=postgres dbname=postgres host="+socket+" port=55439 sslmode=disable")
	if e != nil {
		t.Fatal(e)
	}
	defer db.Close()
	tx, e := db.Begin(ctx)
	if e != nil {
		t.Fatal(e)
	}
	defer tx.Rollback(ctx)
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := tx.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	newRoom := func() string {
		id := token(16)
		exec("INSERT INTO rooms(id,code,invite,doc) VALUES ($1,$1,$1,'{}')", id)
		return id
	}
	r := sample()
	r.ID = newRoom()
	r.Flipped = true
	ids := make([]string, 9)
	for i := range ids {
		id := token(16)
		ids[i] = id
		exec("INSERT INTO accounts(id,handle,name,verifier) VALUES($1,$1,$1,'unused')", id)
		exec("INSERT INTO members(sid,room,account) VALUES($1,$2,$1)", id, r.ID)
		if i < 8 {
			r.Members[i].Session = id
		}
	}
	check := func(want roleRun) {
		t.Helper()
		runs, err := loadRoleRuns(ctx, tx, &r)
		if err != nil {
			t.Fatal(err)
		}
		if len(runs) != 8 || runs[5] != want || runs[2].red != 0 || runs[6].red == 0 {
			t.Fatalf("role history mismatch: %+v", runs)
		}
	}
	for i := 1; i <= 4; i++ {
		r.Game = i
		for retry := 0; retry < 2; retry++ {
			if err := recordCompletion(ctx, tx, &r); err != nil {
				t.Fatal(err)
			}
		}
		check(roleRun{killer, min(3, i), min(3, i)})
	}
	r.Game++
	r.Roles[5] = witch
	if err := recordCompletion(ctx, tx, &r); err != nil {
		t.Fatal(err)
	}
	check(roleRun{witch, 1, 3})
	r.Game++
	r.Roles[5] = knight
	if err := recordCompletion(ctx, tx, &r); err != nil {
		t.Fatal(err)
	}
	check(roleRun{knight, 1, 0})
	var count int
	if e = tx.QueryRow(ctx, "SELECT count(*) FROM role_runs WHERE account=$1", ids[8]).Scan(&count); e != nil || count != 0 {
		t.Fatal("spectator history", e)
	}
	exec("DELETE FROM rooms WHERE id=$1", r.ID)
	r.ID = newRoom()
	sid := token(16)
	exec("INSERT INTO members(sid,room,account) VALUES($1,$2,$3)", sid, r.ID, ids[5])
	r.Members[1] = Member{Session: sid, Name: "新名字"}
	runs, e := loadRoleRuns(ctx, tx, &r)
	if e != nil || len(runs) != 8 || runs[1] != (roleRun{knight, 1, 0}) || runs[5] != (roleRun{}) {
		t.Fatal("seat, name, session or room changed history", e)
	}
	b, _ := json.Marshal(Command{runs: runs})
	if strings.Contains(string(b), "runs") || strings.Contains(string(b), knight) {
		t.Fatal("history exposed")
	}
}
