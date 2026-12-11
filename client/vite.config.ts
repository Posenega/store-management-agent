import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // The schema both sides use lives in /shared, one folder up.
    fs: { allow: [".."] },
    // With the real server (npm run dev:full), /api goes to it, so the sign-in cookie is same-site.
    proxy: { "/api": { target: "http://localhost:4000", changeOrigin: false } },
  },
});
