import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

/**
 * MapView - a thin React wrapper around Leaflet.
 *
 * Tiles: standard OpenStreetMap tiles (no key), darkened with CSS to match the app theme.
 * Override with VITE_MAP_TILES_URL / VITE_MAP_ATTRIBUTION to use MapTiler, Mapbox, etc.
 *
 * Props
 *   markers   [{ id, lat, lng, label, kind?: "price" | "start" | "end", selected?, title? }]
 *   user      { lat, lng }            blue "you are here" dot
 *   radiusKm  number                  dashed circle around `user`
 *   route     [[lat,lng], ...]        polyline
 *   fit       [[lat,lng], ...]        re-fits the view whenever these points change
 *   onMarkerClick(id)
 */
const CUSTOM_TILES = import.meta.env.VITE_MAP_TILES_URL || "";
// Default: standard OpenStreetMap tiles. They need no API key. The dark look comes from a CSS
// filter (see .kn-map--dark in Extras.css), so no third-party "dark" tile service is involved.
const TILES = CUSTOM_TILES || "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const ATTRIBUTION =
  import.meta.env.VITE_MAP_ATTRIBUTION ||
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const DARK_FILTER = !CUSTOM_TILES; // custom providers choose their own style

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function pinIcon(m) {
  const cls = `kn-pin kn-pin--${m.kind || "price"}${m.selected ? " is-selected" : ""}`;
  return L.divIcon({
    className: "kn-pin-wrap",
    html: `<span class="${cls}">${esc(m.label)}</span>`,
    iconSize: [0, 0],
  });
}

const userIcon = L.divIcon({
  className: "kn-pin-wrap",
  html: '<span class="kn-user"><i></i></span>',
  iconSize: [0, 0],
});

export default function MapView({
  center = [30.901, 75.8573],
  zoom = 12,
  markers = [],
  user = null,
  radiusKm = null,
  route = null,
  fit = null,
  onMarkerClick,
  className = "",
  label = "Map",
}) {
  const hostRef = useRef(null);
  const mapRef = useRef(null);
  const layers = useRef({});
  const clickRef = useRef(onMarkerClick);
  const [tilesFailed, setTilesFailed] = useState(false);

  useEffect(() => {
    clickRef.current = onMarkerClick;
  }, [onMarkerClick]);

  // create the map once
  useEffect(() => {
    const map = L.map(hostRef.current, { zoomControl: true, attributionControl: true }).setView(center, zoom);
    const tiles = L.tileLayer(TILES, { attribution: ATTRIBUTION, maxZoom: 19 }).addTo(map);
    let errors = 0;
    tiles.on("tileload", () => setTilesFailed(false));
    tiles.on("tileerror", () => {
      errors += 1;
      if (errors >= 3) setTilesFailed(true);
    });
    layers.current = {
      markers: L.layerGroup().addTo(map),
      route: L.layerGroup().addTo(map),
      user: L.layerGroup().addTo(map),
    };
    mapRef.current = map;

    // keep the map correct when its box changes size (sidebar, modal, rotate)
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(hostRef.current);

    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // markers
  useEffect(() => {
    const group = layers.current.markers;
    if (!group) return;
    group.clearLayers();
    markers.forEach((m) => {
      const marker = L.marker([m.lat, m.lng], {
        icon: pinIcon(m),
        title: m.title || m.label,
        keyboard: true,
        zIndexOffset: m.selected ? 1000 : 0,
      });
      marker.on("click", () => clickRef.current?.(m.id));
      group.addLayer(marker);
    });
  }, [markers]);

  // user dot + radius ring
  useEffect(() => {
    const group = layers.current.user;
    if (!group) return;
    group.clearLayers();
    if (!user) return;
    if (radiusKm) {
      L.circle([user.lat, user.lng], {
        radius: radiusKm * 1000,
        color: "#60a5fa",
        weight: 1.5,
        dashArray: "6 6",
        fillColor: "#3b82f6",
        fillOpacity: 0.07,
        interactive: false,
      }).addTo(group);
    }
    L.marker([user.lat, user.lng], { icon: userIcon, interactive: false, title: "You are here" }).addTo(group);
  }, [user, radiusKm]);

  // route line
  useEffect(() => {
    const group = layers.current.route;
    if (!group) return;
    group.clearLayers();
    if (route?.length > 1) {
      L.polyline(route, { color: "#0b1426", weight: 8, opacity: 0.6 }).addTo(group); // casing
      L.polyline(route, { color: "#38bdf8", weight: 5, opacity: 0.95 }).addTo(group);
    }
  }, [route]);

  // re-fit when the caller's points change
  const fitKey = fit ? fit.map((p) => `${p[0].toFixed(4)},${p[1].toFixed(4)}`).join("|") : "";
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !fit || fit.length === 0) return;
    if (fit.length === 1) map.setView(fit[0], Math.max(map.getZoom(), 13));
    else map.fitBounds(L.latLngBounds(fit), { padding: [44, 44], maxZoom: 15 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey]);

  return (
    <>
      <div ref={hostRef} className={`kn-map${DARK_FILTER ? " kn-map--dark" : ""} ${className}`} role="region" aria-label={label} />
      {tilesFailed && (
        <div className="map-tiles-failed" role="status">
          Map background couldn't load (check your internet). Pins and routes still work.
        </div>
      )}
    </>
  );
}
