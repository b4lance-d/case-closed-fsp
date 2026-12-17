import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// The frontend is a plain single-page app. `npm run build` writes it to site-ssdev/dist,
// and the Fastify server (server/) serves that folder on the same origin as the API.
export default defineConfig({
  root: import.meta.dirname,
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "src") },
  },
  worker: { format: "es" },
  build: { outDir: "dist", emptyOutDir: true },
  server: {
    // `npm run dev:web` + `npm run dev:server`: the API calls go to the Node server.
    proxy: { "/api": "http://127.0.0.1:3000" },
  },
});
