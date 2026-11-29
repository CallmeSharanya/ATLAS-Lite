"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { motion, useReducedMotion, useScroll, useTransform } from "motion/react";
import { PlaceCard, type PlaceSummary } from "@/components/PlaceCard";
import { Photo } from "@/components/poster/Photo";
import { PosterFooter } from "@/components/poster/PosterFooter";
import { PosterNav } from "@/components/poster/PosterNav";
import { PosterTitle } from "@/components/poster/PosterTitle";
import { PHOTOS } from "@/components/poster/photos";
import { Reveal } from "@/components/poster/Reveal";

type SearchState = "idle" | "locating" | "nearby" | "preparing" | "browse" | "empty" | "error";
type Coords = { lat: number; lng: number };

export default function Home() {
  const [state, setState] = useState<SearchState>("idle");
  const [savedPlaces, setSavedPlaces] = useState<PlaceSummary[]>([]);
  const [places, setPlaces] = useState<PlaceSummary[]>([]);
  const [message, setMessage] = useState("");
  const [coords, setCoords] = useState<Coords | null>(null);
  const [action, setAction] = useState<"near" | "browse">("near");
  const reduce = useReducedMotion();

  // Ready places first; otherwise a nearby place that is still being prepared.
  const searchNearby = useCallback(async ({ lat, lng }: Coords) => {
    const response = await fetch(`/api/places/nearby?lat=${lat}&lng=${lng}`, { cache: "no-store" });
    const data: PlaceSummary[] = await response.json().catch(() => []);
    if (!response.ok) {
      throw new Error((data as unknown as { error?: string }).error || "Could not search nearby places.");
    }
    const ready = data.filter((place) => place.status === "ready");
    const preparing = data.filter((place) => place.status === "uploaded" || place.status === "processing");
    if (ready.length) {
      setPlaces(ready);
      setState("nearby");
    } else if (preparing.length) {
      setPlaces(preparing);
      setState("preparing");
    } else {
      setPlaces([]);
      setState("empty");
    }
  }, []);

  // While a nearby scan is being prepared, check again every 10 seconds.
  useEffect(() => {
    if (state !== "preparing" || !coords) return;
    const timer = window.setInterval(() => {
      searchNearby(coords).catch(() => undefined);
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [state, coords, searchNearby]);

  async function findNearby() {
    setAction("near");
    setState("locating");
    setMessage("");
    if (!navigator.geolocation) {
      setMessage("Location is not available on this device. You can browse all places instead.");
      setState("error");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async ({ coords }) => {
        // The visitor's location is only used for this search and never saved.
        const here = { lat: coords.latitude, lng: coords.longitude };
        setCoords(here);
        try {
          await searchNearby(here);
        } catch (error) {
          setMessage(error instanceof Error ? error.message : "Could not search nearby places.");
          setState("error");
        }
      },
      () => {
        setMessage("We could not use your location. You can browse all places instead.");
        setState("error");
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
    );
  }

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/places?saved=1", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (response.ok && !controller.signal.aborted) {
          const saved = await response.json();
          if (!controller.signal.aborted) setSavedPlaces(saved);
        }
      }).catch(() => undefined);
    return () => controller.abort();
  }, []);

  async function browsePlaces() {
    setAction("browse");
    setState("locating");
    setMessage("");
    try {
      const response = await fetch("/api/places", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load places.");
      setPlaces(data);
      setState("browse");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not load places.");
      setState("error");
    }
  }

  const showResults = ["nearby", "preparing", "browse", "empty"].includes(state);
  const busy = state === "locating";

  // Bring the results into view when they arrive.
  const resultsRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (showResults || message) resultsRef.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  }, [showResults, message, reduce]);

  // Parallax: the title rises and fades faster than the photograph.
  const heroRef = useRef<HTMLElement | null>(null);
  const { scrollYProgress } = useScroll({ target: heroRef, offset: ["start start", "end start"] });
  const titleY = useTransform(scrollYProgress, [0, 1], ["0%", "40%"]);
  const photoY = useTransform(scrollYProgress, [0, 1], ["0%", "12%"]);
  const fade = useTransform(scrollYProgress, [0, 0.75], [1, 0]);

  return (
    <div className="poster-page min-h-dvh">
      <PosterNav />

      {/* ── Hero poster ─────────────────────────────────────── */}
      <section ref={heroRef} className="relative h-[100svh] min-h-[620px] overflow-hidden">
        <motion.div
          className="absolute inset-0"
          style={reduce ? undefined : { y: photoY }}
          initial={reduce ? false : { opacity: 0, scale: 1.06 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 2.2, ease: [0.22, 1, 0.36, 1] }}
        >
          {/* Sky sampled from the photo fills the hero; the whole gopuram stands
              at the bottom, sized so its tip starts below the title. Its own sky
              (top) and sides fade into the gradient. */}
          <div
            className="absolute inset-0"
            style={{ background: "linear-gradient(180deg, #6a5362 0%, #94666a 25%, #ca705c 50%, #d77a55 74%, #2a1c18 100%)" }}
          />
          <div className="absolute bottom-0 left-1/2 aspect-[896/1019] h-[70svh] -translate-x-1/2 translate-y-[10%] [-webkit-mask-composite:source-in] [mask-composite:intersect] [mask-image:linear-gradient(180deg,transparent,black_24%),linear-gradient(90deg,transparent,black_18%,black_82%,transparent)] sm:h-[72vh]">
            <Photo photo={PHOTOS["gopuram-sunset"]} position="50% 50%" drift priority sizes="(min-width: 640px) 70vh, 140vw" />
          </div>
        </motion.div>
        <div className="absolute inset-0 bg-gradient-to-b from-night/30 via-transparent to-night" />
        <div className="grain" />

        <motion.div style={reduce ? undefined : { y: titleY, opacity: fade }} className="absolute inset-x-0 top-[15%] z-10 px-5 text-center">
          <motion.p
            initial={reduce ? false : { opacity: 0, letterSpacing: "0.55em" }}
            animate={{ opacity: 0.9, letterSpacing: "0.3em" }}
            transition={{ duration: 1.4, delay: 0.3 }}
            className="eyebrow"
          >
            Heritage in 3D · scanned by the community
          </motion.p>
          <PosterTitle
            text="Atlas"
            delay={0.35}
            stagger={0.08}
            className="mt-3 text-[clamp(7rem,34vw,9rem)] text-gold-pale sm:text-[clamp(7rem,15vw,12rem)]"
          />
          <motion.p
            initial={reduce ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 1.2, delay: 1 }}
            className="serif-italic mt-2 text-2xl text-cream [text-shadow:0_2px_14px_rgba(0,0,0,0.5)] sm:text-3xl"
          >
            Stories that stay in place.
          </motion.p>
        </motion.div>

        <motion.div
          initial={reduce ? false : { opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 1, delay: 1.3, ease: [0.22, 1, 0.36, 1] }}
          className="absolute inset-x-0 bottom-10 z-20 mx-auto flex max-w-md flex-col gap-3 px-5 sm:bottom-14 sm:max-w-none sm:flex-row sm:justify-center"
        >
          <button onClick={findNearby} disabled={busy} className="btn-gold">
            {busy && action === "near" ? "Looking around you…" : "Find places near me"}
          </button>
          <button onClick={browsePlaces} disabled={busy} className="btn-ghost">
            {busy && action === "browse" ? "Loading places…" : "Browse all places"}
          </button>
          <Link href="/reconstruct" className="btn-ghost">Create a 3D model or 360 view</Link>
        </motion.div>

      </section>

      {/* ── How it works: three photo posters ──────────────── */}
      <section className="mx-auto max-w-6xl px-5 py-20 sm:px-8">
        <Reveal>
          <p className="eyebrow text-gold-soft">How it works</p>
          <h2 className="poster-title mt-3 text-[clamp(3rem,9vw,5.5rem)] text-cream">Scan · Explore · Listen</h2>
        </Reveal>
        <div className="mt-10 grid gap-5 sm:grid-cols-3">
          {STEPS.map((step, index) => (
            <Reveal key={step.title} delay={index * 0.15}>
              <article className="group relative aspect-[3/4] overflow-hidden rounded-[28px] shadow-[0_24px_60px_rgba(0,0,0,0.4)]">
                {/* "zoom" crops in close (the Listen card shows the hero gopuram's carved crown). */}
                <div className="absolute inset-0" style={{ transform: `scale(${step.zoom})`, transformOrigin: step.origin }}>
                  <Photo
                    photo={PHOTOS[step.photo]}
                    position={step.position}
                    quality={85}
                    sizes={`(min-width: 640px) ${Math.round(33 * step.zoom)}vw, ${Math.round(100 * step.zoom)}vw`}
                    className="transition-transform duration-[1.6s] ease-out group-hover:scale-105"
                  />
                </div>
                <div className="absolute inset-0 bg-gradient-to-t from-night via-night/45 to-night/10" />
                <div className="grain" />
                <div className="relative flex h-full flex-col justify-between p-6">
                  <p className="poster-title text-[5.5rem] text-cream/25">{String(index + 1).padStart(2, "0")}</p>
                  <div>
                    <h3 className="poster-title text-5xl text-gold-soft">{step.title}</h3>
                    <p className="serif-italic mt-3 text-xl leading-snug text-cream">{step.text}</p>
                  </div>
                </div>
              </article>
            </Reveal>
          ))}
        </div>
      </section>

      {/* ── Wide photo band ─────────────────────────────────── */}
      <section className="mx-auto max-w-6xl px-5 sm:px-8">
        <Reveal>
          <div className="relative aspect-[4/3] overflow-hidden rounded-[28px] sm:aspect-[21/9]">
            <Photo photo={PHOTOS["backwaters-sunset"]} position="50% 55%" drift sizes="100vw" />
            <div className="absolute inset-0 bg-gradient-to-r from-night/85 via-night/30 to-transparent" />
            <div className="grain" />
            <div className="relative flex h-full max-w-xl flex-col justify-end p-6 sm:justify-center sm:p-12">
              <p className="poster-title text-[clamp(2.4rem,6vw,4.5rem)] text-cream">Look closely.</p>
              <p className="poster-title text-[clamp(2.4rem,6vw,4.5rem)] text-gold-soft">Leave a trace.</p>
              <p className="serif-italic mt-4 text-xl leading-snug text-cream/85">
                Every scan becomes a record that others can walk around, long after the visit.
              </p>
            </div>
          </div>
        </Reveal>
      </section>

      {/* ── Places ─────────────────────────────────────────── */}
      <section id="places" ref={resultsRef} className="mx-auto max-w-6xl scroll-mt-6 px-5 pb-24 pt-20 sm:px-8">
        <Reveal>
          <p className="eyebrow text-gold-soft">
            {state === "nearby" || state === "preparing" ? "Near you" : "Community places"}
          </p>
          <h2 className="poster-title mt-3 text-[clamp(3rem,9vw,5.5rem)] text-cream">
            {state === "empty" ? "Nothing here yet" : state === "preparing" ? "Almost ready" : "Places to explore"}
          </h2>
        </Reveal>

        {!showResults && !message && (
          <div className="mt-6">
            <p className="serif-italic text-2xl text-cream/80">Find what has been scanned near you, or browse every place.</p>
            <div className="mt-6 flex flex-wrap gap-3">
              <button onClick={findNearby} disabled={busy} className="btn-gold">
                Near me
              </button>
              <button onClick={browsePlaces} disabled={busy} className="btn-ghost">
                All places
              </button>
            </div>
          </div>
        )}

        {message && (
          <div className="mt-8 max-w-xl rounded-2xl border border-terracotta-deep/60 bg-temple/30 p-5">
            <p>{message}</p>
            {state === "error" && (
              <div className="mt-3 flex gap-5 text-xs font-bold uppercase tracking-[0.16em] text-gold-pale">
                <button onClick={browsePlaces} className="draw-link">
                  Browse all places
                </button>
                <Link href="/scan" className="draw-link">
                  Scan a new place
                </Link>
              </div>
            )}
          </div>
        )}

        {state === "preparing" && (
          <p className="serif-italic mt-4 max-w-xl text-xl text-cream/85">
            Someone scanned this place and it is being prepared. This page checks again every 10 seconds.
          </p>
        )}

        {state === "empty" && (
          <div className="mt-8 max-w-xl rounded-[28px] border border-dashed border-gold-soft/50 p-8">
            <p className="serif-italic text-2xl">Nobody has scanned this place yet. Be the first to preserve it.</p>
            <Link href="/scan" className="btn-gold mt-6">
              Start a scan
            </Link>
          </div>
        )}

        {(state === "nearby" || state === "preparing" || state === "browse" || (state === "idle" && savedPlaces.length > 0)) && (
          <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {(state === "idle" ? savedPlaces : state === "browse" ? places : places.slice(0, 3)).map((place, index) => (
              <PlaceCard key={place.id} place={place} index={index} />
            ))}
          </div>
        )}
      </section>

      <PosterFooter />
    </div>
  );
}

const STEPS = [
  {
    title: "Scan",
    text: "Walk slowly around a monument with Scaniverse on your phone and upload the 3D scan.",
    photo: "rock-temple-dusk",
    position: "68% 50%",
    zoom: 1,
    origin: "50% 50%",
  },
  {
    title: "Explore",
    text: "Open it in any phone browser. It appears in seconds, then sharpens to full detail.",
    photo: "gopuram-tank-illustration",
    position: "50% 45%",
    zoom: 1,
    origin: "50% 50%",
  },
  {
    title: "Listen",
    text: "Tap a spot to hear its story, with every claim marked documented, oral tradition or unverified.",
    photo: "gopuram-sunset",
    position: "50% 35%",
    zoom: 1.9,
    origin: "50% 30%",
  },
];
