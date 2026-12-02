"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  displayLabel,
  STORY_LABELS,
  storyStatus,
  type Story,
  type StoryControls,
  type StoryLabel,
  type StoryPoint,
  type StoryView,
} from "@/lib/stories";
import { getAdminToken } from "@/lib/adminClient";

const MALE_VOICE = /\b(ravi|prabhat|hemant|madhur|male|man)\b/i;
const FEMALE_VOICE = /\b(heera|neerja|veena|swara|kalpana|lekha|aditi|raveena|female|woman)\b/i;

/** An Indian English voice, female where the device says so; null when the device has none. */
function indianFemaleVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  const indian = voices.filter((voice) => voice.lang.replace("_", "-").toLowerCase() === "en-in" && !MALE_VOICE.test(voice.name));
  return indian.find((voice) => FEMALE_VOICE.test(voice.name)) ?? indian[0] ?? null;
}

/** The admin's reviewer name saved on this device by the review list. */
function reviewerName(): string {
  try {
    return localStorage.getItem("atlas.reviewer") ?? "";
  } catch {
    return "";
  }
}

type Idea = { label: string; look_for: string };
type FoundSources = {
  text: string;
  citations: { url: string; title: string }[];
  searchSuggestionsHtml: string[];
  /** Pages checked on the server (fallback when web search is unavailable): safe to use directly. */
  checked?: { url: string; title: string }[];
};

/** Badge text and colours: pending stories always read "Unverified · awaiting review". */
function StoryBadge({ story }: { story: Story }) {
  const pending = storyStatus(story) !== "approved";
  const label = displayLabel(story);
  const tone = pending
    ? "border border-cream/40 text-cream"
    : label === "documented"
      ? "bg-[#1f5c4d] text-cream"
      : label === "oral_tradition"
        ? "bg-terracotta-deep text-cream"
        : "bg-cream/15 text-cream";
  return (
    <span className={`inline-block rounded-full px-3 py-1 text-[11px] font-bold uppercase tracking-[0.14em] ${tone}`}>
      {pending ? "Unverified · awaiting review" : STORY_LABELS[label]}
    </span>
  );
}

/**
 * Stories on a scan: visitors tap pins to read or hear them; anyone can
 * pin a new one, optionally starting from Gemini ideas
 * and a Gemini draft. Every new story waits for admin review and shows as
 * Unverified until then.
 *
 * layout "inline": controls above and the panel below the viewer (scrolling page).
 * layout "overlay": a full-screen viewer with a floating button and a bottom sheet.
 */
