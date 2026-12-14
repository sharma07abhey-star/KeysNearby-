import { useDemo } from "./useDemo";
import { inr, prettyDate } from "../utils/format";

// One list that mixes everything the user did: trips they booked, requests
// on their own vehicles and shared rides. Sorted newest first.
export function useActivity() {
  const { bookings, hostRequests, rideBookings } = useDemo();

  const trips = bookings.map((b) => ({
    id: b.id,
    kind: "booking",
    title: b.vehicle,
    detail: `Booked · ${b.days} day${b.days > 1 ? "s" : ""} · ${prettyDate(b.start)} → ${prettyDate(b.end)}`,
    amount: inr(b.total),
    total: b.total,
    status: b.status,  // Pending | Confirmed | Completed | Cancelled
    paid: b.payment?.status === "paid",
    payable: b.status === "Confirmed" && b.payment?.status !== "paid",
    sort: b.start,
    booking: b,
  }));

  const hosting = hostRequests
    .filter((r) => r.status !== "Declined")
    .map((r) => ({
      id: r.id,
      kind: "listing",
      title: r.vehicle,
      detail: `${r.renter} · ${r.days} day${r.days > 1 ? "s" : ""} · ${prettyDate(r.start)}`,
      amount: `+${inr(r.payout)}`,
      status: r.status,
      sort: r.start,
    }));

  const rides = rideBookings.map((rb) => ({
    id: rb.id,
    kind: "ride",
    title: `${rb.ride.from} → ${rb.ride.to}`,
    detail: `Ride with ${rb.ride.driverName || rb.ride.driver} · ${rb.seatCount} seat${rb.seatCount > 1 ? "s" : ""} · ${prettyDate(rb.ride.date)}`,
    amount: inr(rb.total),
    total: rb.total,
    status: rb.status, // Pending | Confirmed | Declined | Cancelled
    paid: rb.payment?.status === "paid" || rb.payment?.status === "cash",
    payable: rb.status === "Confirmed" && !["paid", "cash"].includes(rb.payment?.status),
    rideId: rb.rideId,
    sort: rb.ride.date,
    rideBooking: rb,
  }));

  return [...trips, ...hosting, ...rides].sort((a, b) => b.sort.localeCompare(a.sort));
}
