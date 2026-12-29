import { ref, watch } from "vue";
import { table, type Table, type RecordItem } from "./client";
import {
  announce,
  forget,
  stop,
  sound,
  defaultVoice,
  rememberPhase,
} from "./audio";

// Only the public, server-confirmed snapshot may drive the narrator or the vote recap.
export function publicTimeline(t: Table) {
  const events: string[] = [];
  t.Plan?.forEach((flip, i) => {
    if (flip && i < t.Quest)
      events.push("任务 " + (i + 1) + " 前 · 双兰转换阵营");
  });
  t.Holders?.forEach((seat, i) => {
    if (i)
      events.push(
        "任务 " +
          (i + 1) +
          " 后 · " +
          t.Holders![i - 1] +
          " 号将女神传给 " +
          seat +
          " 号",
      );
  });
  events.sort();
  if (t.Assailant)
    events.push(
      (t.EarlyUsed ? "提前" : "终局") +
        "刺杀 · " +
        t.Assailant +
        " 号执行" +
        (t.Target ? "，目标 " + t.Target + " 号" : ""),
    );
  if (t.Winner) events.push(t.Reason + " · " + t.Winner + "方胜利");
  return events;
}
function proposal(h: RecordItem) {
  return {
    team: h.Team,
    yes: h.Yes || [],
    no: h.No || [],
    pass: h.Pass,
    quest: h.Quest,
    leader: h.Leader,
    attempt: h.Try,
    success: h.Result ? h.Result === "成功" : undefined,
    fails: h.Result ? h.Fails : undefined,
  };
}
export function publicBoard(t: Table) {
  return {
    people: t.Members.map((p) => ({
      name: p.Name,
      id: p.Avatar,
      ready: p.Ready,
    })),
    history: t.History?.map(proposal) || [],
    diary: publicTimeline(t),
    plan: t.Plan || [],
    chain: t.Holders || [],
    team: t.Team || [],
    leader: t.Leader,
    quest: t.Quest,
    blue: t.Blue,
    red: t.Red,
    winner: t.Winner,
    target: t.Target,
    reason: t.Reason,
    early: t.EarlyUsed,
    host: t.Host,
    code: t.Code,
    locked: t.Locked,
    rejects: t.Rejected,
  };
}
export const recap = ref<"" | "ballot" | "quest">("");
export function advance() {
  recap.value = "";
}

// Hold until local dismissal or the next server stage, even during a long announcement.
// It is local presentation only. Never hold up other seats or send a synthetic action.
function showRecap(kind: "ballot" | "quest") {
  recap.value = kind;
}
export function phaseCues(t: Table, previous?: Table) {
  const ids: string[] = [];
  const details = sound.mode !== "精简",
    help = sound.mode === "新手";

  const h = t.History?.at(-1);
  const size = t.Sizes[t.Quest - 1];
  if (previous && h) {
    if ((previous.History?.length || 0) !== t.History!.length && details) {
      const yes = h.Yes?.length || 0;
      ids.push(
        t.Config.N === 8
          ? "vote" + yes
          : "text:" + yes + "票赞成，" + (t.Config.N - yes) + "票反对。",
      );
    }
    if (
      h.Result &&
      !previous.History?.at(-1)?.Result &&
      previous.Phase === "mission"
    ) {
      if (details)
        ids.push(
          h.Team.length >= 3
            ? "t" + h.Team.length + "_" + h.Fails
            : "text:" +
                (h.Team.length - h.Fails) +
                "张成功牌，" +
                h.Fails +
                "张失败牌。",
        );
      ids.push(h.Result === "成功" ? "success" : "failure");
    }
  }
  switch (t.Phase) {
    case "deal":
      ids.push("welcome");
      break;
    case "propose":
      if (t.Rejected) {
        ids.push("reject");
        if (t.Rejected === 4) ids.push("last");
      } else {
        if (t.Quest === 1) ids.push("begins");
        if (t.Plan?.[t.Quest - 1]) ids.push("swap");
        else if (t.Plan && help) ids.push("same");
        if (details)
          ids.push(
            size === [3, 4, 4, 5, 5][t.Quest - 1]
              ? "q" + t.Quest
              : "text:第" + t.Quest + "次任务开始，选出" + size + "名队员。",
          );
        if (t.Threshold === 2) ids.push("two");
      }
      ids.push(
        t.Leader <= 8
          ? "lead" + t.Leader
          : "text:请" + t.Leader + "号队长组队。",
      );
      if (help) ids.push("tipTeam");
      break;
    case "vote":
      if (details && t.Team)
        ids.push(
          "roster",
          ...t.Team.map((i) => (i <= 8 ? "seat" + i : "text:" + i + "号。")),
          "ballot",
        );
      else ids.push("vote");
      if (help)
        ids.push(
          [8, 9].includes(t.Config.N)
            ? "tipVote"
            : "text:至少" +
                (Math.floor(t.Config.N / 2) + 1) +
                "票赞成，队伍才能通过。",
        );
      break;
    case "mission":
      ids.push("pass");
      if (help) ids.push("tipTask");
      break;
    case "lady":
      ids.push("lady");
      ids.push(
        t.Lady <= 8
          ? "lady" + t.Lady
          : "text:请" + t.Lady + "号玩家选择查验对象。",
      );
      if (help) ids.push("tipLady");
      break;
    case "read":
      ids.push(
        t.Lady <= 8
          ? "give" + t.Lady
          : "text:查验完成，湖中女神已传给" + t.Lady + "号玩家。",
      );
      break;
    case "early":
      ids.push("early");
      break;
    case "kill":
      ids.push(t.EarlyUsed ? "assassinate" : "final");
      if (help) ids.push("tipKill");
      break;
    case "result":
      ids.push(
        t.Target
          ? t.Winner === "红"
            ? "redwin"
            : "bluewin"
          : t.Red === 3
            ? "failWin"
            : "rejectWin",
      );
      break;
  }
  return ids;
}
export function hostRound() {
  watch(
    table,
    (t, old) => {
      if (!t || t.Spectating || !t.Control || t.Paused) {
        advance();
        stop();
        if (!t || t.Spectating) forget();
        return;
      }
      defaultVoice(t.Me === t.Host);
      if (
        t.ID !== old?.ID ||
        t.Game !== old.Game ||
        (t.Phase === "lobby" && old.Phase !== "lobby")
      ) {
        advance();
        forget();
      }
      if (t.Phase === "lobby") return;
      if (old?.ID === t.ID && t.Stage === old.Stage && old.Control) return;
      advance();
      const prev = old?.ID === t.ID && old.Game === t.Game ? old : undefined;
      const h = t.History?.at(-1);
      if (
        prev?.Phase === "vote" &&
        t.Stage === prev.Stage + 1 &&
        h &&
        t.Phase !== "result" &&
        t.History?.length !== (prev.History?.length || 0)
      )
        showRecap("ballot");
      if (prev?.Phase === "mission" && t.Stage === prev.Stage + 1 && h?.Result)
        showRecap("quest");
      // Refresh, foreground recovery and tab takeover must not repeat an announcement.
      const live =
        !!old &&
        old.ID === t.ID &&
        old.Control &&
        !old.Paused &&
        t.Stage === old.Stage + 1;
      const cues = phaseCues(t, live ? prev : undefined);
      if (live) void announce(cues);
      else rememberPhase(cues);
    },
    { immediate: true },
  );
}
