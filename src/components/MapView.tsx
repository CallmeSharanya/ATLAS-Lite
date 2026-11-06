/**
 * MapView — Leaflet map with dark theme tiles and custom heritage pins.
 *
 * This component MUST be loaded with dynamic import + ssr: false
 * because Leaflet requires the `window` object.
 */
"use client";

import { useEffect, useRef, useCallback } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { Place } from "./PlaceCard";

interface MapViewProps {
  places: Place[];
  center: [number, number];
  zoom?: number;
  userLocation?: [number, number] | null;
  onPlaceClick?: (place: Place) => void;
}

/* SVG for the pin icon inside the marker */
const TEMPLE_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#0C0A09" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2L6 7h12L12 2z"/><rect x="7" y="7" width="10" height="10" rx="1"/><path d="M10 17v4h4v-4"/><path d="M7 17h10"/></svg>`;

function createPinIcon(active = false): L.DivIcon {
  const bg = active
    ? "background:linear-gradient(145deg,#D4A843,#F2CC8F);border-color:rgba(255,255,255,0.5)"
    : "background:linear-gradient(145deg,#E07A5F,#D4A843);border-color:rgba(255,255,255,0.2)";

  return L.divIcon({
    className: "",
    iconSize: [38, 46],
    iconAnchor: [19, 46],
    popupAnchor: [0, -48],
    html: `
      <div class="atlas-pin${active ? " active" : ""}">
        <div class="atlas-pin-head" style="${bg}">
          ${TEMPLE_ICON_SVG.replace('width="24"', 'width="16"').replace('height="24"', 'height="16"')}
        </div>
        <div class="atlas-pin-ring"></div>
      </div>
    `,
  });
}

/* Blue pulsing dot for user location */
function createUserIcon(): L.DivIcon {
  return L.divIcon({
    className: "",
    iconSize: [20, 20],
    iconAnchor: [10, 10],
    html: `
      <div style="position:relative;width:20px;height:20px;">
        <div style="position:absolute;inset:0;border-radius:50%;background:rgba(61,90,128,0.25);animation:pulsePin 2s ease-in-out infinite;"></div>
        <div style="position:absolute;top:5px;left:5px;width:10px;height:10px;border-radius:50%;background:#3D5A80;border:2px solid #FAFAF9;box-shadow:0 0 8px rgba(61,90,128,0.6);"></div>
      </div>
    `,
  });
}

export default function MapView({
  places,
  center,
  zoom = 5,
  userLocation,
  onPlaceClick,
}: MapViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markersRef = useRef<L.Marker[]>([]);

  const handlePlaceClick = useCallback(
    (place: Place) => {
      onPlaceClick?.(place);
    },
    [onPlaceClick]
  );

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    // Initialize map
    const map = L.map(containerRef.current, {
      center,
      zoom,
      zoomControl: false,
      attributionControl: false,
    });

    // Dark theme tiles (CartoDB Dark Matter — no labels for a cleaner look)
    L.tileLayer(
      "https://{s}.basemaps.cartocdn.com/dark_nolabels/{z}/{x}/{y}{r}.png",
      {
        maxZoom: 18,
        subdomains: "abcd",
      }
    ).addTo(map);

    // Add semi-transparent label layer on top
    L.tileLayer(
      "https://{s}.basemaps.cartocdn.com/dark_only_labels/{z}/{x}/{y}{r}.png",
      {
        maxZoom: 18,
        subdomains: "abcd",
        opacity: 0.5,
      }
    ).addTo(map);

    // Zoom control (bottom right)
    L.control.zoom({ position: "bottomright" }).addTo(map);

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update markers when places change
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    // Clear old markers
    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    // Add place markers
    places.forEach((place) => {
      const marker = L.marker([place.lat, place.lng], {
        icon: createPinIcon(false),
      })
        .bindPopup(
          `<div style="min-width:140px;padding:4px;">
            <div style="font-family:'Instrument Serif',serif;font-size:16px;color:#FAFAF9;margin-bottom:4px;">
              ${place.name}
            </div>
            <div style="font-size:11px;color:#A8A29E;line-height:1.4;margin-bottom:6px;">
              ${place.description.substring(0, 80)}…
            </div>
            <div style="font-size:11px;color:#E07A5F;font-weight:600;cursor:pointer;">
              View in 3D →
            </div>
          </div>`,
          {
            closeButton: false,
            className: "atlas-popup",
          }
        )
        .addTo(map);

      marker.on("click", () => handlePlaceClick(place));
      markersRef.current.push(marker);
    });

    // Add user location marker
    if (userLocation) {
      const userMarker = L.marker(userLocation, {
        icon: createUserIcon(),
        zIndexOffset: 1000,
      }).addTo(map);
      markersRef.current.push(userMarker);
    }
  }, [places, userLocation, handlePlaceClick]);

  // Re-center when center prop changes
  useEffect(() => {
    mapRef.current?.setView(center, zoom, { animate: true, duration: 1 });
  }, [center, zoom]);

  return (
    <div
      ref={containerRef}
      className="w-full h-full rounded-2xl overflow-hidden"
      style={{ minHeight: 280 }}
    />
  );
}

