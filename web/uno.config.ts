import { defineConfig, presetWind3 } from "unocss";
export default defineConfig({
  presets: [
    presetWind3({
      dark: { light: "html.van-theme-light", dark: "html.van-theme-dark" },
    }),
  ],
  theme: {
    colors: {
      ink: "#102d48",
      mist: "#f1f4f7",
      blueberry: "#225180",
      gold: "#b77a23",
      ruby: "#bc4348",
    },
    fontFamily: { book: '"Songti SC","STSong","Noto Serif CJK SC",serif' },
  },
  shortcuts: {
    action:
      "after:content-[''] after:absolute after:-inset-y-[5px] after:inset-x-0 !h-[34px] !px-[18px] !font-semibold !text-sm press shadow-[0_6px_15px_-6px_#19375a48]",
    subaction:
      "after:content-[''] after:absolute after:-inset-y-[5px] after:inset-x-0 !h-[34px] !px-[15px] !text-[14px] press",
    "lake-label":
      "font-medium text-[#fffaeb] text-sm leading-5 [text-shadow:0_1px_3px_#000b,0_0_6px_#002240] ",
    "lake-link":
      "row justify-center text-[#fff0d4] text-[14px] press min-h-11 px-1.5 whitespace-nowrap font-semibold [text-shadow:0_1px_4px_#092237]",
    dock: "flex flex-col items-center justify-center w-17 gap-1 text-[#fff0d4] text-[12px] min-h-11 press",
    ivory: "bg-[#fff5e2]/70 backdrop-blur-md border border-white/60 shadow-sm",
    toolbar:
      "grid grid-cols-[1fr_auto_1fr] items-center px-2 relative shrink-0 pt-[max(4px,env(safe-area-inset-top))]",
    headline: "book-title text-[clamp(21px,3svh,26px)] text-center",
    hair: "border-[#cad7ed] dark:border-[#354767]",
    fog: "bg-mist dark:bg-[#131c31]",
    topic: "text-[16px] font-bold",
    tap: "inline-flex items-center justify-center gap-1.5 min-h-11 px-2 text-sm font-medium ocean press",
    "sheet-head":
      "sticky top-0 z-5 fog grid grid-cols-[46px_1fr_46px] px-2 h-[50px] items-center shrink-0",
    seat: "relative flex flex-col items-center justify-center min-w-0 gap-2 px-1 py-1.5 rounded-4 transition-transform enabled:active:scale-95 motion-reduce:transition-none",
    sidenote: "text-sm muted leading-6",
    chosen: "ring-3 ring-[#3866ed] ring-offset-2 dark:ring-offset-ink",

    "page-shell":
      "min-h-[100dvh] grid place-items-center bg-gradient-to-br from-[#e4e7ed] via-[#e4e5e8] to-[#b4c7d1] dark:from-[#0d1525] dark:via-[#16233e] dark:to-[#0d1525] md:py-5",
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
    commit: "action self-center !w-auto",
    "soft-button":
      "!bg-[#e6edff] dark:!bg-[#2a416c] !border-none !text-blueberry dark:!text-[#bbd2ff] !font-medium",
    "bottom-pad": "pb-[max(16px,env(safe-area-inset-bottom))]",
    readable: "break-words [overflow-wrap:anywhere]",
    "section-name": "font-semibold text-[13px] muted px-1 mb-2",
  },
});
