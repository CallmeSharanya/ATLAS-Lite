"use client";

import Link from "next/link";
import { useState } from "react";
import { AtlasShell, PrimaryButton, StatusNotice } from "@/components/AtlasShell";
import { PlaceCard, type PlaceSummary } from "@/components/PlaceCard";

type SearchState = "idle" | "locating" | "nearby" | "browse" | "empty" | "error";

export default function Home() {
  const [state, setState] = useState<SearchState>("idle");
  const [places, setPlaces] = useState<PlaceSummary[]>([]);
  const [message, setMessage] = useState("");

  async function findNearby() {
    setState("locating");
    setMessage("");
    if (!navigator.geolocation) {
      setMessage("Location is not available on this device. You can browse all places instead.");
      setState("error");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async ({ coords }) => {
        try {
          const response = await fetch(`/api/places/nearby?lat=${coords.latitude}&lng=${coords.longitude}`);
          const data = await response.json();
          if (!response.ok) throw new Error(data.error || "Could not search nearby places.");
          setPlaces(data);
          setState(data.length ? "nearby" : "empty");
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

  async function browsePlaces() {
    setState("locating");
    setMessage("");
    try {
      const response = await fetch("/api/places");
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load places.");
      setPlaces(data);
      setState("browse");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not load places.");
      setState("error");
    }
  }

  const showResults = ["nearby", "browse", "empty"].includes(state);
  return (
    <AtlasShell>
      <main className="mx-auto max-w-6xl px-5 pb-16 sm:px-8">
        <section className="grid gap-10 py-14 sm:py-20 lg:grid-cols-[1.05fr_0.95fr] lg:items-center">
          <div>
            <p className="text-sm font-bold uppercase tracking-[0.2em] text-[#c47a3a]">Explore where you are</p>
            <h1 className="mt-5 max-w-xl text-5xl font-bold leading-[1.02] tracking-[-0.05em] text-[#18382d] sm:text-7xl">
              Stories that stay in place.
            </h1>
            <p className="mt-6 max-w-lg text-lg leading-8 text-[#5f7167]">
              Discover community-made 3D scans of heritage places, or help preserve one for the next visitor.
            </p>
            <div className="mt-8 max-w-sm">
              <PrimaryButton onClick={findNearby}>
                {state === "locating" ? "Finding places…" : "Find or scan this place"}
              </PrimaryButton>
            </div>
            <Link href="/reconstruct" className="mt-4 block w-fit text-sm font-bold text-[#1f5c4d] underline underline-offset-4">Create a 3D model from photos or video</Link>
            <button onClick={browsePlaces} className="mt-4 text-sm font-bold text-[#1f5c4d] underline-offset-4 hover:underline">
              Browse all places
            </button>
          </div>
          <div className="relative min-h-[300px] overflow-hidden rounded-[2.5rem] bg-[#dcebe1] p-8 sm:min-h-[390px]">
            <div className="absolute -right-10 -top-16 size-64 rounded-full border-[24px] border-[#b8d5c1]" />
            <div className="absolute bottom-8 left-8 right-8 rounded-3xl bg-[#1f5c4d] p-6 text-white shadow-xl">
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#b8d5c1]">Atlas principle</p>
              <p className="mt-3 text-2xl font-bold leading-tight">Look closely. Leave a trace for others.</p>
            </div>
          </div>
        </section>
        {message && <StatusNotice>{message}</StatusNotice>}
        {state === "error" && (
          <div className="mt-4 max-w-sm">
            <Link href="/scan" className="text-sm font-bold text-[#1f5c4d] underline underline-offset-4">Scan a new place</Link>
          </div>
        )}
        {showResults && (
          <section className="border-t border-[#dce4dc] pt-10">
            <div className="mb-6">
              <p className="text-sm font-bold uppercase tracking-[0.16em] text-[#7b8b81]">{state === "nearby" ? "Near you" : "Community places"}</p>
              <h2 className="mt-2 text-3xl font-bold tracking-tight">{state === "empty" ? "No scans here yet" : "Places to explore"}</h2>
            </div>
            {state === "empty" ? (
              <div className="rounded-3xl border border-dashed border-[#b9cbbd] bg-white p-7">
                <p className="text-[#5f7167]">Nobody has scanned this place yet. Be the first to preserve it.</p>
                <Link href="/scan" className="mt-5 inline-block rounded-xl bg-[#1f5c4d] px-5 py-3 text-sm font-bold text-white">Start a scan</Link>
              </div>
            ) : (
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {places.slice(0, 3).map((place) => <PlaceCard key={place.id} place={place} />)}
              </div>
            )}
          </section>
        )}
      </main>
    </AtlasShell>
  );
}
