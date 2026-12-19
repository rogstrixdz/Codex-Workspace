import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// Front end. The API lives in worker/ (one Cloudflare Worker serves both).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  // `npm run cf:dev` serves the Worker on :8787; this lets `npm run dev` talk to it.
  server: { proxy: { "/api": "http://127.0.0.1:8787" } },
});
