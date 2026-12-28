import { defineConfig, presetWind3 } from "unocss";
export default defineConfig({
  presets: [presetWind3({ dark: "media" })],
  theme: {
    colors: {
      ink: "#18294d",
      mist: "#f1f5fc",
      blueberry: "#345be5",
      gold: "#b77a23",
      ruby: "#bc4348",
    },
    fontFamily: { book: '"Songti SC","STSong","Noto Serif CJK SC",serif' },
  },
  shortcuts: {
    "page-shell":
      "min-h-[100dvh] grid place-items-center bg-gradient-to-br from-[#e2ecfc] via-[#f3f7fe] to-[#dee9fc] dark:from-[#0d1525] dark:via-[#16233e] dark:to-[#0d1525] md:py-5",
    "page-panel":
      "relative flex flex-col bg-mist dark:bg-[#131c31] w-full min-w-0 overflow-hidden md:rounded-[32px] md:shadow-xl md:ring-1 md:ring-white/50",
    surface:
      "bg-white dark:bg-[#202d46] rounded-[22px] overflow-hidden shadow-[0_6px_24px_-9px_rgba(38,68,130,0.16)]",
    muted: "text-[#63728f] dark:text-[#b1c2e2]",
    ocean: "text-blueberry dark:text-[#96b5ff]",
    rose: "text-ruby dark:text-[#ff9596]",
    "book-title": "font-book font-bold tracking-wide leading-tight",
    "small-text": "text-[13px] leading-5 muted",
    "label-text": "font-semibold text-[15px]",
    press:
      "transition-transform active:scale-95 motion-reduce:transition-none focus-visible:outline-blueberry",
    "icon-button":
      "inline-flex justify-center items-center min-w-11 min-h-11 rounded-full press",
    stack: "flex flex-col gap-3",
    row: "flex items-center gap-2",
    apart: "flex items-center justify-between gap-2",
    commit:
      "!h-[52px] !font-semibold !text-[17px] shadow-[0_8px_17px_-9px_#325fea] press",
    "soft-button":
      "!bg-[#e6edff] dark:!bg-[#2a416c] !border-none !text-blueberry dark:!text-[#bbd2ff] !font-medium",
    "bottom-pad": "pb-[max(16px,env(safe-area-inset-bottom))]",
    readable: "break-words [overflow-wrap:anywhere]",
    "section-name": "font-semibold text-[13px] muted px-1 mb-2",
  },
});
