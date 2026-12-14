import { useEffect, useState } from "react";
import { getRoute, resolvePlace } from "../services/geo";

/**
 * Turns two typed place names into a real driving route.
 *   const { status, route, from, to, error } = useRoute("Rajpura", "Chandigarh");
 * status: "idle" | "loading" | "ready" | "error"
 *
 * The result is keyed by the inputs, so "loading" is derived (no setState
 * during render/effect start) and a stale answer never shows for new inputs.
 */
export function useRoute(fromText = "", toText = "", delay = 600) {
  const f = fromText.trim();
  const t = toText.trim();
  const key = `${f}|${t}`;
  const enabled = f.length >= 3 && t.length >= 3 && f.toLowerCase() !== t.toLowerCase();
  const [result, setResult] = useState({ key: "", status: "idle" });

  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const [a, b] = await Promise.all([resolvePlace(f), resolvePlace(t)]);
        if (!a || !b) throw new Error(`Couldn't find ${!a ? f : t} on the map.`);
        const route = await getRoute(a, b);
        if (!cancelled) setResult({ key, status: "ready", route, from: a, to: b });
      } catch (err) {
        if (!cancelled) setResult({ key, status: "error", error: err.message || "Route unavailable." });
      }
    }, delay);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [enabled, key, f, t, delay]);

  if (!enabled) return { status: "idle" };
  if (result.key !== key) return { status: "loading" };
  return result;
}
