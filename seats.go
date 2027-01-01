package main

import (
	"errors"
	"fmt"
	"slices"
	"time"
)

// Only a lobby may have gaps. A vacated result seat retains its identity
// for the recap, so an empty Session alone does not mean a free chair.
func (r *Room) seated() int {
	n := 0
	for _, m := range r.Members {
		if !m.Vacant {
			n++
		}
	}
	return n
}

func (r *Room) put(n int, m Member) {
	for len(r.Members) < n {
		r.Members = append(r.Members, Member{Vacant: true})
	}
	r.Members[n-1] = m
	for len(r.Members) > 0 && r.Members[len(r.Members)-1].Vacant {
		r.Members = r.Members[:len(r.Members)-1]
	}
}

func (r *Room) exchange(from, to int, personal bool) {
	// Replace the destination before clearing the source to support gaps
	// on either side of the last occupied chair.
	dest := Member{Vacant: true}
	if r.has(to) {
		dest = r.Members[to-1]
	}
	r.put(to, r.Members[from-1])
	r.put(from, dest)
	swap := func(v int) int {
		if v == from {
			return to
		}
		if v == to {
			return from
		}
		return v
	}
	r.Host = swap(r.Host)
	r.Deputy = swap(r.Deputy)
	r.Speaker = swap(r.Speaker)
	r.NoticeRev = r.Rev + 1
	if personal {
		r.Members[to-1].Ready = false
		r.Stage++
		if r.Offer == from {
			r.Offer = 0
		}
		r.SeatRequests = slices.DeleteFunc(r.SeatRequests, func(q SeatRequest) bool { return q.From == from || q.To == from })
		r.Notice = fmt.Sprintf("%d 号移至 %d 号", from, to)
		return
	}
	r.resetReady()
	r.Notice = fmt.Sprintf("%d 号与 %d 号已互换，请重新准备", from, to)
	if dest.Vacant {
		r.Notice = fmt.Sprintf("%d 号移至 %d 号，请重新准备", from, to)
	}
}

// Only the two participants receive the invitation. It cannot survive
// a reseat, departure, redeal or change of rules.
type SeatRequest struct {
	From, To int
	ID       string
	Until    int64
}

func (r *Room) requestFor(seat int) *SeatRequest {
	if r.Phase != "lobby" || seat <= 0 {
		return nil
	}
	for i, q := range r.SeatRequests {
		if (q.From == seat || q.To == seat) && q.Until > time.Now().Unix() {
			return &r.SeatRequests[i]
		}
	}
	return nil
}

func (a *App) adjustSeat(r *Room, me int, c Command) error {
	if r.Phase != "lobby" || r.Members[me-1].Session == "" {
		return illegal
	}
	switch c.Kind {
	case "move":
		if c.Seat < 1 || c.Seat > r.Config.N || r.has(c.Seat) {
			return errors.New("请选择仍然空着的座位")
		}
		// Moving into a vacant chair leaves every other player's position unchanged.
		r.exchange(me, c.Seat, true)
	case "inviteSwap":
		if !r.has(c.Seat) || c.Seat == me {
			return illegal
		}
		if (c.Seat == r.Host && r.HostAway) || !a.online(r.Members[c.Seat-1].Session, a.policy().Offline) {
			return errors.New("对方暂时不在桌，请稍后再试")
		}
		if r.requestFor(me) != nil || r.requestFor(c.Seat) != nil {
			return errors.New("已有换座邀请正在等待回应")
		}
		if !a.permit("swap:"+r.Members[me-1].Session, 10) {
			return errors.New("换座邀请太频繁，请稍后再试")
		}
		now := time.Now().Unix()
		r.SeatRequests = slices.DeleteFunc(r.SeatRequests, func(q SeatRequest) bool { return q.Until <= now })
		r.SeatRequests = append(r.SeatRequests, SeatRequest{From: me, To: c.Seat, ID: token(12), Until: now + 60})
	case "replySwap":
		q := r.requestFor(me)
		if q == nil || q.ID != c.Key {
			return errors.New("换座邀请已失效")
		}
		if !c.Value {
			r.SeatRequests = slices.DeleteFunc(r.SeatRequests, func(x SeatRequest) bool { return x.ID == c.Key })
			return nil
		}
		if q.To != me || !r.has(q.From) || !a.online(r.Members[q.From-1].Session, a.policy().Offline) {
			return errors.New("换座双方需同时在桌")
		}
		r.exchange(q.From, me, false)
	default:
		return illegal
	}
	return nil
}
