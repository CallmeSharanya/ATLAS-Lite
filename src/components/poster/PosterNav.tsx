"use client";

import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";

/** Transparent top bar laid over the poster pages. */
export function PosterNav() {
  const reduce = useReducedMotion();
  return (
    <motion.header
      initial={reduce ? false : { opacity: 0, y: -10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.8, delay: 0.2, ease: [0.22, 1, 0.36, 1] }}
      className="absolute inset-x-0 top-0 z-40 text-cream"
    >
      <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5 sm:px-8">
        <Link href="/" className="flex items-baseline gap-2" aria-label="Atlas Lite home">
          <span className="poster-title text-3xl text-gold-soft">Atlas</span>
          <span className="serif-italic text-lg opacity-80">lite</span>
        </Link>
        <nav className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] sm:gap-4 sm:text-xs">
          <Link href="/#places" className="draw-link hidden pb-0.5 sm:inline">
            Places
          </Link>
          <Link href="/scan" className="btn-ghost min-h-10 px-4 text-[11px]">
            Scan a place
          </Link>
        </nav>
      </div>
    </motion.header>
  );
}
