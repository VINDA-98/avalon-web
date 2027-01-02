package main

import (
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"
)

type MemberView struct {
	NextReady     bool `json:",omitempty"`
	Vacant        bool `json:",omitempty"`
	Name          string
	Avatar        int
	Ready, Online bool
	BallotCast    bool   `json:",omitempty"`
	Left          bool   `json:",omitempty"`
	Role          string `json:",omitempty"`
	Color         string `json:",omitempty"`
}

// Relative time prevents a mis-set device clock from hiding a fresh invitation.
type seatInvitation struct {
	From, To  int
	ID        string
	Remaining int64
}
type View struct {
	CanReview                                                                                                                        bool            `json:",omitempty"`
	NextSeats                                                                                                                        []int           `json:",omitempty"`
	PendingConfirmations                                                                                                             []int           `json:",omitempty"`
	SeatRequest                                                                                                                      *seatInvitation `json:",omitempty"`
	AdminPaused                                                                                                                      bool            `json:",omitempty"`
	Speaker                                                                                                                          int
	Title                                                                                                                            string
	NoticeRev                                                                                                                        int    `json:",omitempty"`
	Recording                                                                                                                        string `json:",omitempty"`
	Spectating                                                                                                                       bool
	Spectators                                                                                                                       []SpectatorView
	WatchEnabled                                                                                                                     bool
	PendingActions                                                                                                                   []int    `json:",omitempty"`
	Attempts                                                                                                                         []int    `json:",omitempty"`
	BlockedWatch                                                                                                                     []string `json:",omitempty"`
	DefaultPassword                                                                                                                  bool     `json:",omitempty"`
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
	v.CanReview = control && r.Phase == "lobby" && r.has(me) && r.Members[me-1].LastCheck != nil
	if control {
		if q := r.requestFor(me); q != nil {
			v.SeatRequest = &seatInvitation{From: q.From, To: q.To, ID: q.ID, Remaining: max(0, q.Until*1000-time.Now().UnixMilli())}
		}
	}
	v.AdminPaused = r.AdminPaused
	v.DefaultPassword = r.DefaultPassword
	if r.Phase == "kill" || r.Phase == "result" {
		v.Attempts = slices.Clone(r.Attempts)
	}
	v.WatchEnabled = r.watchEnabled()
	v.Speaker = r.Speaker
	if !v.Spectating {
		v.NoticeRev = r.NoticeRev
	}
	v.Parked = me == r.Host && r.HostAway
	if v.Control && me == r.Host && !v.Parked {
		v.Invite = r.Invite
		for _, b := range r.BlockedWatch {
			v.BlockedWatch = append(v.BlockedWatch, b.Name)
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
		if p.Vacant {
			v.Members = append(v.Members, MemberView{Vacant: true})
			continue
		}
		m := MemberView{NextReady: r.Phase == "result" && p.NextReady, Name: p.Name, Avatar: p.Avatar, Ready: p.Ready, Online: a.online(p.Session, a.policy().Offline)}
		// Only these two phases ask every player for an acknowledgement.
		// Delivery receipts, opening a card and spectator seats do not count.
		if r.Phase == "deal" || r.Phase == "early" {
			if _, confirmed := r.Votes[j+1]; !confirmed {
				v.PendingConfirmations = append(v.PendingConfirmations, j+1)
			}
		}
		// Only the receipt is public. A negative selection is still a submission.
		if r.Phase == "vote" || (r.Phase == "mission" && slices.Contains(r.Team, j+1)) {
			if _, done := r.Votes[j+1]; !done {
				v.PendingActions = append(v.PendingActions, j+1)
			}
		}
		// Keep the legacy indicator for pre-upgrade clients.
		if r.Phase == "vote" && !m.Online {
			_, m.BallotCast = r.Votes[j+1]
		}
		m.Left = p.Session == "" && me == r.Host && control && (r.Phase == "lobby" || r.Phase == "result")
		if r.Phase == "result" && p.Session != "" {
			v.NextSeats = append(v.NextSeats, j+1)
		}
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
	if r.Locked || r.seated() >= r.Config.N || r.Phase != "lobby" {
		return errors.New("房间已锁定或满员，请刷新大厅")
	}
	if name == "" || r.named(name) > 0 || r.watchingName(name) {
		return errors.New("本桌已有同名玩家，请先在大厅「我的账号」修改昵称")
	}
	av := 1
	for slices.ContainsFunc(r.Members, func(m Member) bool { return m.Avatar == av }) {
		av++
	}
	seat := 1
	for r.has(seat) {
		seat++
	}
	r.put(seat, Member{Name: name, Session: sid, Tab: tab, Avatar: av})
	// Appending a new seat changes neither the existing positions nor the rules.
	r.Stage++
	r.Offer = 0
	return nil
}

// Keep numbered chairs stable, including when a vacated chair is released
// between games. put trims only trailing empty chairs.
func (r *Room) remove(i int) {
	if r.Deputy == i {
		r.Deputy = 0
	}
	if r.Speaker == i {
		r.Speaker = 0
	}
	r.put(i, Member{Vacant: true})
	r.resetReady()
}
func (r *Room) transfer(i int) {
	r.Members[i-1].NextReady = false
	r.Host = i
	r.HostAway = false
	r.Deputy = 0
	r.Offer = 0
	r.NoticeRev = r.Rev + 1
	r.Notice = fmt.Sprintf("%d 号已接任房主", i)
}
func (r *Room) rotate() {
	r.Code = shortCode()
	r.Invite = token(24)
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
	if r.Members[me-1].Tab != tab || r.Stage != c.Stage || (c.Game != nil && *c.Game != r.Game) {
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
			r.SeatRequests = slices.DeleteFunc(r.SeatRequests, func(q SeatRequest) bool { return q.From == me || q.To == me })
		}
		if r.HostAway {
			r.Offer = 0
		}
		return nil
	case "move", "inviteSwap", "replySwap":
		return a.adjustSeat(r, me, c)
	case "nextReady":
		if owner || r.Phase != "result" || r.Members[me-1].Session == "" {
			return illegal
		}
		r.Members[me-1].NextReady = c.Value
		return nil
	case "ready":
		if r.Phase != "lobby" {
			return illegal
		}
		r.Members[me-1].Ready = c.Value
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
	case "watchMode", "allowSpectator", "removeSpectator":
		return r.manageSpectators(c)
	case "config":
		if r.Phase != "lobby" || c.Config.N < len(r.Members) {
			return errors.New("请先将高号位玩家调整到新人数范围内的座位")
		}
		if _, e := c.Config.deck(); e != nil {
			return e
		}
		r.Config = c.Config
		r.resetReady()
	case "swap":
		if r.Phase != "lobby" || !r.has(c.Seat) || c.Other < 1 || c.Other > r.Config.N || c.Seat == c.Other {
			return illegal
		}
		r.exchange(c.Seat, c.Other, false)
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
		r.Hash = newHash
		r.DefaultPassword = c.DefaultPassword
	case "rotate":
		r.rotate()
	case "start", "rematch":
		fast := c.Kind == "rematch"
		if fast && (r.Phase != "result" || c.Game == nil) || !fast && r.Phase != "lobby" {
			return illegal
		}
		if r.Paused || r.AdminPaused || len(r.Members) != r.Config.N || r.seated() != r.Config.N {
			return illegal
		}
		offline := a.policy().Offline
		for j, p := range r.Members {
			ready := p.Ready
			if fast {
				ready = j+1 == me || p.NextReady
			}
			if !ready || !a.online(p.Session, offline) {
				return errors.New("需要全员在线且已准备")
			}
		}
		if fast {
			// Reset and deal under the same room lock. Never publish a lobby frame.
			// A vacated result seat still has a name but no active session.
			r.lobby()
		}
		return r.deal(c.runs...)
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
		// Snapshot the old target before any vacated chairs are removed.
		for _, check := range r.Checks {
			m := &r.Members[check.From-1]
			if m.Session == "" {
				continue
			}
			swapped := r.Config.Twins && slices.Contains(r.Plan[check.Quest:r.Quest], true)
			m.LastCheck = &LakeMemory{check, r.Members[check.To-1].Name, swapped}
		}
		// Release only seats explicitly vacated, never a disconnected participant.
		if c.ReleaseLeft {
			for i := len(r.Members); i > 0; i-- {
				if r.Members[i-1].Session == "" && i != r.Host {
					r.remove(i)
				}
			}
		}
		prepared := make([]bool, len(r.Members))
		for j, p := range r.Members {
			prepared[j] = p.NextReady && p.Session != ""
		}
		r.lobby()
		for j, v := range prepared {
			r.Members[j].Ready = v
		}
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
