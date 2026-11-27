import type { Metadata } from "next";
import "./globals.css";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";

export const metadata: Metadata = {
  title: {
    default: "OUTLIER · The rarer your answer, the more it scores",
    template: "%s · OUTLIER",
  },
  description:
    "Four daily free-text challenges across Valorant, Counter-Strike 2, League of Legends and Football. Seven questions, 30 seconds each, crowd-rarity scoring: common answers earn less, rare answers earn more.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <SiteHeader />
        {children}
        <SiteFooter />
      </body>
    </html>
  );
}
