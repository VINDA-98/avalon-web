import { ref, watch, onUnmounted } from "vue";
import { connected, table, type Table, type RecordItem } from "./client";
import { ballotID } from "./cues";
import { announce, forget, stop, defaultVoice, rememberPhase } from "./audio";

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
export const swapEvent = ref("");
let swapAfterRecap = false;
export function swapID(t: Table) {
  return [t.ID, t.Game, t.Quest].join("/");
}
export function advance() {
  recap.value = "";
  if (swapAfterRecap) {
    swapAfterRecap = false;
    const t = table.value;
    if (
      t &&
      t.Control &&
      !t.Paused &&
      t.Phase === "propose" &&
      connected.value
    ) {
      swapEvent.value = swapID(t);
      announce(["swap"]);
    }
  }
}

// Hold until local dismissal or the next server stage, even during a long announcement.
// It is local presentation only. Never hold up other seats or send a synthetic action.
function showRecap(kind: "ballot" | "quest") {
  recap.value = kind;
}
export function phaseCues(t: Table, previous?: Table) {
  const ids: string[] = [];

  const h = t.History?.at(-1);
  if (previous && h) {
    const newBallot = (previous.History?.length || 0) !== t.History!.length;
    if (newBallot) {
      const yes = h.Yes?.length || 0;
      ids.push(ballotID(t.Config.N, yes));
      // A tied public ballot gets one aside, never after a fifth rejection.
      if (
        t.Phase === "propose" &&
        yes * 2 === t.Config.N &&
        !previous.History?.some((p) => (p.Yes?.length || 0) * 2 === t.Config.N)
      )
        ids.push("ask");
    }
    if (
      h.Result &&
      (newBallot ||
        (previous.Phase === "mission" && !previous.History?.at(-1)?.Result))
    )
      ids.push(h.Result === "成功" ? "success" : "failure");
  }
  // Multiple updates may coalesce into one view on a slow foreground tab.
  // Derive a completed transfer from public history only, never a private result.
  if (
    previous?.Holders?.length &&
    (t.Holders?.length || 0) > previous.Holders.length
  ) {
    if (previous.Phase !== "lady") ids.push("lake");
    if (t.Phase !== "read") ids.push("send");
  }
  // A delayed foreground snapshot can cross the start of a quest.
  if (
    previous &&
    previous.Quest < t.Quest &&
    t.Plan?.[t.Quest - 1] &&
    ["propose", "vote", "mission"].includes(t.Phase)
  )
    ids.push("swap");
  switch (t.Phase) {
    case "deal":
      ids.push("wind", "night", "recognize");
      break;

    case "vote":
      ids.push("vote");
      break;
    case "lady":
      ids.push("lake");
      break;
    case "read":
      ids.push("send");
      break;
    case "early":
      ids.push("early");
      break;
    case "kill":
      ids.push(t.EarlyUsed ? "assassinate" : "final", "bluff");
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
  let interrupted = document.hidden;
  const interrupt = () => {
    if (document.hidden) interrupted = true;
  };
  document.addEventListener("visibilitychange", interrupt);
  onUnmounted(() =>
    document.removeEventListener("visibilitychange", interrupt),
  );
  watch(
    connected,
    (ok) => {
      if (!ok) interrupted = true;
    },
    { flush: "sync" },
  );
  watch(
    table,
    (t, old) => {
      const continuous = !interrupted;
      interrupted = false;
      const pendingSwap = swapAfterRecap;
      if (
        t?.Stage !== old?.Stage ||
        !t?.Control ||
        t.Paused ||
        t.ID !== old?.ID
      )
        swapAfterRecap = false;
      if (!t || t.Parked || t.Spectating || !t.Control || t.Paused) {
        advance();
        stop();
        if (
          !t ||
          t.Parked ||
          t.Spectating ||
          !t.Control ||
          t.ID !== old?.ID ||
          t.Game !== old?.Game
        )
          forget();
        return;
      }
      defaultVoice(t.Me === (t.Speaker || t.Host));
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
        continuous &&
        !!old &&
        old.ID === t.ID &&
        old.Control &&
        !old.Paused &&
        (t.Stage === old.Stage + 1 ||
          (prev &&
            t.Stage > prev.Stage + 1 &&
            t.Stage <= prev.Stage + 3 &&
            (t.History?.length || 0) <= (prev.History?.length || 0) + 1));
      const cues = phaseCues(t, live ? prev : undefined);
      if (live) {
        if (
          pendingSwap &&
          t.Phase === "vote" &&
          prev?.Quest === t.Quest &&
          !cues.includes("swap")
        )
          cues.unshift("swap");
        // A quest recap hides the new round until its local continue button.
        if (recap.value === "quest" && cues.at(-1) === "swap") {
          swapAfterRecap = true;
          cues.pop();
        }
        if (cues.includes("swap")) swapEvent.value = swapID(t);
        announce(cues);
      } else rememberPhase(cues);
    },
    { immediate: true },
  );
}
