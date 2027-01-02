package main

import (
	"context"
	"encoding/json"
	"time"

	"github.com/coder/websocket"
)

const feedProtocol = "avalon.v2"

// A published Room is immutable after commit. Only the per-tab projection
// may be serialized. Spectators use the existing authenticated HTTP route.
type playerUpdate struct {
	View *View
	At   int64
}

func (a *App) playerFrame(r *Room, sid, tab string) *playerUpdate {
	if r == nil || r.Phase == "closed" || len(tab) < 12 {
		return nil
	}
	me := r.seat(sid)
	if me == 0 || r.Members[me-1].Tab != tab || me == r.Host && r.HostAway {
		return nil
	}
	v := a.project(r, me, tab)
	if !v.Paused && len(a.tracks) > 0 {
		v.Recording = recordingProtocol
	}
	return &playerUpdate{&v, time.Now().UnixMilli()}
}

// All fields are protected by App.mu. Coalesce bursts to the newest revision.
// A revocation must never get overwritten by a delayed commit notification.
type roomFeed struct {
	room, tab, sid    string
	latest            *Room
	invalid           bool
	ackGame, ackStage int
}

func (f *roomFeed) offer(r *Room) {
	if f.invalid {
		return
	}
	if r != nil && r.ID == f.room && f.latest != nil && r.Rev <= f.latest.Rev && r.Phase != "closed" {
		return
	}
	if r == nil || r.ID != f.room || r.Phase == "closed" {
		f.invalid = true
		f.latest = nil
		return
	}
	i := r.seat(f.sid)
	if i == 0 || r.Members[i-1].Tab != f.tab || (i == r.Host && r.HostAway) {
		f.invalid = true
		f.latest = nil
		return
	}
	f.latest = r
}

type dealReceipt struct{ Game, Stage int }

func (a *App) acceptReceipt(f *roomFeed, ack dealReceipt) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if r := f.latest; r != nil && r.Phase == "deal" && r.Game == ack.Game && r.Stage == ack.Stage {
		f.ackGame = ack.Game
		f.ackStage = ack.Stage
	}
}
func (a *App) missing(r *Room) []int {
	a.mu.Lock()
	defer a.mu.Unlock()
	seen := map[string]bool{}
	for _, f := range a.feeds {
		if !f.invalid && f.room == r.ID && f.ackGame == r.Game && f.ackStage == r.Stage {
			seen[f.sid] = true
		}
	}
	out := []int{}
	for i, m := range r.Members {
		if !seen[m.Session] {
			out = append(out, i+1)
		}
	}
	return out
}

func (a *App) runFeed(parent context.Context, c *websocket.Conn, ch chan bool, sid string) {
	ctx, cancel := context.WithCancel(parent)
	defer cancel()
	c.SetReadLimit(512)
	// Neither the tab token nor an invitation is put in the URL.
	handshake, stop := context.WithTimeout(ctx, 5*time.Second)
	_, raw, err := c.Read(handshake)
	var hello struct{ Tab, Room string }
	if err != nil || json.Unmarshal(raw, &hello) != nil || len(hello.Tab) < 12 || len(hello.Tab) > 80 || hello.Room == "" {
		stop()
		return
	}
	f := &roomFeed{room: hello.Room, tab: hello.Tab, sid: sid}
	a.mu.Lock()
	if a.feeds == nil {
		a.feeds = map[chan bool]*roomFeed{}
	}
	a.feeds[ch] = f
	a.mu.Unlock()
	var initial Room
	err = a.db.QueryRow(handshake, `SELECT r.doc FROM rooms r JOIN members m ON m.room=r.id JOIN sessions s ON s.sid=m.sid JOIN accounts a ON a.id=s.account WHERE r.id=$2 AND `+currentSession, sid, f.room).Scan(&initial)
	stop()
	if err != nil {
		return
	}
	a.mu.Lock()
	f.offer(&initial)
	a.mu.Unlock()
	go func() {
		defer cancel()
		for {
			_, body, err := c.Read(ctx)
			if err != nil {
				return
			}
			var ack dealReceipt
			if json.Unmarshal(body, &ack) != nil || !a.permit("dealReceipt"+sid, 90) {
				return
			}
			a.acceptReceipt(f, ack)
		}
	}()
	write := func(data []byte) bool {
		timeout, done := context.WithTimeout(ctx, 3*time.Second)
		defer done()
		return c.Write(timeout, websocket.MessageText, data) == nil
	}
	send := func(v any) bool { b, e := json.Marshal(v); return e == nil && write(b) }
	beat := time.NewTicker(15 * time.Second)
	defer beat.Stop()
	var check <-chan time.Time
	stage, rev, tries := -1, -1, 0
	for {
		heartbeat, inspect := false, false
		if rev >= 0 {
			select {
			case <-ctx.Done():
				return
			case <-beat.C:
				heartbeat = true
			case <-check:
				inspect = true
				check = nil
			case <-ch:
			}
		}
		a.mu.Lock()
		r := f.latest
		acknowledged := r != nil && f.ackGame == r.Game && f.ackStage == r.Stage
		a.mu.Unlock()
		if r == nil {
			write([]byte("update"))
			return
		}
		if heartbeat {
			// Recheck the session on the normal heartbeat, even on passive connections.
			deadline, done := context.WithTimeout(ctx, 3*time.Second)
			_, e := a.account(deadline, sid, false, false)
			done()
			if e != nil {
				write([]byte("update"))
				return
			}
			if !send(struct {
				Heartbeat bool
				Rev       int
			}{true, r.Rev}) {
				return
			}
			continue
		}
		if stage != r.Stage {
			stage = r.Stage
			tries = 0
			check = nil
			if r.Phase == "deal" {
				check = time.After(2 * time.Second)
			}
		}
		if inspect && r.Phase == "deal" {
			tries++
			if r.Members[r.Host-1].Session == sid {
				missing := a.missing(r)
				if !send(struct {
					Stage   int
					Missing []int
				}{stage, missing}) {
					return
				}
				if len(missing) > 0 && tries < 5 {
					check = time.After(2 * time.Second)
				}
			} else if !acknowledged && tries < 3 {
				check = time.After(2 * time.Second)
			}
		}
		if r.Rev <= rev && (!inspect || acknowledged || r.Phase != "deal") {
			continue
		}
		v := a.playerFrame(r, sid, f.tab)
		if v == nil || !send(v) {
			return
		}
		rev = r.Rev
	}
}

func snapshotAction(kind string) bool {
	switch kind {
	case "create", "join", "move", "inviteSwap", "replySwap", "swap", "ready", "nextReady", "start", "rematch", "propose", "vote", "mission", "deal", "read", "lady", "early", "kill":
		return true
	}
	return false
}
