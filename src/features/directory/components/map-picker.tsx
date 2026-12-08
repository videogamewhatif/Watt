"use client";

import "leaflet/dist/leaflet.css";
import type { Map as LeafletMap, Marker } from "leaflet";
import { useEffect, useRef } from "react";

const MEXICO_CENTER: [number, number] = [23.6345, -102.5528];

/**
 * Mapa con un pin arrastrable (OpenStreetMap, sin clave de API). Al hacer clic
 * en el mapa el pin se mueve ahí. Los campos de latitud y longitud del
 * formulario son la alternativa accesible.
 */
export function MapPicker({
  latitude,
  longitude,
  onChange,
}: {
  latitude: number | null;
  longitude: number | null;
  onChange: (lat: number, lng: number) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<LeafletMap | null>(null);
  const marker = useRef<Marker | null>(null);
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  });

  useEffect(() => {
    let cancelled = false;
    void import("leaflet").then((L) => {
      if (cancelled || !container.current || map.current) return;
      const m = L.map(container.current, { scrollWheelZoom: false });
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(m);
      const icon = L.divIcon({
        className: "",
        html: '<span style="display:block;width:22px;height:22px;border-radius:9999px;background:#175359;border:3px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.45)"></span>',
        iconSize: [22, 22],
        iconAnchor: [11, 11],
      });
      const place = (lat: number, lng: number) => {
        const rounded = (n: number) => Math.round(n * 1e6) / 1e6;
        onChangeRef.current(rounded(lat), rounded(lng));
      };
      const ensureMarker = (lat: number, lng: number) => {
        if (marker.current) {
          marker.current.setLatLng([lat, lng]);
          return;
        }
        marker.current = L.marker([lat, lng], { draggable: true, icon, keyboard: true, title: "Ubicación de la sede" }).addTo(m);
        marker.current.on("dragend", () => {
          const p = marker.current!.getLatLng();
          place(p.lat, p.lng);
        });
      };
      m.on("click", (e) => {
        ensureMarker(e.latlng.lat, e.latlng.lng);
        place(e.latlng.lat, e.latlng.lng);
      });
      map.current = m;
      (m as LeafletMap & { ensureMarker?: typeof ensureMarker }).ensureMarker = ensureMarker;
      if (latitude !== null && longitude !== null) {
        m.setView([latitude, longitude], 16);
        ensureMarker(latitude, longitude);
      } else {
        m.setView(MEXICO_CENTER, 5);
      }
    });
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
      marker.current = null;
    };
    // Solo al montar: los cambios posteriores se sincronizan en el efecto de abajo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Si se escriben las coordenadas a mano, el pin las sigue.
  useEffect(() => {
    const m = map.current as (LeafletMap & { ensureMarker?: (lat: number, lng: number) => void }) | null;
    if (!m) return;
    if (latitude === null || longitude === null) {
      marker.current?.remove();
      marker.current = null;
      return;
    }
    const current = marker.current?.getLatLng();
    if (!current || Math.abs(current.lat - latitude) > 1e-7 || Math.abs(current.lng - longitude) > 1e-7) {
      m.ensureMarker?.(latitude, longitude);
      m.setView([latitude, longitude], Math.max(m.getZoom(), 15));
    }
  }, [latitude, longitude]);

  return <div ref={container} className="h-72 w-full overflow-hidden rounded-xl border border-line" role="application" aria-label="Mapa: haz clic o arrastra el pin para ubicar la sede" />;
}
