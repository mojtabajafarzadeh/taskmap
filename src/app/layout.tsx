import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import Script from "next/script";
import { Vazirmatn } from "next/font/google";
import { isTelegramMode } from "@/lib/config";
import "./globals.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "مدیریت تسک‌های روزانه",
  description: "تسک‌های روزانه با نمای فعالیت مشابه گیت‌هاب",
  icons: {
    icon: { url: "/pwa-assets/favicon.png", type: "image/png", sizes: "192x192" },
    apple: { url: "/pwa-assets/apple-touch-icon.png", type: "image/png", sizes: "180x180" },
  },
  appleWebApp: { capable: true, title: "TaskMap", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#0d1117",
};

// Vazirmatn via next/font: real 400/500/600/700 files with the arabic subset.
// Every weight used in components (normal, font-semibold=600, font-bold=700)
// maps to a real file — the browser never synthesizes faux bold.
const vazirmatn = Vazirmatn({
  subsets: ["arabic"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
  variable: "--font-vazirmatn",
});

const themeScript = `(function(){try{var t=localStorage.getItem("theme");var tg=window.Telegram&&window.Telegram.WebApp;var d=t?t==="dark":(tg&&tg.colorScheme?tg.colorScheme==="dark":true);if(d)document.documentElement.classList.add("dark")}catch(e){document.documentElement.classList.add("dark")}})()`;

export default function RootLayout({ children }: { children: ReactNode }) {
  const telegramMode = isTelegramMode();
  return (
    <html lang="fa" dir="rtl" suppressHydrationWarning>
      <head>
        {telegramMode && (
          <Script src="https://telegram.org/js/telegram-web-app.js?65" strategy="beforeInteractive" />
        )}
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body
        className={`${vazirmatn.variable} bg-canvas font-sans text-fg antialiased`}
        style={{
          fontFamily: "var(--font-vazirmatn), system-ui, 'Segoe UI', Tahoma, sans-serif",
          minHeight: "var(--tg-viewport-stable-height, 100vh)",
        }}
      >
        {children}
      </body>
    </html>
  );
}
