"use client";

import { useEffect, useRef, useState } from "react";

type Point = { x: number; y: number; z: number; r: number; g: number; b: number };

function parsePly(buffer: ArrayBuffer): Point[] {
  const bytes = new Uint8Array(buffer);
  const marker = new TextDecoder().decode(bytes.subarray(0, Math.min(bytes.length, 100000)));
  const headerEnd = marker.indexOf("end_header");
  if (headerEnd < 0) throw new Error("Invalid PLY header");
  const lineEnd = marker.indexOf("\n", headerEnd) + 1;
  const header = marker.slice(0, lineEnd);
  const count = Number(header.match(/element vertex\s+(\d+)/)?.[1] ?? 0);
  if (!count) throw new Error("PLY contains no points");
  const properties = [...header.matchAll(/property\s+(\w+)\s+(\w+)/g)].map((match) => ({ type: match[1], name: match[2] }));
  const format = header.match(/format\s+(\S+)/)?.[1];
  const points: Point[] = [];
  if (format === "ascii") {
    const lines = new TextDecoder().decode(bytes.subarray(lineEnd)).trim().split(/\r?\n/);
    const indexes = new Map(properties.map((property, index) => [property.name, index]));
    for (const line of lines.slice(0, count)) {
      const values = line.trim().split(/\s+/).map(Number);
      points.push({
        x: values[indexes.get("x") ?? 0], y: values[indexes.get("y") ?? 1], z: values[indexes.get("z") ?? 2],
        r: values[indexes.get("red") ?? 3] ?? 220, g: values[indexes.get("green") ?? 4] ?? 180, b: values[indexes.get("blue") ?? 5] ?? 130,
      });
    }
    return points;
  }
  if (format !== "binary_little_endian") throw new Error("Only ASCII and binary little-endian PLY files are supported");
  const view = new DataView(buffer, lineEnd);
  const sizes: Record<string, number> = { float: 4, float32: 4, double: 8, float64: 8, uchar: 1, uint8: 1, char: 1, int8: 1, short: 2, int16: 2, ushort: 2, uint16: 2, int: 4, int32: 4, uint: 4, uint32: 4 };
  const read = (type: string, offset: number) => type.includes("double") || type.includes("64") ? view.getFloat64(offset, true) : type.includes("float") ? view.getFloat32(offset, true) : type.includes("char") || type.includes("8") ? view.getUint8(offset) : view.getInt32(offset, true);
  const stride = properties.reduce((sum, property) => sum + (sizes[property.type] ?? 4), 0);
  for (let index = 0; index < count; index += 1) {
    let offset = index * stride;
    const values: Record<string, number> = {};
    for (const property of properties) { values[property.name] = read(property.type, offset); offset += sizes[property.type] ?? 4; }
    points.push({ x: values.x, y: values.y, z: values.z, r: values.red ?? 220, g: values.green ?? 180, b: values.blue ?? 130 });
  }
  return points;
}

export default function PointCloudViewer({ url }: { url: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [message, setMessage] = useState("Loading point cloud…");
  const pointsRef = useRef<Point[]>([]);
  const rotation = useRef({ x: 0.2, y: 0.4, zoom: 1 });
  useEffect(() => {
    let disposed = false;
    fetch(url).then((response) => response.arrayBuffer()).then((buffer) => {
      if (disposed) return;
      pointsRef.current = parsePly(buffer);
      setMessage(`${pointsRef.current.length.toLocaleString()} points`);
    }).catch((error) => setMessage(error instanceof Error ? error.message : "Could not load point cloud."));
    return () => { disposed = true; };
  }, [url]);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    let frame = 0;
    const draw = () => {
      const width = canvas.clientWidth, height = canvas.clientHeight, ratio = window.devicePixelRatio || 1;
      if (canvas.width !== width * ratio || canvas.height !== height * ratio) { canvas.width = width * ratio; canvas.height = height * ratio; }
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.fillStyle = "#0b1512"; context.fillRect(0, 0, width, height);
      const points = pointsRef.current;
      if (points.length) {
        const step = Math.max(1, Math.ceil(points.length / 50000));
        const selected = points.filter((_, index) => index % step === 0);
        const max = Math.max(...selected.map((point) => Math.max(Math.abs(point.x), Math.abs(point.y), Math.abs(point.z))), 1);
        const { x, y, zoom } = rotation.current;
        for (const point of selected) {
          const cy = Math.cos(y), sy = Math.sin(y), cx = Math.cos(x), sx = Math.sin(x);
          const px = point.x * cy - point.z * sy, pz = point.x * sy + point.z * cy;
          const py = point.y * cx - pz * sx, depth = point.y * sx + pz * cx + max * 3;
          const scale = (Math.min(width, height) * zoom) / Math.max(depth, 0.1) / 2;
          const size = Math.max(1, 3 * scale / max);
          context.fillStyle = `rgb(${point.r},${point.g},${point.b})`;
          context.fillRect(width / 2 + px * scale, height / 2 - py * scale, size, size);
        }
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, []);
  return <div className="relative h-full w-full overflow-hidden bg-[#0b1512]"><canvas ref={canvasRef} className="h-full w-full" /><span className="absolute left-3 top-3 rounded bg-black/60 px-3 py-2 text-sm text-white">{message}</span></div>;
}
