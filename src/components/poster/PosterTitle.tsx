"use client";

import { motion, useReducedMotion } from "motion/react";

/** Poster title whose letters rise into place one after another. */
export function PosterTitle({
  text,
  as = "h1",
  className = "",
  style,
  delay = 0,
  stagger = 0.04,
}: {
  text: string;
  as?: "h1" | "h2" | "h3";
  className?: string;
  style?: React.CSSProperties;
  delay?: number;
  stagger?: number;
}) {
  const reduce = useReducedMotion();
  const Tag = motion[as];
  const words = text.split(" ");
  let letterIndex = 0;
  return (
    <Tag className={`poster-title ${className}`} style={style} aria-label={text}>
      {words.map((word, wordIndex) => (
        <span key={wordIndex} className="inline-block whitespace-nowrap" aria-hidden>
          {[...word].map((letter) => {
            const index = letterIndex++;
            return (
              <span key={index} className="inline-block overflow-hidden pb-[0.04em] align-bottom">
                <motion.span
                  className="inline-block"
                  initial={reduce ? false : { y: "105%" }}
                  animate={{ y: 0 }}
                  transition={{ duration: 0.9, delay: delay + index * stagger, ease: [0.22, 1, 0.36, 1] }}
                >
                  {letter}
                </motion.span>
              </span>
            );
          })}
          {wordIndex < words.length - 1 && <span className="inline-block">&nbsp;</span>}
        </span>
      ))}
    </Tag>
  );
}
