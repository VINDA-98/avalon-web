import { ref, onUnmounted } from "vue";
import type { ConfigProviderThemeVars } from "vant";
import art from "./table.webp";
export const scene = {
  backgroundImage: "url(" + art + ")",
  backgroundSize: "100% 300%",
  backgroundPosition: "center top",
};
export const cardArt = { ...scene, backgroundPosition: "center bottom" };
export function portrait(n: number) {
  const a = (n - 1) % 8;
  return {
    backgroundImage: scene.backgroundImage,
    backgroundSize: "400% 600%",
    backgroundPosition: ((a % 4) * 100) / 3 + "% " + (a < 4 ? "40%" : "60%"),
    filter: n > 8 ? "hue-rotate(52deg)" : "none",
  };
}
export function media(q: string) {
  const watcher = matchMedia(q),
    v = ref(watcher.matches);
  function update() {
    v.value = watcher.matches;
  }
  watcher.addEventListener("change", update);
  onUnmounted(() => watcher.removeEventListener("change", update));
  return v;
}
export const light: ConfigProviderThemeVars = {
  primaryColor: "#345be5",
  textColor: "#18294d",
  textColor2: "#586987",
  textColor3: "#7484a2",
  background: "#f1f5fc",
  background2: "#ffffff",
  borderColor: "#e2e9f6",
  fieldPlaceholderTextColor: "#8896ae",
  activeColor: "#eef3ff",
};
export const dark: ConfigProviderThemeVars = {
  primaryColor: "#688bff",
  textColor: "#edf4ff",
  textColor2: "#b6c7e5",
  textColor3: "#9dabc7",
  background: "#131c31",
  background2: "#202d46",
  borderColor: "#34425c",
  activeColor: "#2b4062",
};
export const theme: ConfigProviderThemeVars = {
  dangerColor: "#c9444e",
  buttonRadius: "15px",
  buttonDefaultHeight: "46px",
  buttonNormalFontSize: "16px",
  buttonDefaultBorderColor: "var(--van-border-color)",
  cellGroupInsetPadding: "0px",
  cellGroupInsetRadius: "19px",
  cellFontSize: "15px",
  cellVerticalPadding: "14px",
  cellHorizontalPadding: "16px",
  cellLineHeight: "24px",
  cellLabelFontSize: "13px",
  cellLabelMarginTop: "2px",
  fieldLabelColor: "var(--van-text-color)",
  fieldErrorMessageFontSize: "13px",
  tabFontSize: "16px",
  tabsLineHeight: "52px",
  tabActiveTextColor: "var(--van-primary-color)",
  tabTextColor: "var(--van-text-color-2)",
  tabsBottomBarWidth: "34px",
  tabsBottomBarHeight: "3px",
  dialogRadius: "22px",
  popupRoundRadius: "26px",
  popupBackground: "var(--van-background)",
  overlayBackground: "rgba(11,24,52,.42)",
  progressHeight: "6px",
};
export const primary = "linear-gradient(115deg,#426bfc,#2e53da)";
