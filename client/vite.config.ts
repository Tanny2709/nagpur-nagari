import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    host: true, // reachable from a phone on the same Wi-Fi for frame-rate tests
    port: 5173,
    proxy: {
      // Spring Boot platform service (auth, profiles). Override with PLATFORM_URL if 8080 is taken.
      "/api": process.env.PLATFORM_URL ?? "http://localhost:8080",
    },
  },
});
