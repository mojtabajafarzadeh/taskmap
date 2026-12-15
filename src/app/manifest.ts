import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "تسک‌مپ — مدیریت تسک‌های روزانه",
    short_name: "تسک‌مپ",
    description: "مدیریت تسک‌های روزانه با تقویم جلالی و نقشهٔ فعالیت",
    lang: "fa",
    dir: "rtl",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#0d1117",
    theme_color: "#0d1117",
    icons: [
      { src: "/pwa-assets/favicon.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/pwa-assets/512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/pwa-assets/512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
