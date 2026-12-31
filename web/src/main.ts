import { createApp } from "vue";
import "@unocss/reset/tailwind.css";
import "./citadel.css";
import "./court.css";
import "./moon.css";
import Front from "./Front.vue";
import { enter } from "./ux";
import { mounted } from "./session";
import { observeStartup } from "./timing";

observeStartup();
const app = createApp(Front);
app.directive("appear", { mounted: enter });
app.mount("#app");
mounted();
