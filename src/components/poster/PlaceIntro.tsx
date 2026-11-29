"use client";

import { motion, useReducedMotion } from "motion/react";
import { PosterTitle } from "./PosterTitle";
import { paletteFor } from "./palette";

/**
 * Full-screen title poster shown while the 3D scan loads. The parent unmounts
 * it (inside AnimatePresence) once the first frame is drawn, and it lifts away.
 */
export function PlaceIntro({ id, name }: { id: string; name: string }) {
  const reduce = useReducedMotion();
  const palette = paletteFor(id);
  const size = name.length > 16 ? "text-[clamp(3rem,12vw,7rem)]" : "text-[clamp(4.5rem,18vw,11rem)]";

  return (
    <motion.div
      className="absolute inset-0 z-40 flex flex-col items-center justify-center overflow-hidden px-6 text-center"
      style={{ background: palette.background }}
      initial={false}
      exit={reduce ? { opacity: 0 } : { clipPath: "inset(0% 0% 100% 0%)" }}
      transition={{ duration: 1, ease: [0.76, 0, 0.24, 1] }}
      aria-live="polite"
    >
      <div className="grain" />
      <motion.p
        initial={reduce ? false : { opacity: 0 }}
        animate={{ opacity: 0.85 }}
        transition={{ duration: 1 }}
        className="eyebrow relative"
        style={{ color: palette.caption }}
      >
        Atlas · heritage in 3D
      </motion.p>
      <PosterTitle text={name} delay={0.15} stagger={0.03} className={`relative mt-4 max-w-5xl break-words ${size}`} style={{ color: palette.title }} />
      <div className="relative mt-10 flex flex-col items-center gap-3" style={{ color: palette.caption }}>
        <div className="h-px w-40 overflow-hidden bg-white/20">
          <motion.div
            className="h-full w-1/3 bg-gold-soft"
            animate={reduce ? undefined : { x: ["-100%", "300%"] }}
            transition={{ duration: 1.6, repeat: Infinity, ease: "easeInOut" }}
          />
        </div>
        <p className="serif-italic text-lg">Bringing the scan to life…</p>
      </div>
    </motion.div>
  );
}
