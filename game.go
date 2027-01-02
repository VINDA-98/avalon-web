package main

import (
	"crypto/rand"
	"errors"
	"fmt"
	"golang.org/x/text/unicode/norm"
	"math/big"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"
)

type Config struct {
	RoleVariety                                                   bool   `json:",omitempty"`
	Hunt                                                          string `json:",omitempty"`
	N, First                                                      int
	Twins, Lady, Early, Morgana, Assassin, Percy, Mordred, Oberon bool
}

var sizes = [6][]int{{2, 3, 2, 3, 3}, {2, 3, 4, 3, 4}, {2, 3, 3, 4, 4}, {3, 4, 4, 5, 5}, {3, 4, 4, 5, 5}, {3, 4, 4, 5, 5}}

const (
	merlin = "梅林"
	percy  = "派西维尔"
	knight = "忠臣"
	blueL  = "蓝兰斯洛特"
	redL   = "红兰斯洛特"
	witch  = "莫甘娜"
	killer = "刺客"
	hidden = "莫德雷德"
	loner  = "奥伯伦"
	minion = "爪牙"
)

func (c Config) deck() ([]string, error) {
	switch c.Hunt {
	case "", "classic", "continuous", "hunt":
	default:
		return nil, errors.New("请选择有效的终局刺杀模式")
	}
	if c.N < 5 || c.N > 10 || c.First < 0 || c.First > c.N {
		return nil, errors.New("请检查人数和首任队长")
	}
	if c.N < 7 && (c.Twins || c.Lady) {
		return nil, errors.New("双兰与湖中女神需至少 7 人，请先关闭相应扩展")
	}
	if !c.Assassin && !c.Morgana {
		return nil, errors.New("请保留刺客或莫甘娜")
	}
	if c.Percy && !c.Morgana {
		return nil, errors.New("派西维尔需要莫甘娜在场")
	}
	redN := []int{2, 2, 3, 3, 3, 4}[c.N-5]
	b, r := []string{merlin}, []string{}
	if c.Percy {
		b = append(b, percy)
	}
	if c.Twins {
		b = append(b, blueL)
		r = append(r, redL)
	}
	if c.Morgana {
		r = append(r, witch)
	}
	if c.Assassin {
		r = append(r, killer)
	}
	if c.Mordred {
		r = append(r, hidden)
	}
	if c.Oberon {
		r = append(r, loner)
	}
	if len(r) > redN {
		return nil, fmt.Errorf("本局最多 %d 名红方，请减少角色", redN)
	}
	for len(r) < redN {
		r = append(r, minion)
	}
	for len(b) < c.N-redN {
		b = append(b, knight)
	}
	return append(b, r...), nil
}
func drawTicket(total int64) int64 {
	x, err := rand.Int(rand.Reader, big.NewInt(total))
	if err != nil {
		panic(err)
	}
	return x.Int64()
}
func random(n int) int {
	return int(drawTicket(int64(n)))
}
func shuffle[T any](xs []T) {
	for i := len(xs) - 1; i > 0; i-- {
		j := random(i + 1)
		xs[i], xs[j] = xs[j], xs[i]
	}
}
func cleanName(s string) string { return cleanLabel(s, 4) }
func cleanLabel(s string, max int) string {
	s = strings.TrimSpace(norm.NFKC.String(s))
	if len(s) == 0 || utf8.RuneCountInString(s) > max || strings.IndexFunc(s, func(c rune) bool { return !unicode.IsPrint(c) || unicode.Is(unicode.Cf, c) }) >= 0 {
		return ""
	}
	return s
}

// A surviving player can review their own snapshot during lineup adjustments.
// The record follows the member, never the chair or a mutable display name.
type LakeMemory struct {
	Reading
	Name    string
	Swapped bool
}

