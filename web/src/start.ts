import { recoverBundle } from "./session";
// A pending stylesheet may never reject the dynamic import. Only the empty
// boot shell may be retried. Never refresh a mounted form or game.
let pending = true;
const check = () => {
  if (pending && document.querySelector("#boot")) recoverBundle();
};
const watchdog = window.setTimeout(check, 8000);
void import("./main").catch(check).finally(() => {
  pending = false;
  clearTimeout(watchdog);
});
