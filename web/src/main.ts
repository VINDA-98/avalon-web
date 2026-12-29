import { createApp } from "vue";
import "@unocss/reset/tailwind.css";
import {
  ConfigProvider,
  Button,
  Cell,
  CellGroup,
  Form,
  Field,
  Switch,
  Stepper,
  Tag,
  Tabs,
  Tab,
  Popup,
  Dialog,
  CountDown,
  Progress,
  Collapse,
  CollapseItem,
  Empty,
  Loading,
  NoticeBar,
  Slider,
} from "vant";
import "vant/es/config-provider/style/index.mjs";
import "vant/es/button/style/index.mjs";
import "vant/es/cell/style/index.mjs";
import "vant/es/cell-group/style/index.mjs";
import "vant/es/form/style/index.mjs";
import "vant/es/field/style/index.mjs";
import "vant/es/switch/style/index.mjs";
import "vant/es/stepper/style/index.mjs";
import "vant/es/tag/style/index.mjs";
import "vant/es/tabs/style/index.mjs";
import "vant/es/tab/style/index.mjs";
import "vant/es/popup/style/index.mjs";
import "vant/es/dialog/style/index.mjs";
import "vant/es/count-down/style/index.mjs";
import "vant/es/progress/style/index.mjs";
import "vant/es/collapse/style/index.mjs";
import "vant/es/collapse-item/style/index.mjs";
import "vant/es/empty/style/index.mjs";
import "vant/es/loading/style/index.mjs";
import "vant/es/toast/style/index.mjs";
import "vant/es/notice-bar/style/index.mjs";
import "vant/es/slider/style/index.mjs";
import "virtual:uno.css";
import App from "./App.vue";
import { enter } from "./ux";
const app = createApp(App);
for (const component of [
  ConfigProvider,
  Button,
  Cell,
  CellGroup,
  Form,
  Field,
  Switch,
  Stepper,
  Tag,
  Tabs,
  Tab,
  Popup,
  Dialog,
  CountDown,
  Progress,
  Collapse,
  CollapseItem,
  Empty,
  Loading,
  NoticeBar,
  Slider,
])
  app.use(component);
app.directive("appear", { mounted: enter });
app.mount("#app");