type Member struct {
	LastCheck          *LakeMemory `json:",omitempty"`
	NextReady          bool        `json:",omitempty"`
	Vacant             bool        `json:",omitempty"`
	Name, Session, Tab string
	Avatar             int
	Ready              bool
}
type Proposal struct {
	Quest, Leader, Try int
	Team, Yes, No      []int
	Pass               bool
	Result             string
	Fails              int
}
type Reading struct {
	Quest, From, To int
	Red             bool
}
type Room struct {
	SeatRequests                             []SeatRequest `json:",omitempty"`
	AdminPaused                              bool          `json:",omitempty"`
	PausedAt                                 int64         `json:",omitempty"`
	CreatedAt                                int64         `json:",omitempty"`
	Title                                    string
	ID, Code, Invite, Hash                   string
	Rev, Stage, Game                         int
	Host, Deputy, Offer                      int
	Locked, Paused                           bool
	HostAway                                 bool
	Notice                                   string
	NoticeRev                                int
	Config                                   Config
	Members                                  []Member
	Spectators                               []Spectator
	WatchEnabled                             bool
	BlockedWatch                             []WatchBlock `json:",omitempty"`
	Attempts                                 []int        `json:",omitempty"`
	DefaultPassword                          bool         `json:",omitempty"`
	Observed                                 []string
	ObservedAccounts                         []string
	Speaker                                  int
	Ops                                      []string
	Phase                                    string
	Roles                                    []string
	Plan                                     []bool
	Flipped                                  bool
	Quest, Leader, Rejected, Blue, Red, Lady int
	Holders                                  []int
	Checks                                   []Reading
	Team                                     []int
	Votes                                    map[int]bool
	History                                  []Proposal
	Assailant, Target                        int
	EarlyUsed                                bool
	Winner, Reason                           string
}
type Command struct {
	runs                                                  []roleRun // resolved by the server, never supplied by the caller
	DefaultPassword                                       bool
	Game                                                  *int
	CacheID                                               string `json:",omitempty"`
	Kind, Name, Pass, Key, Code, Op, Room, Title, NewPass string
	Seat, Other, Stage, Rev                               int
	ReleaseLeft, Unlock                                   bool
	Team                                                  []int
	Value                                                 bool
	Config                                                Config
}

