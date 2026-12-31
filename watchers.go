package main

import (
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"
)

// Spectators share the session binding and notifications, never a numbered seat.
type Spectator struct{ Name, Session, Tab, Account string }
type SpectatorView struct {
	Name   string
	Online bool
}

const maxSpectators = 2

func (r *Room) spectator(sid string) int {
	return slices.IndexFunc(r.Spectators, func(p Spectator) bool { return sid != "" && p.Session == sid })
}
func (r *Room) watchingName(name string) bool {
	return slices.ContainsFunc(r.Spectators, func(p Spectator) bool { return strings.EqualFold(p.Name, name) })
}

// Older room snapshots have no explicit switch but may have a seat or live invite.
func (r *Room) watchEnabled() bool {
	return r.WatchEnabled || len(r.Spectators) > 0 || (r.WatchCode != "" && r.WatchUntil > time.Now().Unix())
}
func (r *Room) revokeCode() {
	r.WatchCode = ""
	r.WatchUntil = 0
}
func (r *Room) watch(name, sid, tab, code string) error {
	if len(r.Spectators) >= maxSpectators {
		return errors.New("两个上帝位均已入座")
	}
	if r.WatchCode == "" || r.WatchCode != code || r.WatchUntil <= time.Now().Unix() {
		return errors.New("观战码无效或已过期，请向房主索取新码")
	}
	if name == "" || r.named(name) > 0 || r.watchingName(name) {
		return errors.New("请使用与玩家和其他上帝不同的昵称")
	}
	if r.seat(sid) != 0 || r.spectator(sid) >= 0 {
		return illegal
	}
	r.revokeCode()
	r.Recoveries = slices.DeleteFunc(r.Recoveries, func(x Recovery) bool { return x.SID == sid })
	r.Spectators = append(r.Spectators, Spectator{Name: name, Session: sid, Tab: tab})
	return nil
}

// Called only after the host, tab, stage and revision checks in manage.
func (r *Room) manageSpectators(c Command) error {
	switch c.Kind {
	case "watchMode":
		r.WatchEnabled = c.Value
		if !c.Value {
			r.revokeCode()
			for len(r.Spectators) > 0 {
				r.removeSpectator(len(r.Spectators) - 1)
			}
		}
	case "watchCode":
		if !c.Value {
			r.revokeCode()
			return nil
		}
		if !r.watchEnabled() {
			return errors.New("请先开启观战")
		}
		if len(r.Spectators) >= maxSpectators {
			return illegal
		}
		r.WatchEnabled = true
		r.WatchCode = fmt.Sprintf("%06d", random(1000000))
		r.WatchUntil = time.Now().Add(2 * time.Minute).Unix()
	case "removeSpectator":
		i := slices.IndexFunc(r.Spectators, func(p Spectator) bool { return p.Name == c.Name })
		if i < 0 {
			return illegal
		}
		r.removeSpectator(i)
		r.revokeCode()
	default:
		return illegal
	}
	return nil
}
func (r *Room) removeSpectator(i int) {
	sid := r.Spectators[i].Session
	if r.Phase != "lobby" && !slices.Contains(r.Observed, sid) {
		r.Observed = append(r.Observed, sid)
		if id := r.Spectators[i].Account; id != "" && !slices.Contains(r.ObservedAccounts, id) {
			r.ObservedAccounts = append(r.ObservedAccounts, id)
		}
	}
	r.Spectators = slices.Delete(r.Spectators, i, i+1)
}
func (r *Room) spectatorAction(sid, tab string, c Command) error {
	i := r.spectator(sid)
	if i < 0 {
		return illegal
	}
	switch c.Kind {
	case "claim":
		if r.Rev != c.Rev {
			return illegal
		}
		r.Spectators[i].Tab = tab
	case "leave":
		if r.Spectators[i].Tab != tab {
			return illegal
		}
		r.removeSpectator(i)
	default:
		return errors.New("上帝只能观战")
	}
	return nil
}

func (r *Room) observed(sid, accountID string) bool {
	return slices.Contains(r.Observed, sid) || accountID != "" && slices.Contains(r.ObservedAccounts, accountID)
}
