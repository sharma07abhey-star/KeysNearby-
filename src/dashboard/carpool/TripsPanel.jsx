import { useState } from "react";
import ConfirmDialog from "../../components/ConfirmDialog";
import Icon from "../../components/Icon";
import { useToast } from "../../components/useToast";
import { useDemo } from "../../hooks/useDemo";
import { inr, initials, shortDate } from "../../utils/format";
import ContactButtons from "./ContactButtons";

const todayKey = () => new Date().toISOString().slice(0, 10);

function Tracker({ stage }) {
  const steps = ["Requested", "Approved", "Paid"];
  return (
    <ol className="tracker" aria-label="Booking progress">
      {steps.map((label, i) => {
        const n = i + 1;
        const cls = n < stage ? "done" : n === stage ? "now" : "";
        return (
          <li key={label} className={cls}>
            <i>{n < stage ? <Icon name="check" size={13} /> : n}</i>
            <span>{label}</span>
          </li>
        );
      })}
    </ol>
  );
}

function payChip(payment) {
  switch (payment?.status) {
    case "paid": return <span className="status status-accepted">Paid · {payment.method?.toUpperCase()}</span>;
    case "cash": return <span className="status status-confirmed">Pays cash</span>;
    case "refund_pending": return <span className="status status-pending">Refund pending</span>;
    default: return <span className="status status-pending">Unpaid</span>;
  }
}

