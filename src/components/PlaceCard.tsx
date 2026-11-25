/**
 * PlaceCard — Heritage site card with image, name & description.
 * Clicking navigates to the 3D renderer at /p/[id].
 */
"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Reveal } from "@/components/poster/Reveal";
import { paletteFor } from "@/components/poster/palette";

export interface Place {
  id: string;
  name: string;
  description: string;
  lat: number;
  lng: number;
  status: string;
  category: string;
  image: string;
  rating: number;
  distance_m?: number;
}

const CATEGORY_GRADIENTS: Record<string, string> = {
  temples:   "from-[#B85C3A] to-[#D4A843]",
  forts:     "from-[#3D5A80] to-[#457B6B]",
  caves:     "from-[#44403C] to-[#78716C]",
  stepwells: "from-[#3D5A80] to-[#D4A843]",
  ruins:     "from-[#E07A5F] to-[#D4A843]",
  palaces:   "from-[#6B1D5E] to-[#D4A843]",
};

const CATEGORY_ICONS: Record<string, string> = {
  temples:   "🛕",
  forts:     "🏰",
  caves:     "🕳️",
  stepwells: "💧",
  ruins:     "🏛️",
  palaces:   "👑",
};

interface PlaceCardProps {
  place: Place;
  variant?: "horizontal" | "grid";
  className?: string;
  style?: React.CSSProperties;
}

