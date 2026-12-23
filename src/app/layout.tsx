import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "VAPESTOCK",
    template: "%s · VAPESTOCK",
  },
  description:
    "Personal Vape Inventory, Utang, Fulfillment & Financial Management System",
  applicationName: "VAPESTOCK",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "VAPESTOCK",
  },
  robots: {
    index: false,
    follow: false,
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#0f172a",
};

const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem('vapestock-theme');var d=t!=='light';document.documentElement.classList.toggle('dark',d);var m=document.querySelector('meta[name="theme-color"]');if(m){m.setAttribute('content',d?'#0f172a':'#ffffff');}}catch(e){}})();`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="dark" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-dvh font-sans">{children}</body>
    </html>
  );
}
