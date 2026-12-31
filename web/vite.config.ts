import UnoCSS from "unocss/vite";
import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
export default defineConfig({
  plugins: [
    {
      name: "same-origin-vant-font",
      enforce: "pre",
      transform(css, id) {
        if (!id.endsWith("/vant/es/icon/index.css")) return;
        // Exclude the remote fallback as well as the inline data URI.
        return css.replace(
          /src:url\(data:font\/woff2;[^}]+/,
          'src:url("/src/vant-icon.woff2") format("woff2")',
        );
      },
    },
    vue(),
    UnoCSS(),
  ],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [{ name: "vue", test: /node_modules\/(?:@vue|vue)\// }],
        },
      },
    },
  },
  server: {
    host: "127.0.0.1",
    port: 5197,
    strictPort: true,
    proxy: { "/api/": { target: "http://127.0.0.1:18181", ws: true } },
  },
});
