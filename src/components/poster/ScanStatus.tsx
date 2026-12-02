"use client";

import type { ReactNode } from "react";
import { motion } from "motion/react";
import { Photo } from "./Photo";
import { PosterFooter } from "./PosterFooter";
import { PosterNav } from "./PosterNav";
import { PosterTitle } from "./PosterTitle";
import { paletteFor } from "./palette";
import { PHOTOS } from "./photos";

export const SCAN_STAGES = [
  { key: "uploaded", label: "Uploaded", copy: "Your scan is safely received." },
  { key: "processing", label: "Processing", copy: "We are preparing the 3D scene." },
  { key: "ready", label: "Ready", copy: "Your place is ready to explore." },
] as const;

/** Position of a place status on the Uploaded → Processing → Ready track (-1 before upload). */
export function stageIndex(status: string | undefined): number {
  if (status === "panorama_queued") return 0;
  if (status === "panorama_processing") return 1;
  return SCAN_STAGES.findIndex((stage) => stage.key === status);
}

/** The numbered Uploaded / Processing / Ready cards. */
export function StageList({ status, copy }: { status: string | undefined; copy?: Partial<Record<(typeof SCAN_STAGES)[number]["key"], string>> }) {
  const currentIndex = stageIndex(status);
  const finished = status === "ready";
  return (
    <section className="mt-10 space-y-3">
      {SCAN_STAGES.map((stage, index) => {
        const complete = index < currentIndex;
        const active = index === currentIndex;
        return (
          <motion.div
            key={stage.key}
            initial={{ opacity: 0, x: -16 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.7, delay: 0.3 + index * 0.12, ease: [0.22, 1, 0.36, 1] }}
            className={`flex items-center gap-5 rounded-[22px] border p-5 backdrop-blur-sm ${
              active ? "border-gold-soft/80 bg-night/60" : "border-cream/15 bg-night/40"
            }`}
          >
            <span
              className={`poster-title grid size-14 shrink-0 place-items-center rounded-full text-2xl ${
                complete || active ? "bg-gold-soft text-night" : "border border-cream/30 text-cream/60"
              } ${active && !complete ? "animate-pulse" : ""}`}
            >
              {complete ? "✓" : String(index + 1).padStart(2, "0")}
            </span>
            <div>
              <h2 className={`poster-title text-3xl ${active || complete ? "text-gold-pale" : "text-cream/60"}`}>{stage.label}</h2>
              <p className="serif-italic mt-1 text-lg opacity-85">
                {active ? copy?.[stage.key] ?? stage.copy : complete ? "Done." : "Coming next."}
              </p>
            </div>
          </motion.div>
        );
      })}
      {!finished && <p className="eyebrow pt-3 opacity-60">This page checks for updates every 5 seconds</p>}
    </section>
  );
}

/** Full-page poster used while a scan or model is being prepared (or has failed). */
export function ScanStatusPage({ id, name, eyebrow = "Scan status", children }: { id: string; name: string; eyebrow?: string; children: ReactNode }) {
  const palette = paletteFor(id);
  return (
    <div className="poster-page relative min-h-dvh overflow-hidden">
      <div className="absolute inset-0">
        <Photo photo={PHOTOS["rock-temple-dusk"]} position="60% 40%" drift />
        <div className="absolute inset-0 bg-gradient-to-r from-night/90 via-night/55 to-night/5" />
        <div className="absolute inset-0 bg-gradient-to-t from-night via-transparent to-night/40" />
        <div className="grain" />
      </div>
      <PosterNav />
      <main className="relative z-10 mx-auto max-w-6xl px-5 pb-20 pt-28 sm:px-8">
        <div className="max-w-2xl">
          <p className="eyebrow opacity-80">{eyebrow}</p>
          <PosterTitle text={name} className="mt-3 break-words text-[clamp(3.2rem,12vw,6.5rem)]" style={{ color: palette.title }} stagger={0.03} />
          {children}
        </div>
      </main>
      <div className="relative">
        <PosterFooter />
      </div>
    </div>
  );
}