export default function HeritagePlaceCard({
  place,
  variant = "horizontal",
  className = "",
  style,
}: PlaceCardProps) {
  const router = useRouter();

  const handleClick = () => {
    router.push(`/p/${place.id}`);
  };

  const gradient =
    CATEGORY_GRADIENTS[place.category] || "from-[#292524] to-[#44403C]";
  const icon = CATEGORY_ICONS[place.category] || "📍";

  if (variant === "grid") {
    return (
      <button
        onClick={handleClick}
        className={`group relative w-full overflow-hidden rounded-2xl 
          bg-bg-card border border-white/[0.06] text-left
          active:scale-[0.97] transition-all duration-300 ${className}`}
        style={style}
      >
        {/* Image / Gradient */}
        <div className={`relative h-36 w-full bg-gradient-to-br ${gradient} overflow-hidden`}>
          {place.image && (
            <img
              src={place.image}
              alt={place.name}
              className="absolute inset-0 w-full h-full object-cover 
                opacity-80 group-hover:opacity-100 group-hover:scale-105 
                transition-all duration-500"
              loading="lazy"
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-bg-deep/80 via-transparent to-transparent" />
          {/* Category badge */}
          <span className="absolute top-3 left-3 glass-light text-[11px] font-medium 
            text-text-primary px-2.5 py-1 rounded-full flex items-center gap-1">
            <span className="text-sm">{icon}</span>
            {place.category}
          </span>
          {/* Rating */}
          <span className="absolute top-3 right-3 glass-light text-[11px] font-semibold 
            text-gold-light px-2 py-1 rounded-full flex items-center gap-1">
            <svg className="w-3 h-3 text-gold" fill="currentColor" viewBox="0 0 20 20">
              <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
            </svg>
            {place.rating}
          </span>
        </div>
        {/* Text */}
        <div className="p-3.5">
          <h3 className="font-display text-lg text-text-primary leading-tight mb-1">
            {place.name}
          </h3>
          <p className="text-[12px] text-text-muted leading-relaxed line-clamp-2">
            {place.description}
          </p>
          {place.distance_m !== undefined && (
            <span className="mt-2 inline-flex items-center gap-1 text-[11px] text-terracotta-light font-medium">
              <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                  d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                  d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
              {place.distance_m < 1000
                ? `${Math.round(place.distance_m)} m away`
                : `${(place.distance_m / 1000).toFixed(1)} km away`}
            </span>
          )}
        </div>
      </button>
    );
  }

  /* ── Horizontal card (for scroll row) ──────────────────── */
  return (
    <button
      onClick={handleClick}
      className={`group relative flex-shrink-0 w-[260px] overflow-hidden rounded-2xl 
        bg-bg-card border border-white/[0.06] text-left snap-start
        active:scale-[0.97] transition-all duration-300 ${className}`}
      style={style}
    >
      {/* Image */}
      <div className={`relative h-40 w-full bg-gradient-to-br ${gradient} overflow-hidden`}>
        {place.image && (
          <img
            src={place.image}
            alt={place.name}
            className="absolute inset-0 w-full h-full object-cover 
              opacity-80 group-hover:opacity-100 group-hover:scale-105 
              transition-all duration-500"
            loading="lazy"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-bg-deep/90 via-bg-deep/20 to-transparent" />
        {/* Rating pill */}
        <span className="absolute top-3 right-3 glass-light text-[11px] font-semibold 
          text-gold-light px-2.5 py-1 rounded-full flex items-center gap-1">
          <svg className="w-3 h-3 text-gold" fill="currentColor" viewBox="0 0 20 20">
            <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
          </svg>
          {place.rating}
        </span>
        {place.status === "ready" && (
          <span className="absolute top-3 left-3 w-2.5 h-2.5 rounded-full bg-jade border-2 border-bg-deep" />
        )}
      </div>
      {/* Body */}
      <div className="p-4">
        <div className="flex items-start gap-2">
          <span className="text-lg">{icon}</span>
          <div className="min-w-0 flex-1">
            <h3 className="font-display text-[17px] text-text-primary leading-tight truncate">
              {place.name}
            </h3>
            <p className="mt-1 text-[12px] text-text-muted leading-relaxed line-clamp-2">
              {place.description}
            </p>
          </div>
        </div>
        {place.distance_m !== undefined && (
          <div className="mt-3 flex items-center gap-1 text-[11px] text-terracotta-light font-medium">
            <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
            {place.distance_m < 1000
              ? `${Math.round(place.distance_m)} m`
              : `${(place.distance_m / 1000).toFixed(1)} km`}
          </div>
        )}
      </div>
    </button>
  );
}

/** Shape returned by GET /api/places and GET /api/places/nearby. */
export type PlaceSummary = {
  id: string;
  name: string;
  lat: number;
  lng: number;
  status: string;
  distance_m?: number;
};

const STATUS_COPY: Record<string, string> = {
  ready: "Ready to explore in 3D",
  uploaded: "Being prepared",
  processing: "Being prepared",
  failed: "Could not be prepared",
};

/**
 * Poster card for a place: its own colour scheme and its name in tall
 * condensed type. (No stock photograph: those show other temples, not the
 * scanned place.) Ready places open the 3D viewer.
 */
export function PlaceCard({ place, index = 0 }: { place: PlaceSummary; index?: number }) {
  const palette = paletteFor(place.id);
  const ready = place.status === "ready";
  const long = place.name.length > 14;
  const distance =
    place.distance_m === undefined
      ? null
      : place.distance_m < 1000
        ? `${Math.round(place.distance_m)} m away`
        : `${(place.distance_m / 1000).toFixed(1)} km away`;

  return (
    <Reveal delay={(index % 3) * 0.12} className="h-full">
      <Link
        href={`/p/${place.id}`}
        className="group relative flex aspect-[4/5] flex-col justify-between overflow-hidden rounded-[28px] p-6 shadow-[0_24px_60px_rgba(0,0,0,0.4)] outline-none ring-gold-soft transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-1.5 focus-visible:ring-4"
        style={{ background: palette.background }}
      >
        <div className="grain" />
        <div className="relative">
          <p className="eyebrow" style={{ color: palette.caption, opacity: 0.8 }}>
            {STATUS_COPY[place.status] ?? place.status}
          </p>
          <h3
            className={`poster-title mt-4 break-words transition-[letter-spacing] duration-700 group-hover:tracking-[0.02em] ${
              long ? "text-[clamp(2.6rem,9vw,3.6rem)]" : "text-[clamp(3.4rem,12vw,5rem)]"
            }`}
            style={{ color: palette.title }}
          >
            {place.name}
          </h3>
        </div>
        <span className="poster-title pointer-events-none absolute -bottom-6 -right-2 text-[9rem] text-white/[0.06]" aria-hidden>
          {String(index + 1).padStart(2, "0")}
        </span>
        <div className="relative flex items-end justify-between gap-3">
          <span className="serif-italic text-lg" style={{ color: palette.caption }}>
            {distance ?? (ready ? "Walk around it" : "Check its status")}
          </span>
          <span className="btn-gold min-h-10 px-4 text-[11px] transition-transform duration-300 group-hover:translate-x-1">
            {ready ? "Open 3D →" : "Status →"}
          </span>
        </div>
      </Link>
    </Reveal>
  );
}
