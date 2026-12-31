import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
export default defineConfig({
  root: "admin",
  base: "./",
  publicDir: false,
  plugins: [vue()],
  build: { outDir: "../console/dist", emptyOutDir: true, assetsInlineLimit: 0 },
});
