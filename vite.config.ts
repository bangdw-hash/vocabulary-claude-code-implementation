import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  base: "./", // GitHub Pages 하위 경로와 루트 배포 모두 지원
  plugins: [
    react(),
    VitePWA({

      registerType: "autoUpdate",
      includeAssets: ["icons/*.png"],
      manifest: {
        id: "./",
        name: "문맥 연결 영어 단어장",
        short_name: "문맥 단어장",
        lang: "ko",
        start_url: "./",
        scope: "./",
        display: "standalone",
        background_color: "#f6f7f9",
        theme_color: "#4b3fbf",
        icons: [
          { src: "icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icons/icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
        share_target: { action: "./", method: "GET", params: { title: "title", text: "text", url: "url" } },
      },
      // 앱 화면 파일만 캐시한다. 학습 데이터(API 응답)는 캐시하지 않는다.
      workbox: { runtimeCaching: [{ urlPattern: /\/dict\/ko-en\.json$/, handler: "StaleWhileRevalidate", options: { cacheName: "dict" } }], navigateFallbackDenylist: [/\.zip$/], globPatterns: ["**/*.{js,css,html,png,webmanifest}"], ignoreURLParametersMatching: [/^title$/, /^text$/, /^url$/, /^expression$/] },
    }),
  ],
});
