"use client";

import { motion, useReducedMotion } from "motion/react";

/**
 * Smooth fade between pages (Next.js re-mounts templates on navigation).
 * Opacity only: a transform here would break the full-screen, fixed-position
 * 3D viewer, because transformed ancestors re-anchor fixed elements.
 */
export default function Template({ children }: { children: React.ReactNode }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      initial={reduce ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  );
}
