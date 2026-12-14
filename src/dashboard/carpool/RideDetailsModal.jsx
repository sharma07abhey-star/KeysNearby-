import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import Icon from "../../components/Icon";
import { useDemo } from "../../hooks/useDemo";
import { inr, initials, prettyDate } from "../../utils/format";
import RideRouteMap from "./RideRouteMap";

/** Everything about a ride in one place, plus the "request seats" form. */
export default function RideDetailsModal({ ride, initialSeats = 1, onClose, onRequested }) {
  const { user, requestRide } = useDemo();
  const [seats, setSeats] = useState(Math.min(initialSeats, Math.max(1, ride.seats)));
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const total = ride.seatsTotal ?? ride.seats;
  const taken = total - ride.seats;
  const needsPhone = !user?.phone;

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && !sending && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, sending]);

  async function send() {
    setSending(true);
    const booking = await requestRide(ride.id, seats, note);
    setSending(false);
    if (booking) onRequested(booking);
  }

  return (
    <div className="modal-backdrop" onMouseDown={sending ? undefined : onClose}>
      <div className="modal modal-lg" role="dialog" aria-modal="true" aria-label="Ride details" onMouseDown={(e) => e.stopPropagation()}>
        <header className="room-head">
          <div>
            <span className="eyebrow">{prettyDate(ride.date)} · {ride.time}</span>
            <h2>{ride.from} → {ride.to}</h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" size={18} /></button>
        </header>

        <div className="details-grid">
          <div className="stack">
            <RideRouteMap from={ride.from} to={ride.to} height={250} />
            <div className="ride-driver">
              <span className="avatar avatar-lg">{initials(ride.driverName || ride.driver)}</span>
              <div>
                <strong>{ride.driverName || ride.driver} {ride.verified && <Icon name="shield" size={13} />}</strong>
                <small>★ {ride.rating.toFixed(1)} · {ride.trips} rides · {ride.vehicle}</small>
              </div>
            </div>
            <div className="chip-row tight">
              {ride.prefs.map((p) => <span key={p} className={`chip chip-static${p === "Women only" ? " chip-rose" : ""}`}>{p}</span>)}
            </div>
          </div>

          <div className="stack">
            <div className="seat-meter" aria-label={`${taken} of ${total} seats booked`}>
              {Array.from({ length: total }, (_, i) => <i key={i} className={i < taken ? "full" : ""} />)}
              <span>{ride.seats} of {total} seats free</span>
            </div>

            <ol className="how-it-works">
              <li><b>Request</b> your seats</li>
              <li><b>{ride.driverName?.split(" ")[0] || "Driver"}</b> approves</li>
              <li><b>Pay</b> &amp; chat with everyone</li>
            </ol>

            <label className="ui-field">
              <span className="pay-label">Seats</span>
              <select className="ui-control" value={seats} onChange={(e) => setSeats(Number(e.target.value))}>
                {Array.from({ length: Math.max(1, ride.seats) }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
            <label className="ui-field">
              <span className="pay-label">Message to the driver (optional)</span>
              <textarea className="ui-control" rows={3} maxLength={240} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Where exactly will you be waiting? Any luggage?" />
            </label>

            {needsPhone && (
              <div className="notice notice-warn"><Icon name="info" size={16} /><span>Add your mobile number so the driver and co-riders can reach you. <Link to="/dashboard/profile">Open profile</Link></span></div>
            )}

            <div className="ride-price-row">
              <span>Total (cost share)</span>
              <strong>{inr(ride.price * seats)}</strong>
            </div>
            <button type="button" className="btn btn-primary btn-block" disabled={sending || needsPhone || ride.seats < 1} onClick={send}>
              {sending ? "Sending…" : "Send request"}
            </button>
            <small className="muted center">You won't pay yet. You pay only after the driver approves.</small>
          </div>
        </div>
      </div>
    </div>
  );
}
