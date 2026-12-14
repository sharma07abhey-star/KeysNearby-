/**
 * src/services/geo.js
 *
 * Everything map-related that is not drawing:
 *   - a small offline table of places around Ludhiana / Chandigarh / Patiala
 *   - the browser's GPS (Geolocation API)
 *   - geocoding + reverse geocoding  (OpenStreetMap Nominatim, free, no key)
 *   - driving routes + distance + time (OSRM public server, free, no key)
 *
 * Fair-use note: Nominatim allows about 1 request per second and the OSRM demo
 * server is for light use. Callers debounce, and every result is cached. For a
 * production launch, point these at your own instance or a paid provider
 * (Google Maps, Mapbox, MapTiler, Geoapify...) by changing only this file.
 */

// Approximate centre points. Offline lookups keep the demo instant and
// save API calls for the places people type most.
export const PLACES = {
  // cities
  ludhiana: { lat: 30.901, lng: 75.8573 },
  chandigarh: { lat: 30.7333, lng: 76.7794 },
  mohali: { lat: 30.7046, lng: 76.7179 },
  patiala: { lat: 30.3398, lng: 76.3869 },
  rajpura: { lat: 30.4829, lng: 76.5937 },
  ambala: { lat: 30.3782, lng: 76.7767 },
  // Ludhiana neighbourhoods
  "model town": { lat: 30.9003, lng: 75.8395 },
  "sarabha nagar": { lat: 30.8956, lng: 75.8118 },
  "brs nagar": { lat: 30.886, lng: 75.818 },
  "civil lines": { lat: 30.914, lng: 75.864 },
  dugri: { lat: 30.882, lng: 75.83 },
  "pakhowal road": { lat: 30.878, lng: 75.809 },
  "ferozepur road": { lat: 30.9, lng: 75.8 },
  "clock tower": { lat: 30.912, lng: 75.857 },
};

export const DEFAULT_ORIGIN = { ...PLACES.ludhiana, label: "Ludhiana", source: "default" };

const keys = Object.keys(PLACES).sort((a, b) => b.length - a.length); // longest first

/** "Model Town Extension, Ludhiana" -> coordinates of "model town" (neighbourhood beats city). */
export function lookupPlace(text = "") {
  const t = text.toLowerCase();
  const hit = keys.find((k) => new RegExp(`\\b${k}\\b`).test(t));
  return hit ? { ...PLACES[hit], label: text.trim() } : null;
}

// ── Distance ────────────────────────────────────────────────────────────────
const toRad = (d) => (d * Math.PI) / 180;

/** Straight-line distance in km between two {lat,lng} points. */
export function haversineKm(a, b) {
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const x =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

export const roundKm = (km) => Math.round(km * 10) / 10;

// ── GPS ─────────────────────────────────────────────────────────────────────
export function getBrowserLocation() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("Location isn't available on this device."));
      return;
    }
    // Browsers only allow GPS on https:// pages or localhost. Opening the app by a LAN IP (http://192.168...) blocks it.
    if (window.isSecureContext === false) {
      reject(new Error("GPS only works on https:// or localhost. Open the app at http://localhost:5173, or pick a city instead."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
      (e) =>
        reject(
          new Error(
            e.code === 1
              ? "Location permission was blocked. Allow it in your browser, or pick a city instead."
              : "Couldn't get your location. Check GPS/Wi-Fi, or pick a city instead.",
          ),
        ),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  });
}

// ── Geocoding (Nominatim) ───────────────────────────────────────────────────
const NOMINATIM = "https://nominatim.openstreetmap.org";
const geocodeCache = new Map();

/** Search for a place name. Returns [{ label, short, lat, lng }]. */
export async function geocode(query, { signal } = {}) {
  const q = query.trim();
  if (q.length < 3) return [];
  const key = q.toLowerCase();
  if (geocodeCache.has(key)) return geocodeCache.get(key);

  const res = await fetch(
    `${NOMINATIM}/search?format=jsonv2&limit=5&countrycodes=in&q=${encodeURIComponent(q)}`,
    { signal, headers: { Accept: "application/json" } },
  );
  if (!res.ok) throw new Error("Place search is unavailable right now.");
  const data = await res.json();
  const out = data.map((d) => ({
    label: d.display_name,
    short: d.name || d.display_name.split(",")[0],
    lat: Number(d.lat),
    lng: Number(d.lon),
  }));
  geocodeCache.set(key, out);
  return out;
}

/** Turn typed text into a point: offline table first, then Nominatim. */
export async function resolvePlace(text, opts) {
  const local = lookupPlace(text);
  if (local) return local;
  const [first] = await geocode(text, opts);
  return first ? { lat: first.lat, lng: first.lng, label: first.short } : null;
}

/** GPS point -> a friendly name ("Sarabha Nagar, Ludhiana"). Best effort. */
export async function reverseGeocode({ lat, lng }) {
  try {
    const res = await fetch(`${NOMINATIM}/reverse?format=jsonv2&zoom=14&lat=${lat}&lon=${lng}`, {
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return "";
    const d = await res.json();
    const a = d.address || {};
    const area = a.suburb || a.neighbourhood || a.city_district || a.village || "";
    const city = a.city || a.town || a.county || "";
    return [area, city].filter(Boolean).join(", ");
  } catch {
    return "";
  }
}

// ── Routing (OSRM) ──────────────────────────────────────────────────────────
const OSRM = "https://router.project-osrm.org";
const routeCache = new Map();

/**
 * Driving route between two points.
 * Returns { km, minutes, path: [[lat,lng],...], estimated } and falls back to a
 * straight-line estimate if the routing server can't be reached.
 */
export async function getRoute(a, b, { signal } = {}) {
  const key = [a.lat, a.lng, b.lat, b.lng].map((n) => n.toFixed(4)).join(",");
  if (routeCache.has(key)) return routeCache.get(key);

  let result;
  try {
    const res = await fetch(
      `${OSRM}/route/v1/driving/${a.lng},${a.lat};${b.lng},${b.lat}?overview=full&geometries=geojson`,
      { signal },
    );
    if (!res.ok) throw new Error("routing failed");
    const data = await res.json();
    const r = data.routes?.[0];
    if (!r) throw new Error("no route");
    result = {
      km: roundKm(r.distance / 1000),
      minutes: Math.round(r.duration / 60),
      path: r.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
      estimated: false,
    };
  } catch (err) {
    if (err.name === "AbortError") throw err;
    const km = roundKm(haversineKm(a, b) * 1.3); // roads wind
    result = {
      km,
      minutes: Math.round((km / 45) * 60),
      path: [[a.lat, a.lng], [b.lat, b.lng]],
      estimated: true,
    };
  }
  routeCache.set(key, result);
  return result;
}

// ── Deep links to real map apps ─────────────────────────────────────────────
export const googleDirectionsUrl = (to, from) =>
  `https://www.google.com/maps/dir/?api=1&destination=${to.lat},${to.lng}${
    from ? `&origin=${from.lat},${from.lng}` : ""
  }&travelmode=driving`;

export const osmPointUrl = ({ lat, lng }) =>
  `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=17/${lat}/${lng}`;
