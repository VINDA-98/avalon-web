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
          " 号查验了 " +
          seat +
          " 号，女神传至 " +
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
        (t.Target && !t.Attempts?.length ? "，目标 " + t.Target + " 号" : ""),
    );
  t.Attempts?.forEach((seat, i) => {
    const final = t.Phase === "result" && t.Target === seat;
    const outcome = !final
      ? "未命中"
      : t.Members[seat - 1]?.Role === "梅林"
        ? "命中梅林"
        : "刺杀结束";
    events.push("第 " + (i + 1) + " 刀 · " + seat + " 号 · " + outcome);
  });
  if (t.Winner) events.push(t.Reason + " · " + t.Winner + "方胜利");
  else if (t.Phase === "result" && t.Reason) events.push(t.Reason);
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
export const recapDuration = ref(0);
export const swapEvent = ref("");
export const handoff = ref("");
let recapTimer = 0,
  swapAfterRecap = false;
function clearRecap() {
  clearTimeout(recapTimer);
  recap.value = "";
  swapAfterRecap = false;
}
function resetPresentation() {
  clearRecap();
  swapEvent.value = "";
  handoff.value = "";
}
export function swapID(t: Table) {
  return [t.ID, t.Game, t.Quest].join("/");
}
export function advance() {
  clearTimeout(recapTimer);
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

// A recap is local and bounded. Neither expiration nor skipping sends an action.
function showRecap(kind: "ballot" | "quest", h: RecordItem) {
  recapDuration.value =
    kind === "ballot"
      ? h.Pass
        ? 2800
        : 3200
      : h.Result === "成功"
        ? 3000
        : 3500;
  recap.value = kind;
  recapTimer = window.setTimeout(advance, recapDuration.value);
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
      // Dealing is immediate. Long introductions are available only as previews.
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
      if (!t.Attempts?.length)
        ids.push(t.EarlyUsed ? "assassinate" : "final", "bluff");
      else if (
        previous?.Phase === "kill" &&
        t.Attempts.length > (previous.Attempts?.length || 0)
      )
        ids.push("miss");
      break;
    case "result":
      if (
        !t.Winner ||
        (t.Config.Hunt === "continuous" && (t.Attempts?.length || 0) > 1)
      ) {
        // Finding Merlin later does not change the first verdict. The original
        // blue-win line explicitly says the last strike missed, so skip it.
        if (t.Target) ids.push("found");
        break;
      }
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
    interrupted = true;
    resetPresentation();
    stop();
  };
  onUnmounted(resetPresentation);
  watch(
    connected,
    (ok) => {
      if (!ok) interrupt();
    },
    { flush: "sync" },
  );
  watch(
    table,
    (t, old) => {
      const continuous = !interrupted && connected.value && !document.hidden;
      interrupted = false;
      if (!t || t.Parked || t.Spectating || !t.Control || t.Paused) {
        resetPresentation();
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
      // A fast rematch resets the lobby in memory without broadcasting it.
      const deal =
        old?.ID === t.ID &&
        t.Phase === "deal" &&
        old.Game + 1 === t.Game &&
        ((old.Phase === "lobby" && old.Stage + 1 === t.Stage) ||
          (old.Phase === "result" && old.Stage + 2 === t.Stage));
      const prev =
        old?.ID === t.ID && (old.Game === t.Game || deal) ? old : undefined;
      if (!prev || deal || t.Phase === "lobby") {
        resetPresentation();
        if (!prev || deal || prev.Phase !== "lobby") forget();
      }
      if (t.Phase === "lobby") return;
      if (
        prev &&
        t.Stage === prev.Stage &&
        prev.Control &&
        !prev.Paused &&
        !prev.Parked
      )
        return;
      const pendingSwap = swapAfterRecap;
      resetPresentation();
      const live =
        continuous &&
        prev?.Control &&
        !prev.Paused &&
        !prev.Parked &&
        (t.Stage === prev.Stage + 1 ||
          (t.Stage > prev.Stage + 1 &&
            t.Stage <= prev.Stage + 3 &&
            (t.History?.length || 0) <= (prev.History?.length || 0) + 1));
      if (!live) {
        rememberPhase(phaseCues(t));
        return;
      }
      const h = t.History?.at(-1);
      if (t.Stage === prev.Stage + 1 && h) {
        if (
          prev.Phase === "vote" &&
          t.Phase !== "result" &&
          t.History?.length !== (prev.History?.length || 0)
        )
          showRecap("ballot", h);
        if (prev.Phase === "mission" && h.Result) showRecap("quest", h);
      }
      if (
        t.Phase === "propose" &&
        prev.Leader &&
        t.Leader === (prev.Leader % t.Config.N) + 1
      )
        handoff.value = [t.ID, t.Game, t.Stage].join("/");
      const cues = phaseCues(t, prev);
      if (
        pendingSwap &&
        t.Phase === "vote" &&
        prev.Quest === t.Quest &&
        !cues.includes("swap")
      )
        cues.unshift("swap");
      // Queue conversion when the quest recap expires or is skipped.
      if (recap.value === "quest" && cues.at(-1) === "swap") {
        swapAfterRecap = true;
        cues.pop();
      }
      if (cues.includes("swap")) swapEvent.value = swapID(t);
      announce(cues);
    },
    { immediate: true },
  );
}
