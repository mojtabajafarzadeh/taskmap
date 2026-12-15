import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "مدیریت تسک‌های روزانه",
  description: "تسک‌های روزانه با نمای فعالیت مشابه گیت‌هاب",
};

const themeScript = `(function(){try{var t=localStorage.getItem("theme");var d=t?t==="dark":true;if(d)document.documentElement.classList.add("dark")}catch(e){document.documentElement.classList.add("dark")}})()`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fa" dir="rtl" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body style={{ fontFamily: "Vazirmatn, Tahoma, system-ui, sans-serif" }} className="min-h-screen bg-canvas text-fg antialiased">{children}</body>
    </html>
  );
}
