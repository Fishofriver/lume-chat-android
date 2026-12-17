import type { Metadata, Viewport } from "next";
import "highlight.js/styles/github-dark.css";
import "katex/dist/katex.min.css";
import "./globals.css";
import { PwaRegister } from "@/components/PwaRegister";

export const metadata: Metadata = {
  title: "Lume",
  description: "一个安静、专注的 AI 聊天空间。",
  applicationName: "Lume",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "Lume",
    statusBarStyle: "black-translucent",
  },
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { url: "/icon.svg", type: "image/svg+xml" },
    ],
    apple: [
      { url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

const THEME_INIT_SCRIPT = `(function () {
  try {
    var theme = localStorage.getItem("lume.theme.v1") || "system";
    var dark = theme === "dark" || (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    var root = document.documentElement;
    root.classList.toggle("dark", dark);
    root.style.colorScheme = dark ? "dark" : "light";
    var desktopMode = false;
    var stored = localStorage.getItem("lume.settings.v1");
    if (stored) {
      var settings = JSON.parse(stored);
      desktopMode = Boolean(settings && settings.desktopMode);
    }
    var viewport = document.querySelector('meta[name="viewport"]');
    if (viewport) {
      viewport.setAttribute("content", desktopMode ? "width=1024" : "width=device-width, initial-scale=1");
    }
    root.dataset.viewMode = desktopMode ? "desktop" : "mobile";
  } catch (error) {}
})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="bg-canvas text-ink">
        {children}
        <PwaRegister />
      </body>
    </html>
  );
}
