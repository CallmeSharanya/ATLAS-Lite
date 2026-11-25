"use client";

import { useEffect, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import type { ClaimLabel, Source } from "@/lib/narration";
import type { NarrationWithAudio } from "@/lib/content";

const LABELS: Record<ClaimLabel, { text: string; className: string }> = {
  documented: { text: "Documented", className: "bg-[#1f5c4d] text-cream" },
  oral_tradition: { text: "Oral tradition", className: "bg-terracotta-deep text-cream" },
  unverified: { text: "Unverified", className: "bg-night/10 text-night" },
};

const LANGUAGE_NAMES: Record<string, string> = { en: "English", hi: "हिन्दी", kn: "ಕನ್ನಡ" };

/**
 * Plays audio through a blob URL so it also works from the offline cache
 * (service workers and audio Range requests do not mix well).
 */
function useAudioSource(audioUrl: string | undefined): string | undefined {
  const [source, setSource] = useState<string | undefined>(undefined);
  useEffect(() => {
    if (!audioUrl) {
      setSource(undefined);
      return;
    }
    let objectUrl: string | null = null;
    let cancelled = false;
    fetch(audioUrl)
      .then((response) => (response.ok ? response.blob() : Promise.reject(new Error("audio"))))
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setSource(objectUrl);
      })
      .catch(() => {
        if (!cancelled) setSource(audioUrl);
      });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [audioUrl]);
  return source;
}

/** Paper-card sheet with audio, labelled claims, their sources and the reviewer. */
export function NarrationSheet({
  title,
  narrations,
  sources,
  onClose,
}: {
  title: string;
  narrations: NarrationWithAudio[];
  sources: Source[];
  onClose: () => void;
}) {
  const reduce = useReducedMotion();
  const [language, setLanguage] = useState(narrations[0]?.language ?? "en");
  const narration = narrations.find((item) => item.language === language) ?? narrations[0];
  const audioSource = useAudioSource(narration?.audio_url);
  const sourceById = new Map(sources.map((source) => [source.id, source]));

  return (
    <motion.div
      role="dialog"
      aria-label={title}
      initial={reduce ? false : { y: "100%", opacity: 0.6 }}
      animate={{ y: 0, opacity: 1 }}
      exit={reduce ? undefined : { y: "100%", opacity: 0 }}
      transition={{ duration: 0.8, ease: [0.25, 0.1, 0.25, 1] }}
      className="absolute inset-x-0 bottom-0 z-30 max-h-[68%] overflow-y-auto rounded-t-[28px] bg-cream p-6 text-night shadow-[0_-18px_50px_rgba(0,0,0,0.45)] sm:inset-x-auto sm:bottom-5 sm:right-5 sm:w-[27rem] sm:rounded-[28px]"
    >
      <div className="grain rounded-[inherit] opacity-20" />
      <div className="relative">
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-night/20 sm:hidden" aria-hidden />
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="eyebrow text-temple">The story here</p>
            <h2 className="poster-title mt-1 text-[2.6rem] text-temple">{title}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid size-11 shrink-0 place-items-center rounded-full bg-night text-xl text-cream transition duration-500 hover:rotate-90"
            aria-label="Close"
          >
            ×
          </button>
        </div>

        {!narration ? (
          <p className="serif-italic mt-4 text-xl text-night/70">
            No reviewed narration for this spot yet.
          </p>
        ) : (
          <>
            {narrations.length > 1 && (
              <div className="mt-4 flex flex-wrap gap-2">
                {narrations.map((item) => (
                  <button
                    key={item.language}
                    type="button"
                    onClick={() => setLanguage(item.language)}
                    className={`min-h-10 rounded-full px-4 text-sm font-bold transition-colors duration-300 ${
                      item.language === narration.language ? "bg-temple text-cream" : "bg-night/10 text-night"
                    }`}
                  >
                    {LANGUAGE_NAMES[item.language] ?? item.language}
                  </button>
                ))}
              </div>
            )}

            {audioSource && (
              <audio key={audioSource} controls src={audioSource} className="mt-5 w-full">
                Your browser cannot play this audio. The full text is below.
              </audio>
            )}

            {/* The transcript is always visible (it doubles as subtitles). */}
            <ul className="mt-5 space-y-3">
              {narration.claims.map((claim, index) => {
                const badge = LABELS[claim.label] ?? LABELS.unverified;
                return (
                  <motion.li
                    key={index}
                    initial={reduce ? false : { opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.8, delay: 0.3 + index * 0.12 }}
                    className="rounded-2xl border border-night/10 bg-white/40 p-4"
                  >
                    <span className={`inline-block rounded-full px-3 py-1 text-[11px] font-bold uppercase tracking-[0.14em] ${badge.className}`}>
                      {badge.text}
                    </span>
                    <p className="mt-2 font-[family-name:var(--font-display)] text-[1.25rem] leading-snug">{claim.text}</p>
                    {claim.source_ids.length > 0 && (
                      <p className="mt-2 text-xs text-night/60">
                        Source:{" "}
                        {claim.source_ids
                          .map((id) => sourceById.get(id)?.title ?? id)
                          .join("; ")}
                      </p>
                    )}
                  </motion.li>
                );
              })}
            </ul>
            <p className="eyebrow mt-5 text-night/60">
              Reviewed by {narration.reviewer}
            </p>
          </>
        )}
      </div>
    </motion.div>
  );
}
