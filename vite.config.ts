import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// https://tanstack.com/start/latest/docs/framework/react/build-from-scratch
// Plugin order matters: the React plugin must come after the Start plugin.
export default defineConfig({
  server: {
    port: 3205,
  },
  resolve: {
    tsconfigPaths: true,
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
    dedupe: [
      "react",
      "react-dom",
      "@tanstack/react-router",
      "@tanstack/react-start",
      "@tanstack/react-router-ssr-query",
      "@tanstack/react-query",
    ],
  },
  plugins: [tanstackStart(), viteReact(), tailwindcss()],
});
