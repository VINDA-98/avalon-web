package main

import (
	"errors"
	"slices"
	"strings"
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

type WatchBlock struct{ Name, Account string }

func (r *Room) watchEnabled() bool {
	return r.WatchEnabled || len(r.Spectators) > 0
}
func (r *Room) blockSpectator(i int) {
	p := r.Spectators[i]
	if p.Account != "" {
		r.BlockedWatch = append(r.BlockedWatch, WatchBlock{p.Name, p.Account})
	}
	r.removeSpectator(i)
}
func (r *Room) watch(name, sid, tab, account string) error {
	if !r.watchEnabled() || account == "" {
		return errors.New("房主尚未开启观战")
	}
	if slices.ContainsFunc(r.BlockedWatch, func(b WatchBlock) bool { return b.Account == account }) {
		return errors.New("本局已被移出观战，请联系房主解除限制")
	}
	if len(r.Spectators) >= maxSpectators {
		return errors.New("两个上帝位均已入座")
	}
	if name == "" || r.named(name) > 0 || r.watchingName(name) {
		return errors.New("本桌已有相同昵称，请先在大厅「我的账号」修改昵称")
	}
	if r.seat(sid) != 0 || r.spectator(sid) >= 0 {
		return illegal
	}
	r.Spectators = append(r.Spectators, Spectator{Name: name, Session: sid, Tab: tab, Account: account})
	return nil
}

// Called only after the host, tab, stage and revision checks in manage.
func (r *Room) manageSpectators(c Command) error {
	switch c.Kind {
	case "watchMode":
		r.WatchEnabled = c.Value
		if !c.Value {
			for len(r.Spectators) > 0 {
				r.removeSpectator(len(r.Spectators) - 1)
			}
		}
	case "allowSpectator":
		if c.Seat < 1 || c.Seat > len(r.BlockedWatch) || r.BlockedWatch[c.Seat-1].Name != c.Name {
			return illegal
		}
		r.BlockedWatch = slices.Delete(r.BlockedWatch, c.Seat-1, c.Seat)
	case "removeSpectator":
		i := slices.IndexFunc(r.Spectators, func(p Spectator) bool { return p.Name == c.Name })
		if i < 0 {
			return illegal
		}
		r.blockSpectator(i)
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