func (r *Room) seat(sid string) int {
	if sid != "" {
		for i, p := range r.Members {
			if p.Session == sid {
				return i + 1
			}
		}
	}
	return 0
}
func (r *Room) has(i int) bool { return i > 0 && i <= len(r.Members) && !r.Members[i-1].Vacant }
func (r *Room) resetReady() {
	r.SeatRequests = nil
	for i := range r.Members {
		r.Members[i].Ready = false
	}
	r.Stage++
	r.Offer = 0
}
func (r *Room) next(s string) { r.Phase = s; r.Stage++; r.Votes = map[int]bool{} }
func (r *Room) lobby() {
	*r = Room{DefaultPassword: r.DefaultPassword, CreatedAt: r.CreatedAt, Speaker: r.Speaker, Title: r.Title, ID: r.ID, Rev: r.Rev, Code: r.Code, Hash: r.Hash, Invite: r.Invite, Config: r.Config, Members: r.Members, Spectators: r.Spectators, WatchEnabled: r.WatchEnabled, Host: r.Host, Deputy: r.Deputy, Locked: r.Locked, Stage: r.Stage, Game: r.Game, Phase: "lobby", Ops: r.Ops}
	r.resetReady()
	for i := range r.Members {
		r.Members[i].NextReady = false
	}
}
func initialRed(role string) bool {
	return role != knight && role != merlin && role != percy && role != blueL
}
func (r *Room) red(i int) bool {
	role := r.Roles[i-1]
	return initialRed(role) != (r.Flipped && (role == redL || role == blueL))
}
func (r *Room) assassin() int {
	if i := slices.Index(r.Roles, killer); i >= 0 {
		return i + 1
	}
	return slices.Index(r.Roles, witch) + 1
}
func (r *Room) threshold() int {
	if r.Quest == 4 && r.Config.N >= 7 {
		return 2
	}
	return 1
}
func (r *Room) canFail(i int) bool { return r.red(i) }
func (r *Room) canSucceed(i int) bool {
	role := r.Roles[i-1]
	return !r.red(i) || role != redL && role != blueL
}
func (r *Room) deal(runs ...roleRun) error {
	deck, e := r.Config.deck()
	if e != nil {
		return e
	}
	if r.Config.RoleVariety && len(runs) == len(deck) {
		deck = variedDeal(deck, runs, drawTicket)
	} else {
		shuffle(deck)
	}
	for i := range r.Members {
		r.Members[i].LastCheck = nil
	}
	r.Roles = deck
	r.Game++
	r.Locked = true
	r.Leader = r.Config.First
	if r.Leader == 0 {
		r.Leader = random(len(deck)) + 1
	}
	if r.Config.Lady {
		r.Lady = (r.Leader+len(deck)-2)%len(deck) + 1
		r.Holders = []int{r.Lady}
	}
	if r.Config.Twins {
		p := []bool{true, true, false, false, false, false, false}
		shuffle(p)
		r.Plan = p[:5]
	}
	r.Notice = ""
	r.Offer = 0
	r.SeatRequests = nil
	r.next("deal")
	return nil
}
func (r *Room) begin() {
	if r.Quest > 0 {
		r.Leader = r.Leader%r.Config.N + 1
	}
	r.Quest++
	r.Team = nil
	r.Rejected = 0
	if r.Config.Twins && r.Plan[r.Quest-1] {
		r.Flipped = !r.Flipped
	}
	r.next("propose")
}
func (r *Room) afterLady() {
	if r.Quest == 2 && r.Config.Early {
		r.next("early")
	} else {
		r.begin()
	}
}
func (r *Room) finish(w, reason string) { r.Winner = w; r.Reason = reason; r.next("result") }
func (r *Room) resolveMission() {
	h := &r.History[len(r.History)-1]
	for _, v := range r.Votes {
		if !v {
			h.Fails++
		}
	}
	if h.Fails >= r.threshold() {
		r.Red++
		h.Result = "失败"
	} else {
		r.Blue++
		h.Result = "成功"
	}
	r.Team = nil
	switch {
	case r.Red == 3:
		r.finish("红", "三次任务失败")
	case r.Blue == 3:
		r.Assailant = r.assassin()
		r.next("kill")
	case r.Config.Lady && r.Quest >= 2 && r.Quest <= 4:
		r.next("lady")
	default:
		r.afterLady()
	}
}
func (r *Room) resolveTeam() {
	h := Proposal{Quest: r.Quest, Try: r.Rejected + 1, Leader: r.Leader, Team: slices.Clone(r.Team)}
	for i := 1; i <= r.Config.N; i++ {
		if r.Votes[i] {
			h.Yes = append(h.Yes, i)
		} else {
			h.No = append(h.No, i)
		}
	}
	h.Pass = len(h.Yes) > r.Config.N/2
	r.History = append(r.History, h)
	if h.Pass {
		r.next("mission")
		return
	}
	r.Rejected++
	r.Team = nil
	if r.Rejected == 5 {
		r.finish("红", "同一任务连续五次组队被否决")
		return
	}
	r.Leader = r.Leader%r.Config.N + 1
	r.next("propose")
}

var illegal = errors.New("当前不能执行这项操作，请查看最新桌面")

