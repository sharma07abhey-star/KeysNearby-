import { useEffect, useRef, useState } from "react";
import Icon from "../../components/Icon";
import { useToast } from "../../components/useToast";
import { useDemo } from "../../hooks/useDemo";
import { useRideChat } from "../../hooks/useRideChat";
import { getRideBookings } from "../../services/api";
import { getBrowserLocation, osmPointUrl } from "../../services/geo";
import { initials, prettyDate } from "../../utils/format";
import ContactButtons from "./ContactButtons";
import RideRouteMap from "./RideRouteMap";

const QUICK = ["I'm at the pickup point", "Running 5 min late", "Where should we meet?", "On my way 🚗", "Reached safely ✅"];
const time = (iso) => new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });

// Makes http(s) links clickable. React escapes everything else, so this is safe.
function Linkified({ text }) {
  return text.split(/(https?:\/\/\S+)/g).map((part, i) =>
    /^https?:\/\//.test(part) ? <a key={i} href={part} target="_blank" rel="noreferrer">{part}</a> : part,
  );
}

/**
 * The ride "room": who is on this ride (with call/WhatsApp), the route, and a group chat
 * everyone on the ride can use. Only the driver and APPROVED passengers can open it.
 */
export default function RideRoom({ ride, onClose }) {
  const { userId } = useDemo();
  const toast = useToast();
  const [people, setPeople] = useState({ loaded: false, confirmed: [] });

  const isDriver = ride.driverId && String(ride.driverId) === String(userId);
  const member = isDriver || people.confirmed.some((b) => String(b.userId) === String(userId));
  const { messages, loading, error, send } = useRideChat(ride.id, member);

  // who's on the ride (approved passengers), refreshed every 8 s
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const { data } = await getRideBookings({ rideId: ride.id, status: "Confirmed" });
        if (!cancelled) setPeople({ loaded: true, confirmed: data });
      } catch {
        if (!cancelled) setPeople((p) => ({ ...p, loaded: true }));
      }
    };
    load();
    const t = setInterval(() => !document.hidden && load(), 8000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [ride.id]);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const [draft, setDraft] = useState("");
  const [locating, setLocating] = useState(false);
  const threadRef = useRef(null);
  useEffect(() => {
    const el = threadRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length]);

  async function submit(text) {
    const ok = await send(text);
    if (ok) setDraft("");
  }

  async function shareLocation() {
    setLocating(true);
    try {
      const pos = await getBrowserLocation();
      await send(`📍 My location: ${osmPointUrl(pos)}`);
    } catch (err) {
      toast({ type: "error", title: "Couldn't share location", message: err.message });
    } finally {
      setLocating(false);
    }
  }

  const members = [
    { id: ride.driverId ?? "driver", name: ride.driverName || ride.driver, phone: ride.driverPhone, role: "Driver" },
    ...people.confirmed.map((b) => ({ id: b.userId, name: b.passengerName, phone: b.passengerPhone, role: `Passenger · ${b.seatCount} seat${b.seatCount > 1 ? "s" : ""}` })),
  ];

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="modal room" role="dialog" aria-modal="true" aria-label={`Ride group ${ride.from} to ${ride.to}`} onMouseDown={(e) => e.stopPropagation()}>
        <header className="room-head">
          <div>
            <span className="eyebrow">Ride group</span>
            <h2>{ride.from} → {ride.to}</h2>
            <small>{prettyDate(ride.date)} · {ride.time} · {ride.vehicle}</small>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close ride group"><Icon name="close" size={18} /></button>
        </header>

        {!people.loaded ? (
          <div className="pay-center"><span className="spinner" /> Opening ride group…</div>
        ) : !member ? (
          <div className="state-box flat">
            <Icon name="shield" size={30} />
            <h2>Group chat unlocks after approval</h2>
            <p>Once the driver approves your seat, you can chat and see everyone's contact details here.</p>
          </div>
        ) : (
          <div className="room-grid">
            <div className="room-side">
              <section>
                <h3 className="mini-heading">On this ride ({members.length})</h3>
                <ul className="people">
                  {members.map((m) => (
                    <li key={`${m.id}-${m.role}`} className="person">
                      <span className="avatar">{initials(m.name)}</span>
                      <div>
                        <strong>{m.name}{String(m.id) === String(userId) && <em> (you)</em>}</strong>
                        <small>{m.role}</small>
                      </div>
                      {String(m.id) !== String(userId) && <ContactButtons phone={m.phone} name={m.name} />}
                    </li>
                  ))}
                </ul>
                <p className="muted tiny">Phone numbers are shared only between people on this ride.</p>
              </section>
              <RideRouteMap from={ride.from} to={ride.to} height={220} />
            </div>

            <section className="room-chat" aria-label="Group chat">
              <div className="room-thread" ref={threadRef} aria-live="polite">
                {loading && <p className="muted center">Loading messages…</p>}
                {!loading && messages.length === 0 && <p className="muted center">Say hello 👋 and agree on a pickup spot.</p>}
                {messages.map((m) =>
                  m.system ? (
                    <div key={m.id} className="bubble-sys">{m.text}</div>
                  ) : (
                    <div key={m.id} className={`bubble${String(m.fromId) === String(userId) ? " me" : ""}`}>
                      {String(m.fromId) !== String(userId) && <b className="who">{m.fromName}</b>}
                      <Linkified text={m.text} />
                      <small>{time(m.createdAt)}</small>
                    </div>
                  ),
                )}
              </div>
              {error && <p className="ui-error pad-x">Chat connection issue: {error}</p>}
              <div className="quick-replies">
                {QUICK.map((q) => <button type="button" className="chip chip-soft" key={q} onClick={() => submit(q)}>{q}</button>)}
                <button type="button" className="chip chip-soft" onClick={shareLocation} disabled={locating}>
                  <Icon name="pin" size={13} /> {locating ? "Locating…" : "Share my location"}
                </button>
              </div>
              <form className="composer" onSubmit={(e) => { e.preventDefault(); submit(draft); }}>
                <input className="ui-control" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Message the group…" aria-label="Message" maxLength={1000} />
                <button type="submit" className="btn btn-primary" disabled={!draft.trim()}><Icon name="send" size={16} /> Send</button>
              </form>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
