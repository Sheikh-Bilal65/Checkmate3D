import type { Metadata } from "next";
import "./globals.css";
import { Providers } from "@/components/Providers";

export const metadata: Metadata = {
  title: "Clash99 — Decentralized P2P Betting Arena",
  description: "Zero-Bankroll, 100% Provably Fair, Unbannable Web3 Betting Arena for India and the World.",
  manifest: "/manifest.json",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script src="https://telegram.org/js/telegram-web-app.js" async />
      </head>
      <body
        suppressHydrationWarning
        className="min-h-screen bg-clash-dark text-white antialiased selection:bg-clash-green selection:text-black"
      >
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
