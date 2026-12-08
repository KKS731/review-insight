import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// 开发时把 /api 转发给本地后端（uvicorn，端口 8000）
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { "/api": "http://127.0.0.1:8000" },
  },
  build: { outDir: "dist", assetsDir: "assets" },
});
