package main

import (
	"context"
	"math/bits"
	"slices"

	"github.com/jackc/pgx/v5"
)

// Only the server sees these capped runs. Both refer to the card as dealt,
// so a later Lancelot conversion cannot rewrite the draw.
type roleRun struct {
	role      string
	same, red int
}

func (h roleRun) weight(role string, multiple bool) int64 {
	w := 16
	if h.role == role {
		w = [4]int{16, 9, 4, 1}[h.same]
		if multiple {
			w = [4]int{16, 13, 7, 2}[h.same]
		}
	}
	if initialRed(role) {
		w = max(1, (w*[4]int{16, 14, 8, 3}[h.red]+8)/16)
	}
	return int64(w)
}

// Weight whole deals, not a series of independent seat choices: the last seat
// gets the same consideration as the first. Each bit is one physical card.
// At most 10 seats, so 10! * 16^10 fits in int64 and there are <= 1024 states.
func variedDeal(cards []string, history []roleRun, draw func(int64) int64) []string {
	n := len(cards)
	var weights [10][10]int64
	for j, role := range cards {
		multiple := slices.Contains(cards[:j], role) || slices.Contains(cards[j+1:], role)
		for i, h := range history {
			weights[i][j] = h.weight(role, multiple)
		}
	}
	full := 1<<n - 1
	ways := make([]int64, full+1)
	ways[0] = 1
	for mask := 1; mask <= full; mask++ {
		i := n - bits.OnesCount(uint(mask))
		for left := mask; left != 0; left &= left - 1 {
			j := bits.TrailingZeros(uint(left))
			ways[mask] += weights[i][j] * ways[mask^(1<<j)]
		}
	}
	ticket := draw(ways[full])
	out := make([]string, n)
	mask := full
	for i := range out {
		for left := mask; left != 0; left &= left - 1 {
			j := bits.TrailingZeros(uint(left))
			rest := mask ^ (1 << j)
			width := weights[i][j] * ways[rest]
			if ticket < width {
				out[i] = cards[j]
				ticket /= weights[i][j]
				mask = rest
				break
			}
			ticket -= width
		}
	}
	return out
}

// Resolve the current seat bindings while holding the room lock. Spectators
// have member rows but never appear in the numbered player list.
func loadRoleRuns(ctx context.Context, tx pgx.Tx, r *Room) ([]roleRun, error) {
	rows, err := tx.Query(ctx, `SELECT m.sid,h.last_role,h.same_count,h.red_count
 FROM members m JOIN role_runs h ON h.account=m.account WHERE m.room=$1`, r.ID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var runs []roleRun
	for rows.Next() {
		var sid string
		var h roleRun
		if err := rows.Scan(&sid, &h.role, &h.same, &h.red); err != nil {
			return nil, err
		}
		if seat := r.seat(sid); seat > 0 {
			if runs == nil {
				runs = make([]roleRun, len(r.Members))
			}
			runs[seat-1] = h
		}
	}
	return runs, rows.Err()
}

// Commit the aggregate once alongside the result, never on a reveal, retry,
// abandoned game or rematch. There is no per-game role log.
func recordCompletion(ctx context.Context, tx pgx.Tx, r *Room) error {
	tag, err := tx.Exec(ctx, "INSERT INTO game_completions(room,game) VALUES($1,$2) ON CONFLICT DO NOTHING", r.ID, r.Game)
	if err != nil || tag.RowsAffected() == 0 {
		return err
	}
	sessions := make([]string, len(r.Roles))
	red := make([]bool, len(r.Roles))
	for i, role := range r.Roles {
		sessions[i] = r.Members[i].Session
		red[i] = initialRed(role)
	}
	_, err = tx.Exec(ctx, `INSERT INTO role_runs AS h(account,last_role,same_count,red_count)
 SELECT m.account,d.role,1,CASE WHEN d.red THEN 1 ELSE 0 END
 FROM unnest($2::text[],$3::text[],$4::boolean[]) AS d(sid,role,red)
 JOIN members m ON m.sid=d.sid AND m.room=$1
 WHERE m.account IS NOT NULL
 ON CONFLICT(account) DO UPDATE SET
 last_role=EXCLUDED.last_role,
 same_count=CASE WHEN h.last_role=EXCLUDED.last_role THEN LEAST(h.same_count+1,3) ELSE 1 END,
 red_count=CASE WHEN EXCLUDED.red_count=1 THEN LEAST(h.red_count+1,3) ELSE 0 END`, r.ID, sessions, r.Roles, red)
	return err
}
