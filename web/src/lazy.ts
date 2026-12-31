import { defineAsyncComponent, h, type Component } from "vue";

// Loading an optional panel must not reload a live table or resubmit an action.
export const delayed = <T extends Component>(
  load: () => Promise<{ default: T }>,
) =>
  defineAsyncComponent<T>({
    loader: load,
    delay: 220,
    loadingComponent: () =>
      h("div", { class: "moon-pending", role: "status" }, "正在准备…"),
    errorComponent: () =>
      h("div", { class: "moon-pending", role: "alert" }, [
        "暂时无法下载页面，联网后可重新载入。",
        h(
          "button",
          { type: "button", onClick: () => location.reload() },
          "重新载入",
        ),
      ]),
  });
