package main

import (
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"
)

type MemberView struct {
	Name          string
	Avatar        int
	Ready, Online bool
	Left          bool   `json:",omitempty"`
	Role          string `json:",omitempty"`
	Color         string `json:",omitempty"`
}
type View struct {
	AdminPaused                                                                                                                      bool `json:",omitempty"`
	Speaker                                                                                                                          int
	Title                                                                                                                            string
	NoticeRev                                                                                                                        int    `json:",omitempty"`
	Recording                                                                                                                        string `json:",omitempty"`
	Spectating                                                                                                                       bool
	Spectators                                                                                                                       []SpectatorView
	WatchEnabled                                                                                                                     bool
	WatchCode                                                                                                                        string
	WatchUntil                                                                                                                       int64
	ID, Code, Invite, Phase, Winner, Reason, Notice                                                                                  string
	Rev, Stage, Game, Me, Host, Deputy, Offer, Leader, Quest, Blue, Red, Rejected, Lady, Reader, Assailant, Target, Count, Threshold int
	Parked                                                                                                                           bool
	Control, Done, Locked, Paused, EarlyUsed, Flipped, CanInherit                                                                    bool
	Config                                                                                                                           Config
	Sizes, Team, Holders                                                                                                             []int
	Roles                                                                                                                            []string
	Plan                                                                                                                             []bool
	Members                                                                                                                          []MemberView
	History                                                                                                                          []Proposal
}

