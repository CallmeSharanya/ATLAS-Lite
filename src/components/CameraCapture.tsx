"use client";

import { useEffect, useRef, useState } from "react";

type Props = {
  videoOnly: boolean;
  photoCount: number;
  onPhoto: (file: File) => void;
  onVideo: (file: File) => void;
  onActiveChange: (active: boolean) => void;
};

export default function CameraCapture({ videoOnly, photoCount, onPhoto, onVideo, onActiveChange }: Props) {
  const [open, setOpen] = useState(false);
  const [starting, setStarting] = useState(false);
  const [recording, setRecording] = useState(false);
  const [facing, setFacing] = useState<"environment" | "user">("environment");
  const [message, setMessage] = useState("");
  const preview = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const request = useRef(0);

  useEffect(() => () => {
    request.current++;
    if (recorder.current) {
      recorder.current.onstop = null;
      recorder.current.onerror = null;
    }
    stream.current?.getTracks().forEach((track) => track.stop());
  }, []);

  useEffect(() => {
    if (open && preview.current) preview.current.srcObject = stream.current;
  }, [open, facing]);

  async function startCamera(nextFacing = facing) {
    const attempt = ++request.current;
    setMessage("");
    setStarting(true);
    onActiveChange(true);
    stream.current?.getTracks().forEach((track) => track.stop());
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("Camera access requires HTTPS or localhost.");
      const media = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: nextFacing }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false,
      });
      if (request.current !== attempt) { media.getTracks().forEach((track) => track.stop()); return; }
      stream.current = media;
      if (preview.current) preview.current.srcObject = media;
      setFacing(nextFacing);
      setOpen(true);
    } catch (error) {
      if (request.current !== attempt) return;
      setOpen(false);
      onActiveChange(false);
      setMessage(error instanceof Error && error.name === "Error" ? error.message : "Could not open the camera. Check camera permissions or choose files.");
    } finally {
      if (request.current === attempt) setStarting(false);
    }
  }

  function close() {
    request.current++;
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    setOpen(false);
    setStarting(false);
    onActiveChange(false);
  }

  function takePhoto() {
    const video = preview.current;
    if (!video?.videoWidth || !video.videoHeight) {
      setMessage("Wait for the camera preview before taking a photo.");
      return;
    }
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext("2d")?.drawImage(video, 0, 0);
    const attempt = request.current;
    canvas.toBlob((blob) => {
      if (request.current !== attempt) return;
      if (blob) onPhoto(new File([blob], "capture-" + Date.now() + ".jpg", { type: "image/jpeg" }));
      else setMessage("Could not capture a photo.");
    }, "image/jpeg", 0.92);
  }

  function recordVideo() {
    if (recorder.current?.state === "recording") {
      recorder.current.stop();
      return;
    }
    if (!stream.current || !preview.current?.videoWidth) {
      setMessage("Wait for the camera preview before recording.");
      return;
    }
    if (typeof MediaRecorder === "undefined") {
      setMessage("This browser cannot record here. Record with your device camera, then choose the video.");
      return;
    }
    setMessage("");
    try {
      const mimeType = ["video/webm;codecs=vp8", "video/mp4", "video/webm"].find((type) => MediaRecorder.isTypeSupported(type));
      if (!mimeType) throw new Error();
      const capture = new MediaRecorder(stream.current, { mimeType });
      const chunks: Blob[] = [];
      recorder.current = capture;
      capture.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      capture.onerror = () => {
        capture.onstop = null;
        recorder.current = null;
        setRecording(false);
        close();
        setMessage("Could not record the video. Please try again.");
      };
      capture.onstop = () => {
        recorder.current = null;
        setRecording(false);
        const type = capture.mimeType || mimeType;
        const blob = new Blob(chunks, { type });
        if (!blob.size) { setMessage("The recording is empty. Try recording a longer clip."); return; }
        onVideo(new File([blob], "capture-" + Date.now() + (type.startsWith("video/mp4") ? ".mp4" : ".webm"), { type }));
        close();
      };
      capture.start(1000);
      setRecording(true);
    } catch {
      recorder.current = null;
      setMessage("This browser cannot record here. Record with your device camera, then choose the video.");
    }
  }

  return (
    <div className="space-y-3">
      {!open && !starting && <button type="button" className="btn-ghost" onClick={() => void startCamera()}>Use camera</button>}
      {starting && <p role="status" className="text-sm text-cream/85">Opening camera... <button type="button" onClick={close} className="underline">Cancel</button></p>}
      {open && (
        <div className="space-y-3 rounded-xl border border-cream/20 bg-night p-3">
          <video ref={preview} autoPlay muted playsInline aria-label="Camera preview" className="aspect-video w-full rounded-lg bg-black object-contain" />
          {recording && <p role="status" className="text-sm font-semibold text-gold-pale">Recording video</p>}
          {!recording && !videoOnly && photoCount > 0 && <p role="status" className="text-sm text-cream/85">{photoCount} photos selected. {photoCount < 3 ? "Take at least three." : "You can close the camera when ready."}</p>}
          <div className="flex flex-wrap gap-2">
            {!videoOnly && !recording && <button type="button" disabled={starting || photoCount >= 20} onClick={takePhoto} className="btn-gold">Take photo</button>}
            <button type="button" disabled={starting} onClick={recordVideo} className="btn-ghost">{recording ? "Stop recording" : "Record video"}</button>
            {!recording && <>
              <button type="button" disabled={starting} onClick={() => void startCamera(facing === "environment" ? "user" : "environment")} className="btn-ghost">Switch camera</button>
              <button type="button" onClick={close} className="btn-ghost">Close camera</button>
            </>}
          </div>
        </div>
      )}
      {message && <p role="alert" className="text-sm text-cream">{message}</p>}
    </div>
  );
}
