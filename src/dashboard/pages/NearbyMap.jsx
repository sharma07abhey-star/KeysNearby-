import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import Icon from "../../components/Icon";
import MapView from "../../components/MapView";
import PageHeader from "../../components/PageHeader";
import { useToast } from "../../components/useToast";
import VehiclePhoto from "../../components/VehiclePhoto";
import { useDemo } from "../../hooks/useDemo";
import { DEFAULT_ORIGIN, PLACES, getRoute, googleDirectionsUrl } from "../../services/geo";
import { inr } from "../../utils/format";

const RADII = [2, 5, 10, 25, 50];
const CITIES = ["Ludhiana", "Chandigarh", "Mohali", "Patiala"];

export default function NearbyMap() {
  const navigate = useNavigate();
  const toast = useToast();
  const { vehicles, status, origin, setOrigin, locateMe } = useDemo();
  const [radius, setRadius] = useState(10);
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState(null);
  const [locating, setLocating] = useState(false);
  const [routeInfo, setRouteInfo] = useState(null); // { id, km, minutes, path }

  // Every listing that has coordinates, nearest first. Your own listings are included (tagged "Yours")
  // so you can see a listing you just created show up on the map.
  const searched = useMemo(() => {
    const term = query.trim().toLowerCase();
    return vehicles
      .filter((v) => v.available !== false && Number.isFinite(v.lat) && Number.isFinite(v.lng))
      .filter((v) => !term || `${v.name} ${v.type} ${v.location}`.toLowerCase().includes(term))
      .sort((a, b) => a.distance - b.distance);
  }, [vehicles, query]);

  const inRadius = useMemo(() => searched.filter((v) => v.distance <= radius), [searched, radius]);

  // Nothing inside the radius? Show the closest listings anyway instead of an empty map.
  const fallback = inRadius.length === 0 && searched.length > 0;
  const visible = fallback ? searched.slice(0, 8) : inRadius;

  const current = visible.find((v) => v.id === selectedId) || visible[0];

  // draw the driving route from you to the selected vehicle
  useEffect(() => {
    if (!current) return undefined;
    let cancelled = false;
    getRoute(origin, current)
      .then((r) => !cancelled && setRouteInfo({ id: current.id, ...r }))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [current, origin]);
  const route = routeInfo && current && routeInfo.id === current.id ? routeInfo : null;

  const markers = useMemo(
    () => visible.map((v) => ({ id: v.id, lat: v.lat, lng: v.lng, label: v.mine ? `Yours · ${inr(v.price)}` : inr(v.price), title: `${v.name}, ${inr(v.price)} per day`, selected: v.id === current?.id })),
    [visible, current],
  );

  // keep you + every visible vehicle in view
  const fit = useMemo(
    () => [[origin.lat, origin.lng], ...visible.map((v) => [v.lat, v.lng])],
    [origin, visible],
  );

  async function useMyLocation() {
    setLocating(true);
    try {
      const o = await locateMe();
      toast({ title: "Location updated", message: o.label });
    } catch (err) {
      toast({ type: "error", title: "Couldn't get your location", message: err.message });
    } finally {
      setLocating(false);
    }
  }

  function resetToDemoArea() {
    setOrigin({ ...DEFAULT_ORIGIN });
    setSelectedId(null);
    setQuery("");
  }

  function pickCity(name) {
    const p = PLACES[name.toLowerCase()];
    setOrigin({ lat: p.lat, lng: p.lng, label: name, source: "city" });
    setSelectedId(null);
  }

  return (
    <div className="page">
      <PageHeader eyebrow="Rent" title="Nearby map" subtitle={`Vehicles available around ${origin.label || "you"}.`} />

      <div className="map-toolbar">
        <div className="search-box">
          <Icon name="search" size={18} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search vehicles on the map" aria-label="Search map vehicles" />
        </div>
        <button type="button" className="btn btn-ghost" onClick={useMyLocation} disabled={locating}>
          <Icon name="pin" size={16} /> {locating ? "Locating…" : origin.source === "gps" ? "Update location" : "Use my location"}
        </button>
        <div className="seg" role="group" aria-label="Search radius">
          {RADII.map((r) => (
            <button key={r} type="button" className={radius === r ? "on" : ""} aria-pressed={radius === r} onClick={() => setRadius(r)}>{r} km</button>
          ))}
        </div>
      </div>

      <div className="chip-row">
        {CITIES.map((c) => (
          <button key={c} type="button" className={`chip${origin.label === c ? " on" : ""}`} onClick={() => pickCity(c)}>{c}</button>
        ))}
      </div>

      {status !== "loading" && fallback && (
        <div className="notice notice-warn map-banner" role="status">
          <Icon name="info" size={16} />
          <span>
            {query.trim()
              ? `No "${query.trim()}" listings within ${radius} km of ${origin.label || "you"}. `
              : `No listings within ${radius} km of ${origin.label || "you"}. `}
            Showing the {visible.length} nearest instead, the closest is {visible[0].distance} km away.
          </span>
          <button type="button" className="btn btn-ghost btn-xs" onClick={resetToDemoArea}>Jump to the demo area (Ludhiana)</button>
        </div>
      )}

      <section className="map-layout">
        <div className="map-canvas" aria-label="Map of nearby vehicles">
          <MapView
            markers={markers}
            user={origin}
            radiusKm={fallback ? null : radius}
            route={route?.path}
            fit={fit}
            zoom={12}
            onMarkerClick={setSelectedId}
            label="Map of nearby vehicles"
          />
          {status === "loading" && <div className="map-loading"><span className="spinner" /> Loading vehicles…</div>}
        </div>

        <aside className="map-side">
          <div className="map-list">
            {visible.length === 0 && <p className="muted pad">{status === "loading" ? "Loading vehicles…" : query.trim() ? "No vehicles match your search." : "No vehicles are listed yet."}</p>}
            {visible.map((v) => (
              <button type="button" key={v.id} className={`map-item${current?.id === v.id ? " selected" : ""}`} onClick={() => setSelectedId(v.id)}>
                <span className="map-item-art"><Icon name="car" size={18} /></span>
                <span>
                  <strong>{v.name}</strong>
                  <small>{v.mine ? "Your listing · " : ""}{(v.location || "").split(",")[0]} · {v.distance} km{v.rating ? ` · ★ ${v.rating}` : ""}</small>
                </span>
                <b>{inr(v.price)}</b>
              </button>
            ))}
          </div>

          {current && (
            <div className="selected-summary">
              <div className={`selected-photo vehicle-art ${current.color}`}><VehiclePhoto vehicle={current} /></div>
              <strong>{current.name}</strong>
              <small>{current.type} · {current.fuel} · {current.seats} seats</small>
              <small className="route-line">
                <Icon name="route" size={13} />{" "}
                {route ? `${route.km} km · ~${route.minutes} min by road${route.estimated ? " (estimate)" : ""}` : `${current.distance} km away`}
              </small>
              <div className="btn-row tight">
                {current.mine ? (
                  <button type="button" className="btn btn-primary" onClick={() => navigate("/dashboard/my-vehicles")}>Manage in My Garage</button>
                ) : (
                  <button type="button" className="btn btn-primary" onClick={() => navigate(`/dashboard/rent-vehicle?vehicle=${current.id}`)}>
                    View &amp; rent · {inr(current.price)}/day
                  </button>
                )}
                <a className="btn btn-ghost" href={googleDirectionsUrl(current, origin)} target="_blank" rel="noreferrer">Directions</a>
              </div>
            </div>
          )}
        </aside>
      </section>
    </div>
  );
}
