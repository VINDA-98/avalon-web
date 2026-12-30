import layout from "./pack-layout.json" with { type: "json" };
// Seconds within the authenticated 48 kHz stereo recording. The two tracks never overlap.
export const recording = "zhufeng-packs-v1";
export type Cue = [
  text: string,
  effectAt: number,
  effectLength: number,
  voiceAt: number,
  voiceLength: number,
  gap: number,
];
const master: Record<string, Cue> = {
  wind: [
    "风往哪儿吹，我知道。人心嘛，难说。",
    0.1,
    1.054417,
    1.254417,
    3.951,
    0.09,
  ],
  night: [
    "天黑，请闭眼。各位兄弟姐妹们，猎杀，开始了。",
    5.305417,
    1.99,
    7.395417,
    6.442,
    0.16,
  ],
  recognize: [
    "请私下确认自己的身份。",
    13.937417,
    0.577792,
    14.615208,
    2.609187,
    0.09,
  ],
  vote: ["确认组队信息，请投票。", 17.324396, 0.76, 18.184396, 2.528104, 0.09],
  cnt0: [
    "零票赞成，八票反对。组队未通过。",
    20.8125,
    0.83,
    21.7425,
    3.683,
    0.09,
  ],
  cnt1: [
    "一票赞成，七票反对。组队未通过。",
    20.8125,
    0.83,
    25.5255,
    3.725,
    0.09,
  ],
  cnt2: [
    "两票赞成，六票反对。组队未通过。",
    20.8125,
    0.83,
    29.3505,
    3.605,
    0.09,
  ],
  cnt3: [
    "三票赞成，五票反对。组队未通过。",
    20.8125,
    0.83,
    33.0555,
    3.705,
    0.09,
  ],
  cnt4: [
    "四票赞成，四票反对。组队未通过。",
    20.8125,
    0.83,
    36.8605,
    3.934,
    0.09,
  ],
  cnt5: ["五票赞成，三票反对。组队通过。", 40.8945, 0.56, 41.5545, 3.675, 0.09],
  cnt6: ["六票赞成，两票反对。组队通过。", 40.8945, 0.56, 45.3295, 3.77, 0.09],
  cnt7: ["七票赞成，一票反对。组队通过。", 40.8945, 0.56, 49.1995, 3.465, 0.09],
  cnt8: ["八票赞成，零票反对。组队通过。", 40.8945, 0.56, 52.7645, 3.47, 0.09],
  success: ["任务成功。", 56.3345, 1.26, 57.6945, 1.272, 0.09],
  failure: ["任务失败。", 59.0665, 1.06, 60.2265, 1.4, 0.09],
  lake: ["湖中女神阶段开始。", 61.7265, 1.45, 63.2765, 1.604937, 0.09],
  send: ["湖中女神已传递。", 64.981437, 0.633042, 65.714479, 1.588104, 0.09],
  early: [
    "请各位玩家，确认身份信息。",
    67.402583,
    0.682937,
    68.185521,
    2.634187,
    0.09,
  ],
  swap: [
    "兰斯洛特，本轮转换阵营。",
    70.919708,
    1.670229,
    72.689937,
    2.526438,
    0.09,
  ],
  ask: ["这一票，你信谁？", 75.316375, 0.46, 75.876375, 1.685, 0.09],
  final: [
    "蓝方已完成三次任务，进入最终刺杀阶段。",
    77.661375,
    1.692313,
    79.453688,
    4.104,
    0.09,
  ],
  assassinate: [
    "刺杀已发动。请各位玩家进行讨论。",
    83.657687,
    1.22,
    84.977688,
    3.512167,
    0.09,
  ],
  bluff: [
    "别急。说谎的人，总会露出破绽。",
    88.589854,
    0.36,
    89.049854,
    3.8,
    0.09,
  ],
  redwin: [
    "刺杀命中梅林，红方获得胜利。",
    92.949854,
    1.361708,
    94.411563,
    3.468062,
    0.09,
  ],
  bluewin: [
    "刺杀未命中梅林，蓝方获得胜利。",
    97.979625,
    1.569896,
    99.649521,
    3.431062,
    0.09,
  ],
  failWin: [
    "三次任务失败，红方获得胜利。",
    59.0665,
    1.06,
    103.180583,
    3.232,
    0.09,
  ],
  rejectWin: [
    "连续五次组队未通过，红方获得胜利。",
    20.8125,
    0.83,
    106.512583,
    3.978,
    0.09,
  ],
  yes: ["组队通过。", 40.8945, 0.56, 47.8895, 1.21, 0.09],
  no: ["组队未通过。", 20.8125, 0.83, 39.5005, 1.294, 0.09],
};

export type Part = keyof typeof layout;
export const parts = Object.keys(layout) as Part[];
export function partOf(id: string): Part {
  if (["wind", "night", "recognize"].includes(id)) return "A";
  if (["vote", "swap"].includes(id)) return "B";
  if (/^(cnt|yes|no|ask)/.test(id)) return "C";
  if (["success", "failure", "lake", "send", "early"].includes(id)) return "D";
  return "E";
}
function offset(part: Part, at: number, len: number, source = 0) {
  let base = 0;
  for (const [from, to, input = 0] of layout[part]) {
    if (input === source && at >= from && at + len <= to)
      return base + at - from;
    base += to - from;
  }
  throw Error("片段超出音频包 " + part);
}
export const cues: Record<string, Cue> = {};
for (const [id, [text, f, fx, v, voice, gap]] of Object.entries(master)) {
  const p = partOf(id);
  cues[id] = [text, offset(p, f, fx), fx, offset(p, v, voice), voice, gap];
}

// Reuse the original host's complete clauses from the authorized C pack.
// Cut only in the 95 ms and 260 ms pauses in the master. Times are seconds.
type Clip = [offset: number, length: number];
const affirmative: Clip[] = [
  1.036, 1.05, 1.06, 1.1, 1.189, 1.025, 1.09, 1.065, 0.97,
].map((len, yes) => [cues["cnt" + yes][3], len]);
const negative: Clip[] = [1.002, 1.03, 0.9, 0.96, 1.1, 1.12, 1.15, 0.87, 0.97]
  .map(
    (len, yes) =>
      [affirmative[yes][0] + affirmative[yes][1] + 0.095, len] as Clip,
  )
  .reverse();
// The second source appends four clauses without moving the original C cues.
function extra(at: number, len: number): Clip {
  return [offset("C", at, len, 1), len];
}
affirmative.push(extra(0.05, 1.133), extra(1.3, 1.144));
negative.push(extra(2.55, 1.076), extra(3.8, 1.138));
const numerals = "零一两三四五六七八九十";
type Phrase = [offset: number, length: number, delay: number];
export type Tally = { text: string; verdict: "yes" | "no"; phrases: Phrase[] };
export const ballots: Record<string, Tally> = {};
export function ballotID(n: number, yes: number) {
  return n === 8 ? "cnt" + yes : "cnt" + n + "-" + yes;
}
for (let n = 5; n <= 10; n++) {
  if (n === 8) continue;
  for (let yes = 0; yes <= n; yes++) {
    const no = n - yes,
      verdict = yes > no ? "yes" : "no";
    const ending = cues[verdict];
    const phrases: Phrase[] = [
      [...affirmative[yes], 0],
      [...negative[no], 0.095],
      [ending[3], ending[4], 0.23],
    ];
    ballots[ballotID(n, yes)] = {
      text: numerals[yes] + "票赞成，" + numerals[no] + "票反对。" + ending[0],
      verdict,
      phrases,
    };
  }
}
