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
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0f172a" },
  ],
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-dvh font-sans">{children}</body>
    </html>
  );
}
