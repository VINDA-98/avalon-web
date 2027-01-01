package main

import (
	"crypto/hmac"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"
)

// Only the account's own hall entry carries this short-lived confirmation.
// Bind it to both sessions and the displayed seat. Unrelated votes can
// advance the room revision while the confirmation sheet is open.
func (a *App) transferProof(r *Room, u account, previous string, until int64) string {
	payload := fmt.Sprintf("switch:%s:%s:%s:%s:%s:%s:%d:%d:%d", u.ID, u.device, previous, r.ID, r.Code, r.Hash, r.Host, r.seat(previous), until)
	return strconv.FormatInt(until, 10) + "." + sign(a.pepper, payload)
}

// previous comes exclusively from members.account under the account lock.
// Neither a nickname nor a client-supplied seat number can identify a player.
func (a *App) switchDevice(r *Room, u account, previous, tab string, c Command) error {
	stale := errors.New("席位已变化或确认已过期，请返回大厅重新确认")
	end, _, _ := strings.Cut(c.Key, ".")
	until, err := strconv.ParseInt(end, 10, 64)
	if err != nil || until <= time.Now().Unix() || u.ID == "" || u.device == "" || previous == "" || previous == u.device || c.Code != r.Code ||
		!hmac.Equal([]byte(c.Key), []byte(a.transferProof(r, u, previous, until))) {
		return stale
	}
	if seat := r.seat(previous); seat != 0 {
		if seat != c.Seat || r.observed(u.device, u.ID) {
			return stale
		}
		m := &r.Members[seat-1]
		m.Session, m.Tab = u.device, tab
		if r.Host == seat {
			r.HostAway = false
		}
		if r.Offer == seat {
			r.Offer = 0
		}
		r.NoticeRev = r.Rev + 1
		r.Notice = fmt.Sprintf("%d 号已换机，旧设备已退出", seat)
		return nil
	}
	if index := r.spectator(previous); index >= 0 && c.Seat == 0 && r.watchEnabled() {
		w := &r.Spectators[index]
		if w.Account != "" && w.Account != u.ID {
			return stale
		}
		w.Session, w.Tab, w.Account = u.device, tab, u.ID
		return nil
	}
	return stale
}
