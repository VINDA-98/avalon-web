import { ref, onUnmounted } from "vue";
import type { ConfigProviderThemeVars } from "vant";

export const scene = {
  backgroundImage:
    "var(--art-lake,linear-gradient(#e7c39a,#78a1ac 28%,#103c54 53%,#061f34))",
  backgroundSize: "100% 100%",
  backgroundPosition: "center center",
};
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
  primaryColor: "#235080",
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
  buttonRadius: "999px",
  buttonDefaultHeight: "34px",
  buttonNormalFontSize: "14px",
  buttonDefaultBorderColor: "var(--van-border-color)",
  cellGroupInsetPadding: "0px",
  cellGroupInsetRadius: "19px",
  cellFontSize: "15px",
  cellVerticalPadding: "12px",
  cellHorizontalPadding: "16px",
  cellLineHeight: "24px",
  cellLabelFontSize: "13px",
  cellLabelMarginTop: "2px",
  fieldLabelColor: "var(--van-text-color)",
  fieldErrorMessageFontSize: "13px",
  tabFontSize: "15px",
  tabsLineHeight: "46px",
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
export const primary = "linear-gradient(115deg,#25598a,#132e53)";
