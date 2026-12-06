import type { Metadata, Viewport } from "next";
import Script from "next/script";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "https://checkmate3d.app"),
  title: "Checkmate3D — 3D Chess & Skill Arcade",
  description:
    "Play 3D Staunton Chess (8-Stage AI Ladder, Chess960, Three-Check, Atomic & 1v1 PvP Duels), Orbit Crash 3D, Vault Minefield 3D, and Pulse Reflex.",
  manifest: "/manifest.json",
  openGraph: {
    title: "Checkmate3D — 3D Chess & Skill Arcade",
    description: "Sculpted 3D Staunton Chess, online 1v1 duels, provably fair Orbit & Mines, and cross-game XP.",
    images: ["/checkmate3d-emblem.jpg"],
  },
  twitter: {
    card: "summary",
    title: "Checkmate3D — 3D Chess & Skill Arcade",
    description: "Sculpted 3D Staunton Chess, online 1v1 duels, provably fair Orbit & Mines, and cross-game XP.",
    images: ["/checkmate3d-emblem.jpg"],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#070809",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-screen bg-[#070809] text-[#f3f4ef] antialiased selection:bg-[#a4eb67] selection:text-black">
        <Script src="https://telegram.org/js/telegram-web-app.js?65" strategy="beforeInteractive" />
        {children}
      </body>
    </html>
  );
}
