export const huntRules = {
  classic: { title: "经典刺杀", detail: "只刺一刀，命中红胜，未中蓝胜。" },
  continuous: {
    title: "连续刺杀",
    detail: "首刀决定胜负，之后可继续寻找梅林。",
  },
  hunt: {
    title: "无限追猎",
    detail: "终局追到梅林为止，只计刀数，不判阵营胜负。",
  },
} as const;