func (r *Room) play(me int, c Command) error {
	if !r.has(me) || r.Paused || r.Stage != c.Stage || r.Phase != c.Kind {
		return illegal
	}
	if _, ok := r.Votes[me]; ok {
		return errors.New("你的选择已锁定")
	}
	switch r.Phase {
	case "deal", "early":
		if r.Phase == "early" && c.Value {
			if r.assassin() != me {
				return illegal
			}
			r.Assailant = me
			r.EarlyUsed = true
			r.next("kill")
			return nil
		}
		r.Votes[me] = true
		if len(r.Votes) == r.Config.N {
			r.begin()
		}
	case "propose":
		if r.Leader != me || len(c.Team) != sizes[r.Config.N-5][r.Quest-1] {
			return illegal
		}
		for i, s := range c.Team {
			if !r.has(s) || slices.Contains(c.Team[:i], s) {
				return illegal
			}
		}
		r.Team = slices.Clone(c.Team)
		slices.Sort(r.Team)
		r.next("vote")
	case "vote":
		r.Votes[me] = c.Value
		if len(r.Votes) == r.Config.N {
			r.resolveTeam()
		}
	case "mission":
		if !slices.Contains(r.Team, me) || c.Value && !r.canSucceed(me) || !c.Value && !r.canFail(me) {
			return illegal
		}
		r.Votes[me] = c.Value
		if len(r.Votes) == len(r.Team) {
			r.resolveMission()
		}
	case "lady":
		if me != r.Lady || !r.has(c.Seat) || slices.Contains(r.Holders, c.Seat) {
			return illegal
		}
		r.Checks = append(r.Checks, Reading{r.Quest, me, c.Seat, r.red(c.Seat)})
		r.Lady = c.Seat
		r.Holders = append(r.Holders, c.Seat)
		r.next("read")
	case "read":
		if r.Checks[len(r.Checks)-1].From != me {
			return illegal
		}
		r.afterLady()
	case "kill":
		if me != r.Assailant || !r.has(c.Seat) || c.Seat == me || slices.Contains(r.Attempts, c.Seat) || (!r.EarlyUsed && r.red(c.Seat)) {
			return illegal
		}
		r.Attempts = append(r.Attempts, c.Seat)
		hit := r.Roles[c.Seat-1] == merlin
		if !r.EarlyUsed && (r.Config.Hunt == "continuous" || r.Config.Hunt == "hunt") {
			if !hit {
				// A fresh stage rejects replays even when the phase stays "kill".
				r.next("kill")
				return nil
			}
			r.Target = c.Seat
			switch {
			case r.Config.Hunt == "hunt":
				r.finish("", fmt.Sprintf("第 %d 刀找到梅林 · 不计阵营胜负", len(r.Attempts)))
			case len(r.Attempts) > 1:
				r.finish("蓝", "首刀未命中梅林")
			default:
				r.finish("红", "首刀命中梅林")
			}
			return nil
		}
		r.Target = c.Seat
		if hit {
			r.finish("红", "刺中梅林")
		} else {
			r.finish("蓝", "刺杀未命中梅林")
		}
	default:
		return illegal
	}
	return nil
}

type Hint struct {
	Seat int
	What string
}
type Secret struct {
	LastCheck                          *LakeMemory `json:",omitempty"`
	Allies                             []Hint      `json:",omitempty"`
	Role                               string
	Red, Assassin, Held, Success, Fail bool
	Hints                              []Hint
	Checks                             []Reading
}

func (r *Room) private(i int) Secret {
	role := r.Roles[i-1]
	s := Secret{Role: role, Red: r.red(i), Assassin: r.assassin() == i, Held: slices.Contains(r.Holders, i)}
	for j, k := range r.Roles {
		if i == j+1 {
			continue
		}
		if r.Phase == "kill" && !r.EarlyUsed && i == r.Assailant && r.red(j+1) {
			label := k
			if k == redL || k == blueL {
				label = "当前红兰"
			}
			s.Allies = append(s.Allies, Hint{j + 1, label})
		}
		hint := ""
		switch {
		case role == merlin && initialRed(k) && k != hidden:
			hint = "初始红方"
		case role == percy && (k == merlin || k == witch):
			hint = "梅林候选"
		case initialRed(role) && role != loner && role != redL && initialRed(k) && k != loner:
			hint = "初始队友"
			if k == redL {
				hint = "初始红兰"
			} else if role == killer && k == witch {
				// The fallback assassination right does not grant the killer's sight.
				hint = witch
			}
		}
		if hint != "" {
			s.Hints = append(s.Hints, Hint{j + 1, hint})
		}
	}
	for _, v := range r.Checks {
		if v.From == i {
			s.Checks = append(s.Checks, v)
		}
	}
	if r.Phase == "mission" && slices.Contains(r.Team, i) {
		s.Success = r.canSucceed(i)
		s.Fail = r.canFail(i)
	}
	return s
}