export default function TripsPanel({ onOpenRoom, onPay, onBrowse }) {
  const { rides, rideBookings, driverRequests, respondToRideRequest, cancelRideBooking } = useDemo();
  const toast = useToast();
  const [busy, setBusy] = useState(null);
  const [cancelTarget, setCancelTarget] = useState(null);

  const driving = rides.filter((r) => r.mine).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const joined = [...rideBookings].sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
  const liveRide = (rb) => rides.find((r) => r.id === rb.rideId) || rb.ride;

  async function respond(req, accept) {
    setBusy(req.id);
    const ok = await respondToRideRequest(req.id, accept);
    setBusy(null);
    if (ok) {
      toast(accept
        ? { title: "Approved", message: `${req.passengerName} can now pay and join the group chat.` }
        : { type: "info", title: "Request declined", message: req.passengerName });
    }
  }

  async function confirmCancel() {
    const rb = cancelTarget;
    setCancelTarget(null);
    await cancelRideBooking(rb.id);
    toast({ type: "info", title: rb.status === "Pending" ? "Request withdrawn" : "You left the ride" });
  }

  return (
    <div className="stack">
      {driving.length > 0 && (
        <section className="panel">
          <div className="panel-head"><h2>Rides I'm driving</h2></div>
          <div className="trip-list">
            {driving.map((ride) => {
              const reqs = driverRequests.filter((b) => b.rideId === ride.id);
              const pending = reqs.filter((b) => b.status === "Pending");
              const confirmed = reqs.filter((b) => b.status === "Confirmed");
              const total = ride.seatsTotal ?? ride.seats;
              return (
                <article key={ride.id} className="trip-card">
                  <div className="trip-top">
                    <div>
                      <strong>{ride.from} → {ride.to}</strong>
                      <small>{shortDate(ride.date)} · {ride.time} · {ride.vehicle} · {inr(ride.price)}/seat</small>
                    </div>
                    <span className="chip chip-static">{total - ride.seats}/{total} seats booked</span>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => onOpenRoom(ride.id)}><Icon name="message" size={15} /> Group chat</button>
                  </div>

                  {pending.length > 0 && (
                    <div className="trip-block">
                      <h4>Waiting for your approval ({pending.length})</h4>
                      {pending.map((req) => (
                        <div className="request" key={req.id}>
                          <span className="avatar">{initials(req.passengerName)}</span>
                          <div>
                            <strong>{req.passengerName} · {req.seatCount} seat{req.seatCount > 1 ? "s" : ""}</strong>
                            <small>{req.note ? `“${req.note}”` : "No message"} · {inr(req.total)}</small>
                          </div>
                          <div className="request-buttons">
                            <button type="button" className="btn btn-primary btn-xs" disabled={busy === req.id} onClick={() => respond(req, true)}>Approve</button>
                            <button type="button" className="btn btn-ghost btn-xs" disabled={busy === req.id} onClick={() => respond(req, false)}>Decline</button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {confirmed.length > 0 && (
                    <div className="trip-block">
                      <h4>Passengers on board</h4>
                      {confirmed.map((req) => (
                        <div className="request" key={req.id}>
                          <span className="avatar">{initials(req.passengerName)}</span>
                          <div>
                            <strong>{req.passengerName} · {req.seatCount} seat{req.seatCount > 1 ? "s" : ""}</strong>
                            <small>{payChip(req.payment)}</small>
                          </div>
                          <ContactButtons phone={req.passengerPhone} name={req.passengerName} />
                        </div>
                      ))}
                    </div>
                  )}

                  {reqs.length === 0 && <p className="muted tiny">No requests yet. Passengers will appear here for you to approve.</p>}
                </article>
              );
            })}
          </div>
        </section>
      )}

      <section className="panel">
        <div className="panel-head"><h2>Rides I've requested</h2></div>
        {joined.length === 0 ? (
          <div className="state-box flat">
            <Icon name="route" size={30} />
            <h2>No ride requests yet</h2>
            <p>Find a ride, send a request, and the driver will approve it.</p>
            <button type="button" className="btn btn-primary" onClick={onBrowse}>Find a ride</button>
          </div>
        ) : (
          <div className="trip-list">
            {joined.map((rb) => {
              const ride = liveRide(rb);
              const active = rb.status === "Pending" || rb.status === "Confirmed";
              const paidish = rb.payment?.status === "paid" || rb.payment?.status === "cash";
              const stage = rb.status === "Pending" ? 2 : paidish ? 4 : 3;
              const past = ride.date < todayKey();
              return (
                <article key={rb.id} className={`trip-card${active ? "" : " dim"}`}>
                  <div className="trip-top">
                    <div>
                      <strong>{ride.from} → {ride.to} <span className={`status status-${rb.status.toLowerCase()}`}>{rb.status}</span></strong>
                      <small>{shortDate(ride.date)} · {ride.time} · with {ride.driverName || ride.driver} · {rb.seatCount} seat{rb.seatCount > 1 ? "s" : ""} · {inr(rb.total)}</small>
                    </div>
                  </div>

                  {active && <Tracker stage={stage} />}

                  {rb.status === "Pending" && (
                    <div className="trip-block">
                      <p className="muted">Waiting for {ride.driverName || ride.driver} to approve. We'll notify you here. Your number stays private until then.</p>
                      <button type="button" className="link-btn danger" onClick={() => setCancelTarget(rb)}>Withdraw request</button>
                    </div>
                  )}

                  {rb.status === "Confirmed" && (
                    <div className="trip-block">
                      <div className="request">
                        <span className="avatar">{initials(ride.driverName || ride.driver)}</span>
                        <div><strong>{ride.driverName || ride.driver}</strong><small>Your driver · {ride.vehicle}</small></div>
                        <ContactButtons phone={ride.driverPhone} name={ride.driverName || ride.driver} showNumber />
                      </div>
                      <div className="trip-actions">
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => onOpenRoom(ride.id)}><Icon name="users" size={15} /> Group chat &amp; co-riders</button>
                        {payChip(rb.payment)}
                        {!paidish && (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => onPay({ kind: "ride", refId: rb.id, amount: rb.total, title: `${ride.from} → ${ride.to}`, subtitle: `${rb.seatCount} seat${rb.seatCount > 1 ? "s" : ""} with ${ride.driverName || ride.driver}`, allowCash: true })}
                          >
                            Pay {inr(rb.total)}
                          </button>
                        )}
                        {!past && <button type="button" className="link-btn danger" onClick={() => setCancelTarget(rb)}>Leave ride</button>}
                      </div>
                    </div>
                  )}

                  {rb.status === "Declined" && <div className="trip-block"><p className="muted">The driver couldn't take you this time. Try another ride.</p><button type="button" className="link-btn" onClick={onBrowse}>Find another ride</button></div>}
                  {rb.status === "Cancelled" && rb.payment?.status === "refund_pending" && <div className="trip-block"><p className="muted">Cancelled. Your payment of {inr(rb.total)} will be refunded to the original method.</p></div>}
                </article>
              );
            })}
          </div>
        )}
      </section>

      <ConfirmDialog
        open={!!cancelTarget}
        title={cancelTarget?.status === "Pending" ? "Withdraw this request?" : "Leave this ride?"}
        tone="danger"
        confirmLabel={cancelTarget?.status === "Pending" ? "Withdraw" : "Yes, leave ride"}
        cancelLabel="Keep it"
        onCancel={() => setCancelTarget(null)}
        onConfirm={confirmCancel}
      >
        {cancelTarget && (
          <>
            <p>{liveRide(cancelTarget).from} → {liveRide(cancelTarget).to} · {shortDate(liveRide(cancelTarget).date)}</p>
            {cancelTarget.payment?.status === "paid" && <p className="muted">You've paid online, so a refund will be requested automatically.</p>}
          </>
        )}
      </ConfirmDialog>
    </div>
  );
}
