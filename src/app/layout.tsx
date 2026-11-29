import type { Metadata, Viewport } from "next";
import { Anton, Instrument_Serif, Sora } from "next/font/google";
import "./globals.css";
import { ServiceWorkerRegister } from "@/components/ServiceWorkerRegister";

/* ── Fonts ───────────────────────────────────────────────── */
/* Anton: tall condensed poster titles. Instrument Serif: italic captions.
   Sora: body text. Exposed as CSS variables and mapped in globals.css. */

const anton = Anton({
  weight: "400",
  subsets: ["latin"],
  display: "swap",
  variable: "--font-anton",
});

const instrumentSerif = Instrument_Serif({
  weight: "400",
  style: ["normal", "italic"],
  subsets: ["latin"],
  display: "swap",
  variable: "--font-instrument",
});

const sora = Sora({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-sora",
  weight: ["300", "400", "500", "600", "700"],
});

/* ── Metadata ────────────────────────────────────────────── */

export const metadata: Metadata = {
  title: "Atlas Lite — Explore India's Hidden Heritage in 3D",
  description:
    "Walk through 3D scans of ancient temples, forgotten stepwells, and living heritage — right from your phone.",
  keywords: ["heritage", "3D", "gaussian splat", "India", "temples", "monuments"],
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  themeColor: "#140e0c",
};

/* ── Root Layout ─────────────────────────────────────────── */

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${anton.variable} ${instrumentSerif.variable} ${sora.variable}`}>
      <body className="min-h-dvh bg-bg-deep text-text-primary antialiased">
        <ServiceWorkerRegister />
        {children}
      </body>
    </html>
  );
}
