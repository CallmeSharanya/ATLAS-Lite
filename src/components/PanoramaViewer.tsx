"use client";

import { useEffect, useRef, useState } from "react";

const vertexSource = `
attribute vec2 position;
varying vec2 screen;
void main() {
  screen = position;
  gl_Position = vec4(position, 0., 1.);
}`;

const fragmentSource = `
precision highp float;
varying vec2 screen;
uniform sampler2D panorama;
uniform float yaw;
uniform float pitch;
uniform float aspect;
const float PI = 3.141592653589793;
void main() {
  vec3 forward = vec3(sin(yaw) * cos(pitch), sin(pitch), cos(yaw) * cos(pitch));
  vec3 right = vec3(cos(yaw), 0., -sin(yaw));
  vec3 up = cross(forward, right);
  vec3 ray = normalize(forward + .65 * (screen.x * aspect * right + screen.y * up));
  vec2 uv = vec2(fract(.5 + atan(ray.x, ray.z) / (2. * PI)), .5 - asin(clamp(ray.y, -1., 1.)) / PI);
  gl_FragColor = texture2D(panorama, uv);
}`;

export default function PanoramaViewer({ url, initialYaw = 0 }: { url: string; initialYaw?: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [message, setMessage] = useState("Loading 360° view…");

  const [fallback, setFallback] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    const gl = canvas?.getContext("webgl");
    setFallback(false);
    setMessage("Loading 360° view…");
    if (!canvas || !gl) {
      setFallback(true);
      setMessage("Showing the panorama image. Interactive viewing is unavailable on this device.");
      return;
    }

    const context = gl;
    const surface = canvas;
    const program = context.createProgram();
    const buffer = context.createBuffer();
    const texture = context.createTexture();
    const shaders: WebGLShader[] = [];
    let disposed = false;
    let loaded = false;
    let yaw = initialYaw;
    let pitch = 0;
    let pointer: { id: number; x: number; y: number } | null = null;
    const input = new Image();
    input.crossOrigin = "anonymous";

    function compile(type: number, source: string) {
      const shader = context.createShader(type);
      if (!shader) throw new Error("Could not initialize the 360° viewer.");
      shaders.push(shader);
      context.shaderSource(shader, source);
      context.compileShader(shader);
      if (!context.getShaderParameter(shader, context.COMPILE_STATUS)) throw new Error("Could not initialize the 360° viewer.");
      return shader;
    }

    function draw() {
      if (!loaded || disposed) return;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const width = Math.max(1, Math.round(surface.clientWidth * ratio));
      const height = Math.max(1, Math.round(surface.clientHeight * ratio));
      if (surface.width !== width || surface.height !== height) {
        surface.width = width;
        surface.height = height;
      }
      context.viewport(0, 0, width, height);
      context.uniform1f(context.getUniformLocation(program!, "aspect"), width / height);
      context.uniform1f(context.getUniformLocation(program!, "yaw"), yaw);
      context.uniform1f(context.getUniformLocation(program!, "pitch"), pitch);
      context.drawArrays(context.TRIANGLE_STRIP, 0, 4);
    }

    function rotate(deltaYaw: number, deltaPitch: number) {
      yaw = (yaw + deltaYaw) % (2 * Math.PI);
      pitch = Math.max(-1.54, Math.min(1.54, pitch + deltaPitch));
      draw();
    }
    function down(event: PointerEvent) {
      if (pointer || event.button !== 0) return;
      surface.focus({ preventScroll: true });
      surface.setPointerCapture(event.pointerId);
      pointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
    }
    function move(event: PointerEvent) {
      if (pointer?.id !== event.pointerId) return;
      rotate((pointer.x - event.clientX) * 0.007, (event.clientY - pointer.y) * 0.007);
      pointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
    }
    function stop(event: PointerEvent) {
      if (pointer?.id === event.pointerId) pointer = null;
    }
    function key(event: KeyboardEvent) {
      const directions: Record<string, [number, number]> = {
        ArrowLeft: [-0.12, 0], ArrowRight: [0.12, 0], ArrowUp: [0, 0.12], ArrowDown: [0, -0.12],
      };
      const direction = directions[event.key];
      if (!direction) return;
      event.preventDefault();
      rotate(...direction);
    }

    const resize = new ResizeObserver(draw);
    try {
      if (!program || !buffer || !texture) throw new Error("Could not initialize the 360° viewer.");
      context.attachShader(program, compile(context.VERTEX_SHADER, vertexSource));
      context.attachShader(program, compile(context.FRAGMENT_SHADER, fragmentSource));
      context.linkProgram(program);
      if (!context.getProgramParameter(program, context.LINK_STATUS)) throw new Error("Could not initialize the 360° viewer.");
      context.useProgram(program);
      context.bindBuffer(context.ARRAY_BUFFER, buffer);
      context.bufferData(context.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), context.STATIC_DRAW);
      const position = context.getAttribLocation(program, "position");
      context.enableVertexAttribArray(position);
      context.vertexAttribPointer(position, 2, context.FLOAT, false, 0, 0);
      context.bindTexture(context.TEXTURE_2D, texture);
      context.texParameteri(context.TEXTURE_2D, context.TEXTURE_MIN_FILTER, context.LINEAR);
      context.texParameteri(context.TEXTURE_2D, context.TEXTURE_WRAP_S, context.CLAMP_TO_EDGE);
      context.texParameteri(context.TEXTURE_2D, context.TEXTURE_WRAP_T, context.CLAMP_TO_EDGE);

      input.onload = () => {
        if (disposed) return;
        context.texImage2D(context.TEXTURE_2D, 0, context.RGBA, context.RGBA, context.UNSIGNED_BYTE, input);
        loaded = context.getError() === context.NO_ERROR;
        if (!loaded) setFallback(true);
        setMessage(loaded ? "" : "Showing the panorama image. Interactive viewing is unavailable on this device.");
        draw();
      };
      input.onerror = () => { if (!disposed) setMessage("Could not load the panorama."); };
      input.src = url;
      resize.observe(surface);
      surface.addEventListener("pointerdown", down);
      surface.addEventListener("pointermove", move);
      surface.addEventListener("pointerup", stop);
      surface.addEventListener("pointercancel", stop);
      surface.addEventListener("lostpointercapture", stop);
      surface.addEventListener("keydown", key);
    } catch {
      setFallback(true);
      setMessage("Showing the panorama image. Interactive viewing is unavailable on this device.");
    }

    return () => {
      disposed = true;
      input.onload = input.onerror = null;
      resize.disconnect();
      surface.removeEventListener("pointerdown", down);
      surface.removeEventListener("pointermove", move);
      surface.removeEventListener("pointerup", stop);
      surface.removeEventListener("pointercancel", stop);
      surface.removeEventListener("lostpointercapture", stop);
      surface.removeEventListener("keydown", key);
      context.deleteBuffer(buffer);
      context.deleteTexture(texture);
      context.deleteProgram(program);
      shaders.forEach((shader) => context.deleteShader(shader));
    };
  }, [url, initialYaw]);

  return (
    <div className="relative h-full w-full bg-[#2d2d2a]">
      <canvas ref={canvasRef} className="block h-full w-full cursor-grab touch-none active:cursor-grabbing" tabIndex={0} aria-label="360 degree view. Drag or use the arrow keys to look around." />
      {fallback && <img src={url} alt="Stitched panorama" className="absolute inset-0 h-full w-full object-contain" onError={() => setMessage("Could not load the panorama image.")} />}
      {message && <p role="status" className="absolute left-3 top-3 rounded bg-black/70 p-2 text-sm text-white">{message}</p>}
    </div>
  );
}
