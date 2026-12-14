import { useCallback, useEffect, useRef, useState } from "react";
import { createRideMessage, getRideMessages } from "../services/api";
import { useDemo } from "./useDemo";

/**
 * Group chat for one ride. Messages are separate rows in json-server, so two
 * people typing at once never overwrite each other. Everyone's browser polls
 * every 3 s (pauses while the tab is hidden) - a real backend would use
 * WebSockets or Server-Sent Events instead.
 */
export function useRideChat(rideId, enabled = true) {
  const { user, userId } = useDemo();
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const pending = useRef(new Map()); // optimistic messages not yet confirmed by the server

  const load = useCallback(async () => {
    try {
      const { data } = await getRideMessages({ rideId, _sort: "createdAt", _order: "asc" });
      const unsent = [...pending.current.values()].filter((p) => !data.some((d) => d.id === p.id));
      setMessages((prev) => {
        const next = [...data, ...unsent];
        const same = prev.length === next.length && prev.every((m, i) => m.id === next[i].id);
        return same ? prev : next;
      });
      setError("");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [rideId]);

  useEffect(() => {
    if (!enabled || !rideId) return undefined;
    load();
    const timer = setInterval(() => {
      if (!document.hidden) load();
    }, 3000);
    return () => clearInterval(timer);
  }, [enabled, rideId, load]);

  const send = useCallback(
    async (text) => {
      const clean = text.trim();
      if (!clean || !userId) return false;
      const msg = {
        id: `msg-${crypto.randomUUID()}`,
        rideId,
        fromId: userId,
        fromName: user?.name || "Rider",
        text: clean.slice(0, 1000),
        createdAt: new Date().toISOString(),
      };
      pending.current.set(msg.id, msg);
      setMessages((m) => [...m, msg]);
      try {
        await createRideMessage(msg);
        pending.current.delete(msg.id);
        return true;
      } catch (err) {
        pending.current.delete(msg.id);
        setMessages((m) => m.filter((x) => x.id !== msg.id));
        setError(err.message);
        return false;
      }
    },
    [rideId, userId, user?.name],
  );

  return { messages, loading, error, send };
}
