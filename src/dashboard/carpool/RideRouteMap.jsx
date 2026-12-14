import { useMemo } from "react";
import Icon from "../../components/Icon";
import MapView from "../../components/MapView";
import { useRoute } from "../../hooks/useRoute";
import { googleDirectionsUrl } from "../../services/geo";

const hm = (min) => (min >= 60 ? `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, "0")}m` : `${min} min`);

/** Draws a route result (from useRoute). Always mounts the map so it never flickers. */
export function RouteMap({ result, height = 260 }) {
  const ready = result.status === "ready";
  const markers = useMemo(
    () =>
      ready
        ? [
            { id: "a", lat: result.from.lat, lng: result.from.lng, label: "A", kind: "start", title: "Pickup" },
            { id: "b", lat: result.to.lat, lng: result.to.lng, label: "B", kind: "end", title: "Drop-off" },
          ]
        : [],
    [ready, result],
  );
  const fit = useMemo(
    () => (ready ? [[result.from.lat, result.from.lng], [result.to.lat, result.to.lng]] : null),
    [ready, result],
  );

  return (
    <div className="route-map" style={{ height }}>
      <MapView markers={markers} route={ready ? result.route.path : null} fit={fit} zoom={9} label="Ride route map" />
      {result.status === "idle" && <div className="route-note">Enter both places to preview the route.</div>}
      {result.status === "loading" && <div className="route-note"><span className="spinner" /> Finding the route…</div>}
      {result.status === "error" && <div className="route-note route-error"><Icon name="alert" size={15} /> {result.error}</div>}
      {ready && (
        <div className="route-chips">
          <span className="chip chip-static"><Icon name="route" size={13} /> {result.route.km} km</span>
          <span className="chip chip-static"><Icon name="clock" size={13} /> ~{hm(result.route.minutes)}{result.route.estimated ? " (estimate)" : ""}</span>
          <a className="chip chip-soft" href={googleDirectionsUrl(result.to, result.from)} target="_blank" rel="noreferrer">Open in Google Maps</a>
        </div>
      )}
    </div>
  );
}

export default function RideRouteMap({ from, to, height }) {
  const result = useRoute(from, to, 0);
  return <RouteMap result={result} height={height} />;
}