func (a *App) project(r *Room, me int, tab string) View {
	if !r.has(me) {
		return View{}
	}
	return a.view(r, me, r.Members[me-1].Tab == tab)
}
func (a *App) view(r *Room, me int, control bool) View {
	_, done := r.Votes[me]
	v := View{Title: r.Title, ID: r.ID, Code: r.Code, Phase: r.Phase, Rev: r.Rev, Stage: r.Stage, Me: me, Host: r.Host, Offer: r.Offer, Deputy: r.Deputy, Game: r.Game, Leader: r.Leader, Quest: r.Quest, Blue: r.Blue, Red: r.Red, Rejected: r.Rejected, Lady: r.Lady, Holders: r.Holders, Assailant: r.Assailant, Target: r.Target, Count: len(r.Votes), Threshold: r.threshold(), Control: control, Spectating: me == 0, Done: done, Locked: r.Locked, Paused: r.Paused, EarlyUsed: r.EarlyUsed, Flipped: r.Flipped, Config: r.Config, Sizes: sizes[r.Config.N-5], Team: r.Team, History: r.History, Winner: r.Winner, Reason: r.Reason, Notice: r.Notice}
	v.AdminPaused = r.AdminPaused
	v.WatchEnabled = r.watchEnabled()
	v.Speaker = r.Speaker
	if !v.Spectating {
		v.NoticeRev = r.NoticeRev
	}
	v.Parked = me == r.Host && r.HostAway
	if v.Control && me == r.Host && !v.Parked {
		v.Invite = r.Invite
		if r.WatchUntil > time.Now().Unix() {
			v.WatchCode = r.WatchCode
			v.WatchUntil = r.WatchUntil
		}
	}
	if r.Phase != "deal" {
		v.Plan = r.Plan
	}
	v.Roles, _ = r.Config.deck()
	if r.Phase == "read" {
		v.Reader = r.Checks[len(r.Checks)-1].From
	}
	for j, p := range r.Members {
		m := MemberView{Name: p.Name, Avatar: p.Avatar, Ready: p.Ready, Online: a.online(p.Session, a.policy().Offline)}
		m.Left = p.Session == "" && me == r.Host && control && (r.Phase == "lobby" || r.Phase == "result")
		if (!v.Spectating && r.Phase == "result") || (v.Spectating && control && !r.Paused && len(r.Roles) == len(r.Members)) {
			m.Role = r.Roles[j]
			m.Color = "蓝"
			if r.red(j + 1) {
				m.Color = "红"
			}
		}
		v.Members = append(v.Members, m)
	}
	for _, p := range r.Spectators {
		v.Spectators = append(v.Spectators, SpectatorView{Name: p.Name, Online: a.online(p.Session, a.policy().Offline)})
	}
	if v.Spectating {
		v.Code = ""
		v.Offer = 0
		v.Deputy = 0
		v.Notice = ""
		return v
	}
	v.CanInherit = r.Deputy == me && !a.online(r.Members[r.Host-1].Session, a.policy().Inherit) && time.Since(a.started) > time.Duration(a.policy().Inherit)*time.Second
	return v
}
func (r *Room) named(name string) int {
	for i, p := range r.Members {
		if strings.EqualFold(p.Name, name) {
			return i + 1
		}
	}
	return 0
}
func (r *Room) join(name, sid, tab string) error {
	if r.Locked || len(r.Members) >= r.Config.N || r.Phase != "lobby" {
		return errors.New("房间已锁定或满员，可申请找回原座")
	}
	if name == "" || r.named(name) > 0 || r.watchingName(name) {
		return errors.New("请输入 1–4 个字符且不重复的昵称")
	}
	av := 1
	for slices.ContainsFunc(r.Members, func(m Member) bool { return m.Avatar == av }) {
		av++
	}
	r.Members = append(r.Members, Member{name, sid, tab, av, false})
	r.resetReady()
	return nil
}
func (r *Room) remove(i int) {
	r.Members = slices.Delete(r.Members, i-1, i)
	if r.Speaker == i {
		r.Speaker = 0
	} else if r.Speaker > i {
		r.Speaker--
	}
	if r.Host > i {
		r.Host--
	}
	if r.Deputy == i {
		r.Deputy = 0
	} else if r.Deputy > i {
		r.Deputy--
	}
	r.resetReady()
}
func (r *Room) transfer(i int) {
	r.revokeCode()
	r.Host = i
	r.HostAway = false
	r.Deputy = 0
	r.Offer = 0
	r.Recoveries = nil
	r.NoticeRev = r.Rev + 1
	r.Notice = fmt.Sprintf("%d 号已接任房主", i)
}
func (r *Room) rotate() {
	r.revokeCode()
	r.Code = shortCode()
	r.Invite = token(24)
	r.Recoveries = nil
}
func (r *Room) closeRoom() {
	*r = Room{ID: r.ID, Phase: "closed", Rev: r.Rev, Stage: r.Stage + 1}
}
func (a *App) manage(r *Room, me int, c Command, tab, newHash string) error {
	if !r.has(me) {
		return illegal
	}
	owner := me == r.Host
	if r.inGame() && c.Kind == "leave" {
		return errors.New("对局中保留座位，结算后才能离开")
	}
	if c.Kind == "claim" {
		if r.Rev != c.Rev {
			return illegal
		}
		r.Members[me-1].Tab = tab
		return nil
	}
	if r.Members[me-1].Tab != tab || r.Stage != c.Stage {
		return illegal
	}
	// A parked owner retains the seat, but cannot manage or start from the hall.
	if owner && r.HostAway && c.Kind != "return" {
		return errors.New("请先回到圆桌")
	}
	switch c.Kind {
	case "park", "return":
		if !owner || (r.Phase != "lobby" && r.Phase != "result") || r.HostAway != (c.Kind == "return") {
			return illegal
		}
		r.HostAway = c.Kind == "park"
		if r.HostAway {
			r.Offer = 0
		}
		return nil
	case "ready":
		if r.Phase != "lobby" {
			return illegal
		}
		r.Members[me-1].Ready = c.Value
		return nil
	case "rename":
		name := cleanName(c.Name)
		if r.Phase != "lobby" || name == "" || r.named(name) > 0 || r.watchingName(name) {
			return errors.New("昵称无效或已被使用")
		}
		r.Members[me-1].Name = name
		r.Members[me-1].Ready = false
		r.Recoveries = nil
		return nil
	case "leave":
		if owner {
			return errors.New("请先移交房主或解散房间")
		}
		if r.Phase == "lobby" {
			r.remove(me)
		} else {
			r.vacate(me)
		}
		return nil
	case "speaker":
		// A player can volunteer their own device, never activate someone else's audio.
		if r.Rev != c.Rev || r.Paused || (r.Speaker != 0 && r.Speaker != me && !owner && a.online(r.Members[r.Speaker-1].Session, a.policy().Offline)) {
			return errors.New("请先由当前外放设备交还，或由房主接管")
		}
		if c.Value {
			r.Speaker = me
		} else if r.Speaker == me || owner {
			r.Speaker = 0
		} else {
			return illegal
		}
		return nil
	case "accept":
		if r.Offer != me || r.Rev != c.Rev {
			return illegal
		}
		r.transfer(me)
		return nil
	case "inherit":
		if me != r.Deputy || a.online(r.Members[r.Host-1].Session, a.policy().Inherit) || time.Since(a.started) < time.Duration(a.policy().Inherit)*time.Second {
			return illegal
		}
		r.transfer(me)
		return nil
	case "deal", "early", "propose", "vote", "mission", "lady", "read", "kill":
		return r.play(me, c)
	}
	if !owner || r.Rev != c.Rev {
		return errors.New("桌面已更新，请由房主重新确认")
	}
	switch c.Kind {
	case "watchMode", "watchCode", "removeSpectator":
		if c.Kind == "watchCode" && c.Value && len(r.Spectators) >= a.policy().Watchers {
			return errors.New("观战人数已达上限")
		}
		return r.manageSpectators(c)
	case "config":
		if r.Phase != "lobby" || c.Config.N < len(r.Members) {
			return errors.New("请在等候时配置，人数不能小于已入座人数")
		}
		if _, e := c.Config.deck(); e != nil {
			return e
		}
		r.Config = c.Config
		r.resetReady()
	case "swap":
		if r.Phase != "lobby" || !r.has(c.Seat) || !r.has(c.Other) || c.Seat == c.Other {
			return illegal
		}
		i, j := c.Seat-1, c.Other-1
		r.Members[i], r.Members[j] = r.Members[j], r.Members[i]
		swap := func(v int) int {
			if v == c.Seat {
				return c.Other
			}
			if v == c.Other {
				return c.Seat
			}
			return v
		}
		r.Host = swap(r.Host)
		r.Deputy = swap(r.Deputy)
		r.Speaker = swap(r.Speaker)
		r.resetReady()
	case "kick":
		if !r.has(c.Seat) || c.Seat == me || r.Phase != "lobby" {
			return illegal
		}
		r.remove(c.Seat)
	case "offer", "deputy":
		if c.Seat != 0 && (!r.has(c.Seat) || me == c.Seat || !a.online(r.Members[c.Seat-1].Session, a.policy().Offline)) {
			return illegal
		}
		if c.Kind == "offer" {
			r.Offer = c.Seat
		} else {
			r.Deputy = c.Seat
		}
	case "lock":
		if r.Phase != "lobby" {
			return illegal
		}
		r.Locked = c.Value
	case "pass":
		if newHash == "" {
			return illegal
		}
		r.revokeCode()
		r.Hash = newHash
		r.Recoveries = nil
	case "rotate":
		r.rotate()
	case "approve":
		for _, req := range r.Recoveries {
			if req.Seat == c.Seat && req.Code == c.Code && req.Until > time.Now().Unix() && r.has(c.Seat) {
				if r.spectator(req.SID) >= 0 || slices.Contains(r.Observed, req.SID) {
					return illegal
				}
				m := &r.Members[c.Seat-1]
				if r.Offer == c.Seat {
					r.Offer = 0
				}
				r.NoticeRev = r.Rev + 1
				m.Session = req.SID
				m.Tab = req.Tab
				m.Ready = false
				r.Recoveries = sliceRequests(r.Recoveries, req.SID, req.Seat)
				r.Notice = fmt.Sprintf("%d 号已换机，旧设备已退出", c.Seat)
				return nil
			}
		}
		return errors.New("请核对座号和有效期内的展示码")
	case "start":
		if r.Phase != "lobby" || len(r.Members) != r.Config.N {
			return illegal
		}
		for _, p := range r.Members {
			if !p.Ready || !a.online(p.Session, a.policy().Offline) {
				return errors.New("需要全员在线且已准备")
			}
		}
		return r.deal()
	case "pause":
		if r.AdminPaused {
			return errors.New("请等待管理员恢复对局")
		}
		if r.Phase == "lobby" || r.Phase == "result" {
			return illegal
		}
		r.setPause(c.Value, false)
	case "abort":
		if r.AdminPaused || !r.inGame() {
			return illegal
		}
		r.lobby()
		r.Locked = true
		r.NoticeRev = r.Rev + 1
		r.Notice = "房主已中止本局，不计胜负。请重新准备。"
	case "again":
		if r.Phase != "result" {
			return illegal
		}
		// Release only seats explicitly vacated, never a disconnected participant.
		if c.ReleaseLeft {
			for i := len(r.Members); i > 0; i-- {
				if r.Members[i-1].Session == "" && i != r.Host {
					r.remove(i)
				}
			}
		}
		r.lobby()
		r.Locked = !c.Unlock
	case "close":
		if r.AdminPaused {
			return errors.New("请等待管理员恢复对局")
		}
		if len(c.Code) != 2 || !strings.HasSuffix(r.Code, strings.ToUpper(c.Code)) {
			return errors.New("房号已变更，请重新确认解散")
		}
		r.closeRoom()
	default:
		return illegal
	}
	return nil
}
