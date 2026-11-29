"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Story, StoryControls, StoryLabel, StoryPoint } from "@/lib/stories";

const labels: Record<StoryLabel, string> = {
  documented: "Documented",
  oral_tradition: "Oral tradition",
  unverified: "Unverified",
};

export default function StoryExperience({ id, view, children }: {
  id: string; view: Story["view"]; children: (controls: StoryControls) => ReactNode;
}) {
  const [pins, setPins] = useState<Story[]>([]);
  const [placing, setPlacing] = useState(false);
  const [point, setPoint] = useState<StoryPoint | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [playOnOpen, setPlayOnOpen] = useState(false);
  const [label, setLabel] = useState<StoryLabel>("unverified");
  const [clip, setClip] = useState<Blob | null>(null);
  const [preview, setPreview] = useState("");
  const [asking, setAsking] = useState(false);
  const [recording, setRecording] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const requesting = useRef(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const active = useRef(false);
  const section = useRef<HTMLElement>(null);
  const endpoint = "/api/places/" + encodeURIComponent(id) + "/stories";
  const story = pins.find((pin) => pin.id === selected);

  useEffect(() => {
    active.current = true;
    const controller = new AbortController();
    fetch(endpoint, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Could not load stories.");
        return await response.json() as Story[];
      })
      .then((stories) => {
        if (!controller.signal.aborted) setPins((current) => [...stories, ...current.filter((pin) => !stories.some((entry) => entry.id === pin.id))]);
      })
      .catch(() => { if (!controller.signal.aborted) setMessage("Could not load stories."); });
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
      if (!active.current) { stream.getTracks().forEach((track) => track.stop()); return; }
      const mimeType = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4"].find((type) => MediaRecorder.isTypeSupported(type));
      const instance = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 64000 });
      recorder.current = instance;
      const chunks: Blob[] = [];
      instance.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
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
      timer.current = setTimeout(() => { if (instance.state === "recording") instance.stop(); }, 60000);
    } catch {
      stream?.getTracks().forEach((track) => track.stop());
      setMessage("Microphone access is unavailable. You can type your story.");
    } finally {
      requesting.current = false;
      if (active.current) setAsking(false);
    }
  }

  function speak(story: Story) {
    if (!window.speechSynthesis) {
      setMessage("Read-aloud is unavailable in this browser.");
      return;
    }
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(new SpeechSynthesisUtterance(labels[story.label] + ". " + story.text));
  }

  function open(id: string, listen = true) {
    window.speechSynthesis?.cancel();
    setSelected(id);
    setPlayOnOpen(listen);
    const chosen = pins.find((pin) => pin.id === id);
    if (listen && chosen && !chosen.audioType) speak(chosen);
    requestAnimationFrame(() => section.current?.scrollIntoView({ block: "nearest" }));
  }

  function place(point: StoryPoint) {
    setPoint(point);
    setPlacing(false);
    setSelected(null);
    setLabel("unverified");
    setClip(null);
    setMessage("");
    requestAnimationFrame(() => section.current?.scrollIntoView({ block: "nearest" }));
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-cream/85">{placing ? "Tap a spot in the viewer to pin your story." : "Tap a spot to hear its story."}</p>
        <button type="button" className="btn-ghost" disabled={asking || recording || saving} onClick={() => { setPoint(null); setPlacing(!placing); }}>
          {placing ? "Cancel placement" : "Add a story"}
        </button>
      </div>
      {children({ pins, placing, onPlace: place, onOpen: open })}
      <section ref={section} aria-label="Stories" className="space-y-3">
        {pins.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {pins.map((pin) => <button key={pin.id} type="button" onClick={() => open(pin.id)} className="rounded-full border border-gold-soft/45 px-3 py-2 text-sm text-gold-pale">{pin.title}</button>)}
          </div>
        )}
        {story && (
          <article className="space-y-3 rounded-2xl border border-cream/20 bg-night p-5 text-cream">
            <div className="flex items-center justify-between gap-3">
              <h3 className="break-words font-semibold">{story.title}</h3>
              <button type="button" onClick={() => { window.speechSynthesis?.cancel(); setSelected(null); }} className="underline">Close</button>
            </div>
            <p className="text-sm font-semibold text-gold-pale">Contributor label: {labels[story.label]}</p>
            {story.text && <p className="whitespace-pre-wrap break-words">{story.text}</p>}
            {story.source && <a className="text-sm text-gold-pale underline" href={story.source} target="_blank" rel="noreferrer">View source</a>}
            {story.audioType ? <audio key={story.id} controls autoPlay={playOnOpen} preload="none" src={endpoint + "?audio=" + story.id} className="w-full" /> : (
              <button type="button" className="btn-ghost" onClick={() => speak(story)}>Listen</button>
            )}
          </article>
        )}
        {point && (
          <form className="space-y-4 rounded-2xl border border-cream/20 bg-night p-5 text-cream" onSubmit={async (event) => {
            event.preventDefault();
            if (saving || recording || requesting.current) return;
            const basket = new FormData(event.currentTarget);
            const code = String(basket.get("code") ?? "");
            basket.delete("code");
            basket.set("position", JSON.stringify(point));
            basket.set("view", view);
            if (clip) basket.set("audio", clip, "recording");
            setSaving(true);
            setMessage("");
            try {
              const response = await fetch(endpoint, { method: "POST", headers: { "x-upload-code": code }, body: basket });
              const result = await response.json();
              if (!response.ok) throw new Error(result.error || "Could not publish the story.");
              setPins((current) => [...current, result as Story]);
              setPoint(null);
              setClip(null);
              open(result.id, false);
            } catch (error) {
              setMessage(error instanceof Error ? error.message : "Could not publish the story.");
            } finally {
              setSaving(false);
            }
          }}>
            <h3 className="poster-title text-2xl text-gold-pale">Story for this spot</h3>
            <fieldset disabled={saving} className="space-y-3">
              <label className="block text-sm">Title<input name="title" required maxLength={100} className="mt-1 block w-full rounded-lg border border-cream/25 bg-black/25 p-2" /></label>
              <label className="block text-sm">Claim label<select name="label" value={label} onChange={(event) => setLabel(event.target.value as StoryLabel)} className="mt-1 block w-full rounded-lg border border-cream/25 bg-night p-2">{Object.entries(labels).map(([key, value]) => <option key={key} value={key}>{value}</option>)}</select></label>
              {label === "documented" && <label className="block text-sm">Public source link<input name="source" type="url" maxLength={2048} required className="mt-1 block w-full rounded-lg border border-cream/25 bg-black/25 p-2" /></label>}
              <label className="block text-sm">Story<textarea name="text" maxLength={3000} rows={4} required={!clip && !recording} className="mt-1 block w-full rounded-lg border border-cream/25 bg-black/25 p-2" /></label>
              <button type="button" className="btn-ghost" disabled={asking} onClick={() => void record()}>{asking ? "Requesting microphone..." : recording ? "Stop recording" : clip ? "Record again" : "Record voice"}</button>
              {clip && <div className="space-y-2 text-sm"><p>Recording attached. <button type="button" className="underline" onClick={() => setClip(null)}>Remove</button></p>{preview && <audio aria-label="Preview your recording" controls src={preview} className="w-full" />}</div>}
              <label className="block text-sm">Upload code<input name="code" type="password" required className="mt-1 block w-full rounded-lg border border-cream/25 bg-black/25 p-2" /></label>
              <p className="text-sm">Anyone with the scene link can read or hear this story. Leave out private details and only record voices with permission.</p>
              <button type="submit" className="btn-gold" disabled={asking || recording || saving}>{saving ? "Publishing..." : "Publish story"}</button>
            </fieldset>
          </form>
        )}
        {message && <p role="alert" className="rounded-xl border border-terracotta/60 bg-temple/45 p-3 text-sm text-cream">{message}</p>}
      </section>
    </div>
  );
}
