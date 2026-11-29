import type { Metadata, Viewport } from "next";
import "./globals.css";

const siteUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL
  ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
  : "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: "FlowPlan — a community tool for HertzFlow",
  description:
    "Compare HertzFlow Normal vs Hyper Lev before you trade: fees, profit share, funding, SL outcome. Community tool by @emnirex · Hertzflow Africa. Not official.",
  openGraph: {
    title: "FlowPlan — a community tool for HertzFlow",
    description: "Normal vs Hyper Lev, before you trade. Unofficial · estimates only.",
    type: "website",
  },
  twitter: { card: "summary_large_image", title: "FlowPlan — a community tool for HertzFlow" },
};

export const viewport: Viewport = { themeColor: "#070a0d", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
