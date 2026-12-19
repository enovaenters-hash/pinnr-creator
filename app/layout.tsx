import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import PromoPopup from "@/components/PromoPopup";
import ClaimHandlePrompt from "@/components/ClaimHandlePrompt";
import Achievements from "@/components/Achievements";
import AchievementTour from "@/components/AchievementTour";
import DashHelper from "@/components/DashHelper";
import RewardsWatcher from "@/components/RewardsWatcher";
import RefCapture from "@/components/RefCapture";

// Self-hosted variable fonts (OFL, from Fontsource) so builds never depend on Google Fonts.
const fredoka = localFont({ src: "./fonts/fredoka.woff2", weight: "300 700", variable: "--font-fredoka", display: "swap" });
const nunito = localFont({ src: "./fonts/nunito.woff2", weight: "200 1000", variable: "--font-nunito", display: "swap" });
const sora = localFont({ src: "./fonts/sora.woff2", weight: "100 800", variable: "--font-sora", display: "swap" });

export const metadata: Metadata = {
  // Link previews and share cards use the main address.
  metadataBase: new URL("https://www.povgosocial.com"),
  title: "POVGo",
  description: "See the POV. Then go. Every spot your favorite creators post about, on one map.",
};

// The site has its own colors; tell browsers not to auto-darken it (Samsung Internet / Chrome "dark mode for websites" turned the yellow brown).
export const viewport: Viewport = { colorScheme: "only light" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`h-full ${fredoka.variable} ${nunito.variable} ${sora.variable}`}>
      <body className="min-h-full flex flex-col">{children}<PromoPopup /><Achievements /><AchievementTour /><DashHelper /><RewardsWatcher /><RefCapture /><ClaimHandlePrompt /></body>
    </html>
  );
}
