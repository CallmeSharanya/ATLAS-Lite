/**
 * PlaceCard — Heritage site card with image, name & description.
 * Clicking navigates to the 3D renderer at /p/[id].
 */
"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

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
  ready: "Ready to explore",
  uploaded: "Being prepared",
  processing: "Being prepared",
  failed: "Could not be prepared",
};

/**
 * Simple card for places from the API (no image or category data).
 * Ready places link to the 3D viewer at /p/[id].
 */
export function PlaceCard({ place }: { place: PlaceSummary }) {
  const ready = place.status === "ready";
  return (
    <Link
      href={`/p/${place.id}`}
      className="block rounded-3xl border border-[#dce4dc] bg-white p-6 shadow-[0_8px_24px_rgba(35,65,48,0.06)] transition hover:border-[#1f5c4d]"
    >
      <p className={`text-xs font-bold uppercase tracking-[0.16em] ${ready ? "text-[#1f5c4d]" : "text-[#c47a3a]"}`}>
        {STATUS_COPY[place.status] ?? place.status}
      </p>
      <h3 className="mt-2 text-xl font-bold tracking-tight text-[#18382d]">{place.name}</h3>
      {place.distance_m !== undefined && (
        <p className="mt-1 text-sm text-[#6d7f73]">
          {place.distance_m < 1000
            ? `${Math.round(place.distance_m)} m away`
            : `${(place.distance_m / 1000).toFixed(1)} km away`}
        </p>
      )}
      <p className="mt-5 text-sm font-bold text-[#1f5c4d]">{ready ? "Open 3D →" : "See status →"}</p>
    </Link>
  );
}
