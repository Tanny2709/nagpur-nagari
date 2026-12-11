/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    host: true, // reachable from a phone on the same Wi-Fi for frame-rate tests
    port: 5173,
  },
  test: {
    include: ["src/**/*.test.ts"],
  },
});