export default function StoryExperience({
  id,
  view,
  layout = "inline",
  hidePinList = false,
  admin = false,
  onAdded,
  children,
}: {
  id: string;
  view: StoryView;
  layout?: "inline" | "overlay";
  hidePinList?: boolean;
  /** Admin page: hotspots are added already approved (sent with the admin token). */
  admin?: boolean;
  onAdded?: (story: Story) => void;
  children: (controls: StoryControls) => ReactNode;
}) {
  const [pins, setPins] = useState<Story[]>([]);
  const [placing, setPlacing] = useState(false);
  const [point, setPoint] = useState<StoryPoint | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [playOnOpen, setPlayOnOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [source, setSource] = useState("");
  const [label, setLabel] = useState<StoryLabel>("unverified");
  const [aiAssisted, setAiAssisted] = useState(false);
  const [ideas, setIdeas] = useState<Idea[]>([]);
  const [lookFor, setLookFor] = useState("");
  const [thinking, setThinking] = useState<"" | "ideas" | "draft" | "sources">("");
  const [found, setFound] = useState<FoundSources | null>(null);
  const [clip, setClip] = useState<Blob | null>(null);
  const [preview, setPreview] = useState("");
  const [asking, setAsking] = useState(false);
  const [recording, setRecording] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [notice, setNotice] = useState("");
  const requesting = useRef(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const active = useRef(false);
  const section = useRef<HTMLElement>(null);
  const endpoint = "/api/places/" + encodeURIComponent(id) + "/stories";
  const story = pins.find((pin) => pin.id === selected);
  const overlay = layout === "overlay";

  useEffect(() => {
    active.current = true;
    const controller = new AbortController();
    fetch(endpoint, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Could not load stories.");
        return (await response.json()) as Story[];
      })
      .then((stories) => {
        if (!controller.signal.aborted) setPins((current) => [...stories, ...current.filter((pin) => !stories.some((entry) => entry.id === pin.id))]);
      })
      .catch(() => {
        if (!controller.signal.aborted && navigator.onLine) setMessage("Could not load stories.");
      });
    return () => {
      active.current = false;
      controller.abort();
      if (timer.current) clearTimeout(timer.current);
      if (recorder.current) {
        recorder.current.onstop = null;
        recorder.current.stream.getTracks().forEach((track) => track.stop());
      }
      window.speechSynthesis?.cancel();
    };
  }, [endpoint]);

  useEffect(() => {
    if (!clip) {
      setPreview("");
      return;
    }
    const url = URL.createObjectURL(clip);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [clip]);

  function scrollToPanel() {
    if (!overlay) requestAnimationFrame(() => section.current?.scrollIntoView({ block: "nearest" }));
  }

  async function record() {
    if (recorder.current?.state === "recording") {
      recorder.current.stop();
      return;
    }
    if (requesting.current) return;
    requesting.current = true;
    setAsking(true);
    setMessage("");
    let stream: MediaStream | undefined;
    try {
      if (!navigator.mediaDevices || typeof MediaRecorder === "undefined") throw new Error();
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!active.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      const mimeType = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4"].find((type) => MediaRecorder.isTypeSupported(type));
      const instance = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 64000 });
      recorder.current = instance;
      const chunks: Blob[] = [];
      instance.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };
      instance.onstop = () => {
        if (timer.current) clearTimeout(timer.current);
        instance.stream.getTracks().forEach((track) => track.stop());
        recorder.current = null;
        setRecording(false);
        const blob = new Blob(chunks, { type: instance.mimeType });
        setClip(blob.size ? blob : null);
      };
      instance.start();
      setRecording(true);
      setClip(null);
      timer.current = setTimeout(() => {
        if (instance.state === "recording") instance.stop();
      }, 60000);
    } catch {
      stream?.getTracks().forEach((track) => track.stop());
      setMessage("Microphone access is unavailable. You can type your story.");
    } finally {
      requesting.current = false;
      if (active.current) setAsking(false);
    }
  }

  // Fallback only, until the worker's narration audio exists: read with the device's
  // voice, preferring an Indian English female voice like the narration audio.
  function speak(entry: Story) {
    if (!window.speechSynthesis) {
      setMessage("Read-aloud is unavailable in this browser.");
      return;
    }
    window.speechSynthesis.cancel();
    const prefix = storyStatus(entry) === "approved" ? STORY_LABELS[entry.label] : "Unverified story";
    const utterance = new SpeechSynthesisUtterance(prefix + ". " + entry.title + ". " + entry.text);
    utterance.lang = "en-IN";
    const voice = indianFemaleVoice(window.speechSynthesis.getVoices());
    if (voice) utterance.voice = voice;
    window.speechSynthesis.speak(utterance);
  }

  function open(storyId: string, listen = true) {
    window.speechSynthesis?.cancel();
    setSelected(storyId);
    setPoint(null);
    setPlayOnOpen(listen);
    const chosen = pins.find((pin) => pin.id === storyId);
    // Only one voice at a time: the narration audio (or the recording) plays by itself.
    if (listen && chosen && !chosen.narration_audio && !chosen.audioType && chosen.text) speak(chosen);
    scrollToPanel();
  }

  function startPlacing() {
    setSelected(null);
    setPoint(null);
    setMessage("");
    setNotice("");
    setPlacing(true);
  }

  function place(at: StoryPoint) {
    setPoint(at);
    setPlacing(false);
    setSelected(null);
    setMessage("");
    scrollToPanel();
  }

  function resetForm() {
    setPoint(null);
    setTitle("");
    setText("");
    setSource("");
    setLabel("unverified");
    setClip(null);
    setAiAssisted(false);
    setLookFor("");
    setFound(null);
  }

  // Gemini searches the web for where the narration can be checked. Nothing is saved:
  // the contributor opens a page and pastes its address as the source if it fits.
  async function findSources() {
    if (!title.trim() && !text.trim()) {
      setMessage("Write a title or the narration first, then Gemini can look for sources.");
      return;
    }
    setThinking("sources");
    setMessage("");
    try {
      const response = await fetch(endpoint + "/suggest", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mode: "sources", title, text }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Gemini could not search this time.");
      setFound(result as FoundSources);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Gemini could not search this time.");
    } finally {
      setThinking("");
    }
  }

  async function askGemini(mode: "ideas" | "draft") {
    if (mode === "draft" && !title.trim()) {
      setMessage("Type a title for the spot first (or pick a Gemini suggestion), so Gemini knows what to write about.");
      return;
    }
    setThinking(mode);
    setMessage("");
    try {
      const response = await fetch(endpoint + "/suggest", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(mode === "ideas" ? { mode } : { mode, title }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Gemini could not help this time.");
      if (mode === "ideas") {
        setIdeas(result.ideas as Idea[]);
      } else {
        setText(result.text);
        setLabel(result.label);
        setSource(result.source ?? "");
        setAiAssisted(true);
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Gemini could not help this time.");
    } finally {
      setThinking("");
    }
  }

  async function submit() {
    if (!point || saving || recording || requesting.current) return;
    const basket = new FormData();
    basket.set("title", title.trim());
    basket.set("text", text.trim());
    basket.set("label", label);
    if (source.trim()) basket.set("source", source.trim());
    basket.set("position", JSON.stringify(point));
    basket.set("view", view);
    if (aiAssisted) basket.set("ai_assisted", "1");
    if (clip) basket.set("audio", clip, "recording");
    if (admin) basket.set("reviewer", reviewerName());
    setSaving(true);
    setMessage("");
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        body: basket,
        ...(admin ? { headers: { "x-admin-token": getAdminToken() } } : {}),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not send the hotspot.");
      setPins((current) => [...current, result as Story]);
      resetForm();
      onAdded?.(result as Story);
      setNotice(admin ? "Hotspot added and approved." : "Thanks. Your hotspot is pinned and shows as Unverified until an admin reviews it.");
      if (!admin) open(result.id, false);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not send the story.");
    } finally {
      setSaving(false);
    }
  }

  const field = "mt-1 block w-full min-h-11 rounded-lg border border-cream/25 bg-black/25 px-3 py-2 text-base text-cream";
  const busy = asking || recording || saving || Boolean(thinking);

  const storyCard = story && (
    <article className="space-y-3 rounded-2xl border border-cream/20 bg-night p-5 text-cream">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <StoryBadge story={story} />
          <h3 className="mt-2 break-words text-lg font-semibold text-gold-pale">{story.title}</h3>
        </div>
        <button
          type="button"
          onClick={() => {
            window.speechSynthesis?.cancel();
            setSelected(null);
          }}
          className="grid size-11 shrink-0 place-items-center rounded-full border border-cream/30 text-xl"
          aria-label="Close story"
        >
          ×
        </button>
      </div>
      {story.text && <p className="whitespace-pre-wrap break-words leading-relaxed">{story.text}</p>}
      {story.source && (
        <a className="inline-block text-sm text-gold-pale underline" href={story.source} target="_blank" rel="noreferrer">
          View source
        </a>
      )}
      {story.narration_audio && (
        <div className="space-y-1">
          <p className="text-xs uppercase tracking-wide text-cream/65">Narration</p>
          <audio key={story.id + ":narration"} controls autoPlay={playOnOpen} preload="none" src={endpoint + "?narration=" + story.id} className="w-full" />
        </div>
      )}
      {story.audioType && (
        <div className="space-y-1">
          <p className="text-xs uppercase tracking-wide text-cream/65">Contributor&apos;s recording</p>
          <audio key={story.id + ":voice"} controls autoPlay={playOnOpen && !story.narration_audio} preload="none" src={endpoint + "?audio=" + story.id} className="w-full" />
        </div>
      )}
      {!story.narration_audio && story.text && (
        <div className="space-y-1">
          <button type="button" className="btn-ghost" onClick={() => speak(story)}>
            Listen
          </button>
          <p className="text-xs text-cream/60">The narration audio is being prepared; this reads it with your device&apos;s voice.</p>
        </div>
      )}
      <p className="text-xs text-cream/65">
        {storyStatus(story) === "approved"
          ? `Reviewed by ${story.reviewer}${story.ai_assisted ? " · drafted with Gemini" : ""}`
          : `Shared by a contributor${story.ai_assisted ? ", drafted with Gemini" : ""}. Not yet checked by an admin.`}
      </p>
    </article>
  );

  const form = point && (
    <form
      className="space-y-4 rounded-2xl border border-cream/20 bg-night p-5 text-cream"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div className="flex items-start justify-between gap-3">
        <h3 className="poster-title text-2xl text-gold-pale">Hotspot narration</h3>
        <button type="button" onClick={resetForm} className="grid size-11 shrink-0 place-items-center rounded-full border border-cream/30 text-xl" aria-label="Cancel story">
          ×
        </button>
      </div>
      <fieldset disabled={saving} className="space-y-3">
        <label className="block text-sm">
          Title
          <input value={title} onChange={(event) => setTitle(event.target.value)} required maxLength={100} placeholder="e.g. Carved doorway" className={field} />
        </label>
        {lookFor && <p className="text-xs text-cream/70">Gemini tip: {lookFor}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-ghost" disabled={busy} onClick={() => void askGemini("draft")}>
            {thinking === "draft" ? "Drafting…" : "Draft narration with Gemini"}
          </button>
        </div>
        {!title.trim() && <p className="text-xs text-cream/70">Type a title, then Gemini can draft the narration for you.</p>}
        {aiAssisted && (
          <p className="rounded-xl border border-gold-soft/40 bg-gold-soft/10 p-3 text-xs leading-relaxed">
            Gemini drafted this text. Check every sentence and edit it before sending; an admin reviews it before it counts as verified.
          </p>
        )}
        <label className="block text-sm">
          Narration
          <textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            maxLength={3000}
            rows={5}
            required={!clip && !recording}
            className={field}
          />
        </label>
        <label className="block text-sm">
          Your claim label
          <select value={label} onChange={(event) => setLabel(event.target.value as StoryLabel)} className={field + " bg-night"}>
            {Object.entries(STORY_LABELS).map(([key, value]) => (
              <option key={key} value={key}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm">
          Source link {label === "documented" ? "(required for Documented)" : "(optional)"}
          <input
            value={source}
            onChange={(event) => setSource(event.target.value)}
            type="url"
            inputMode="url"
            maxLength={2048}
            required={label === "documented"}
            placeholder="https://… a page that supports this"
            className={field}
          />
        </label>
        <button type="button" className="btn-ghost" disabled={busy} onClick={() => void findSources()}>
          {thinking === "sources" ? "Searching…" : "Find sources with Gemini"}
        </button>
        {found && (
          <div className="space-y-2 rounded-xl border border-cream/20 bg-black/25 p-3 text-sm">
            <div className="flex items-start justify-between gap-3">
              <p className="font-semibold text-gold-pale">Gemini&apos;s search (not saved)</p>
              <button type="button" className="text-xs underline" onClick={() => setFound(null)}>
                Close
              </button>
            </div>
            {found.text && <p className="leading-relaxed text-cream/90">{found.text}</p>}
            {found.citations.length > 0 ? (
              <ul className="space-y-1">
                {found.citations.map((citation) => (
                  <li key={citation.url}>
                    <a href={citation.url} target="_blank" rel="noopener noreferrer" className="break-words text-gold-pale underline">
                      {citation.title} ↗
                    </a>
                  </li>
                ))}
              </ul>
            ) : (
              !found.checked?.length && <p className="text-cream/70">No web pages were cited.</p>
            )}
            {found.checked && found.checked.length > 0 && (
              <ul className="space-y-2">
                {found.checked.map((page) => (
                  <li key={page.url} className="flex flex-wrap items-center gap-2">
                    <a href={page.url} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 break-words text-gold-pale underline">
                      {page.title} ↗
                    </a>
                    <button
                      type="button"
                      onClick={() => setSource(page.url)}
                      className={`min-h-9 rounded-full border px-3 text-xs ${source === page.url ? "border-gold-soft bg-gold-soft text-night" : "border-gold-soft/50 text-gold-pale"}`}
                    >
                      {source === page.url ? "Used as source" : "Use this source"}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {found.searchSuggestionsHtml.map((html, index) => (
              <iframe
                key={index}
                title="Google search suggestions"
                sandbox="allow-popups allow-popups-to-escape-sandbox"
                srcDoc={`<base target="_blank">${html}`}
                className="h-24 w-full rounded-lg border-0 bg-white"
              />
            ))}
            <p className="text-xs text-cream/70">
              Open a page and read it. If it really supports your narration, copy the page&apos;s address from your browser
              into Source link above.
            </p>
          </div>
        )}
        <button type="button" className="btn-ghost" disabled={asking} onClick={() => void record()}>
          {asking ? "Requesting microphone…" : recording ? "Stop recording" : clip ? "Record again" : "Record voice"}
        </button>
        {clip && (
          <div className="space-y-2 text-sm">
            <p>
              Recording attached.{" "}
              <button type="button" className="underline" onClick={() => setClip(null)}>
                Remove
              </button>
            </p>
            {preview && <audio aria-label="Preview your recording" controls src={preview} className="w-full" />}
          </div>
        )}
        <p className="text-xs leading-relaxed text-cream/75">
          {admin
            ? "Hotspots you add here are approved straight away."
            : "Your hotspot appears straight away, labelled Unverified, until an admin approves it. Leave out private details and only record voices with permission."}
        </p>
        <button type="submit" className="btn-gold w-full" disabled={busy}>
          {saving ? "Sending…" : admin ? "Add hotspot" : "Send for review"}
        </button>
      </fieldset>
    </form>
  );

  const ideaPicker = placing && (
    <div className="space-y-3 rounded-2xl border border-cream/20 bg-night/90 p-4 text-cream">
      <p className="text-sm">
        {view === "splat" ? "Drag the crosshair onto the spot (or tap the spot), then tap Pin here." : "Tap the spot in the viewer to pin your hotspot."}
      </p>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <button type="button" className="btn-ghost" disabled={Boolean(thinking)} onClick={() => void askGemini("ideas")}>
          {thinking === "ideas" ? "Thinking…" : "Suggest hotspots with Gemini"}
        </button>
      </div>
      {ideas.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {ideas.map((idea) => (
            <li key={idea.label}>
              <button
                type="button"
                onClick={() => {
                  setTitle(idea.label);
                  setLookFor(idea.look_for);
                }}
                className={`min-h-10 rounded-full border px-3 text-sm ${title === idea.label ? "border-gold-soft bg-gold-soft text-night" : "border-gold-soft/45 text-gold-pale"}`}
                title={idea.look_for}
              >
                {idea.label}
              </button>
            </li>
          ))}
        </ul>
      )}
      {title && lookFor && <p className="text-xs text-cream/75">Look for: {lookFor}</p>}
    </div>
  );

  const alerts = (
    <>
      {notice && <p role="status" className="rounded-xl border border-gold-soft/40 bg-night/90 p-3 text-sm text-cream">{notice}</p>}
      {message && <p role="alert" className="rounded-xl border border-terracotta/60 bg-temple/80 p-3 text-sm text-cream">{message}</p>}
    </>
  );

  const toggle = (
    <button
      type="button"
      className={overlay ? "btn-gold min-h-11 px-4 shadow-lg" : "btn-ghost"}
      disabled={asking || recording || saving}
      onClick={() => (placing ? setPlacing(false) : startPlacing())}
    >
      {placing ? "Cancel" : "Add a hotspot"}
    </button>
  );

  const controls: StoryControls = { pins, placing, onPlace: place, onOpen: open };

  if (overlay) {
    const sheet = ideaPicker || form || storyCard || notice || message;
    return (
      <div className="relative h-full w-full">
        {children(controls)}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-30 flex flex-col items-end gap-3 p-4 sm:p-6">
          {sheet && (
            <section
              ref={section}
              aria-label="Stories"
              className="pointer-events-auto max-h-[62dvh] w-full space-y-3 overflow-y-auto overscroll-contain sm:w-[26rem]"
            >
              {ideaPicker}
              {form}
              {storyCard}
              {alerts}
            </section>
          )}
          <div className="pointer-events-auto">{toggle}</div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-cream/85">{placing ? "Tap a spot in the viewer to pin your hotspot." : "Tap a hotspot to hear its narration."}</p>
        {toggle}
      </div>
      {ideaPicker}
      {children(controls)}
      <section ref={section} aria-label="Stories" className="space-y-3">
        {!hidePinList && pins.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {pins.map((pin) => (
              <button
                key={pin.id}
                type="button"
                onClick={() => open(pin.id)}
                className="min-h-10 rounded-full border border-gold-soft/45 px-3 text-sm text-gold-pale"
              >
                {pin.title}
                {storyStatus(pin) !== "approved" && <span className="ml-1 text-cream/60">· unverified</span>}
              </button>
            ))}
          </div>
        )}
        {storyCard}
        {form}
        {alerts}
      </section>
    </div>
  );
}
