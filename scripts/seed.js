/**
 * scripts/seed.js  ->  npm run reset-db
 *
 * Writes a fresh db.json for json-server (the mock REST API).
 *  - json-server 0.17 refuses to start if db.json has a top-level string key
 *    (such as "_comment"), so notes live here, not in the data
 *  - passwords are plain text on purpose (mock data); a real backend would hash them
 *  - every date is relative to today, so the demo never goes stale
 *  - totals and payouts come from the app's own pricing code (utils/pricing.js)
 *  - every vehicle has an owner who is a real user, so you can sign in as the
 *    owner and accept a renter's request (the peer-to-peer flow)
 *  - there is no "mine" flag: the app works it out from ownerId / driverId
 *
 * Demo logins (password for all of them: demo123)
 *   abhey@example.com  - the main demo user (renter + host + ride driver)
 *   arjun, priya, rahul, kabir, neha, suresh, ananya @example.com - vehicle hosts
 *   aarav, pverma, simran, harpreet @example.com - ride drivers
 *
 * Try the ride-approval flow:
 *   1. Sign in as abhey: Ride pooling -> My rides. Simran's request on your Ludhiana -> Chandigarh
 *      ride is waiting for YOU to approve. Your request on Aarav's ride is waiting for HIM.
 *   2. In a private window sign in as aarav@example.com and approve it. Back as abhey it now says
 *      "Approved - pay now", and the ride group chat + phone numbers unlock.
 *
 * Phone numbers below are FAKE (they start with 5, which isn't a valid Indian mobile prefix) so
 * pressing "Call" in a demo can never ring a real person. Use your own number to test calling.
 * Coordinates are approximate neighbourhood centres, good enough for a demo map.
 */
import { writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { addDaysISO, todayISO } from "../src/utils/format.js";
import { SERVICE_FEE_RATE, quote } from "../src/utils/pricing.js";
 
const today = todayISO();
const d = (n) => addDaysISO(today, n);
const slug = (name) => name.toLowerCase().replace(/\s+/g, "-");
 
// ── Users ────────────────────────────────────────────────────────────────────
const PASSWORD = "demo123"; // plain text on purpose: mock data only
let phoneCounter = 0;
const person = (id, name, location, verified = true) => ({
  id: `user-${id}`,
  name,
  email: `${id}@example.com`, // always lowercase (the app lowercases on lookup)
  password: PASSWORD,
  phone: `500000${String(++phoneCounter).padStart(4, "0")}`, // fake on purpose, see header
  location,
  verification: { email: true, phone: verified, identity: verified, licence: verified },
});
 
const users = [
  { ...person("demo", "Abhey Sharma", "Model Town, Ludhiana", false), email: "abhey@example.com", phone: "9876543210" },
  person("arjun", "Arjun Mehta", "Sarabha Nagar, Ludhiana"),
  person("priya", "Priya Sharma", "Model Town, Ludhiana"),
  person("rahul", "Rahul Verma", "BRS Nagar, Ludhiana"),
  person("kabir", "Kabir Singh", "Dugri, Ludhiana"),
  person("neha", "Neha Kapoor", "Civil Lines, Ludhiana"),
  person("suresh", "Suresh Iyer", "Pakhowal Road, Ludhiana"),
  person("ananya", "Ananya Rao", "Ferozepur Road, Ludhiana"),
  // ride drivers (real users, so the approval flow can be tried by signing in as them)
  person("aarav", "Aarav Sharma", "Rajpura"),
  person("pverma", "Priya Verma", "Patiala"),
  person("simran", "Simran Kaur", "Chandigarh"),
  person("harpreet", "Harpreet Gill", "Ludhiana"),
];
users[0].id = "user-demo";
const userByName = Object.fromEntries(users.map((u) => [u.name, u]));
 
// ── Vehicles ─────────────────────────────────────────────────────────────────
const vehicle = (v) => {
  const owner = userByName[v.ownerName];
  return {
    ...v,
    name: `${v.brand} ${v.model}`,
    ownerId: owner.id,
    owner: owner.name, // older pages read vehicle.owner, newer code uses ownerName
    available: v.available ?? true,
  };
};
 
// Real photos: the first four are bundled files in src/assets. The rest are found live on
// Wikimedia Commons by the app (src/services/vehiclePhotos.js), so image is left null.
// The Thar uses a specific Commons file (stored as a Special:FilePath link).
const THAR_PHOTO = "https://commons.wikimedia.org/wiki/Special:FilePath/" +
  encodeURIComponent("Mahindra Thar Photoshoot At Perupalem Beach (West Godavari District,AP,India ) Djdavid.jpg") + "?width=960";

const vehicles = [
  vehicle({ id: "creta", brand: "Hyundai", model: "Creta", type: "SUV", fuel: "Petrol", transmission: "Automatic", seats: 5, year: 2023, price: 1800, rating: 4.9, trips: 42, location: "Sarabha Nagar, Ludhiana", lat: 30.8956, lng: 75.8118, color: "blue", image: "car_hyundai_creta.jpg", ownerName: "Arjun Mehta", features: ["Sunroof", "Bluetooth", "Rear camera"] }),
  vehicle({ id: "city", brand: "Honda", model: "City", type: "Sedan", fuel: "Petrol", transmission: "Manual", seats: 5, year: 2022, price: 1600, rating: 4.8, trips: 31, location: "Model Town, Ludhiana", lat: 30.9019, lng: 75.8421, color: "violet", image: "car_honda_city.jpg", ownerName: "Priya Sharma", features: ["Cruise control", "Bluetooth", "Airbags"] }),
  vehicle({ id: "nexon", brand: "Tata", model: "Nexon EV", type: "SUV", fuel: "Electric", transmission: "Automatic", seats: 5, year: 2024, price: 1500, rating: 4.7, trips: 28, location: "BRS Nagar, Ludhiana", lat: 30.8862, lng: 75.8183, color: "cyan", image: "car_tata_nexon.jpg", ownerName: "Rahul Verma", features: ["300 km range", "Fast charging", "Rear camera"] }),
  vehicle({ id: "swift", brand: "Maruti", model: "Swift", type: "Hatchback", fuel: "Petrol", transmission: "Manual", seats: 5, year: 2021, price: 1300, rating: 4.8, trips: 55, location: "Dugri, Ludhiana", lat: 30.8821, lng: 75.8304, color: "orange", image: "car_maruti_swift.jpg", ownerName: "Kabir Singh", features: ["Great mileage", "Bluetooth", "Easy parking"] }),
  vehicle({ id: "thar", brand: "Mahindra", model: "Thar", type: "SUV", fuel: "Diesel", transmission: "Manual", seats: 4, year: 2023, price: 2400, rating: 4.9, trips: 19, location: "Civil Lines, Ludhiana", lat: 30.9143, lng: 75.8636, color: "orange", image: THAR_PHOTO, ownerName: "Neha Kapoor", features: ["4x4", "Soft top", "Weekend favourite"] }),
  vehicle({ id: "innova", brand: "Toyota", model: "Innova Crysta", type: "MPV", fuel: "Diesel", transmission: "Manual", seats: 7, year: 2022, price: 2800, rating: 4.8, trips: 37, location: "Pakhowal Road, Ludhiana", lat: 30.8781, lng: 75.8093, color: "violet", image: null, ownerName: "Suresh Iyer", features: ["7 seats", "Roof AC vents", "Big boot"] }),
  vehicle({ id: "activa", brand: "Honda", model: "Activa 6G", type: "Scooter", fuel: "Petrol", transmission: "Automatic", seats: 2, year: 2023, price: 450, rating: 4.6, trips: 64, location: "Ferozepur Road, Ludhiana", lat: 30.9007, lng: 75.8004, color: "cyan", image: null, ownerName: "Ananya Rao", features: ["Helmet included", "Under-seat storage"] }),
  vehicle({ id: "my-i20", brand: "Hyundai", model: "i20", type: "Hatchback", fuel: "Petrol", transmission: "Manual", seats: 5, year: 2022, price: 1400, rating: 4.8, trips: 12, location: "Model Town, Ludhiana", lat: 30.8994, lng: 75.8372, color: "blue", image: null, ownerName: "Abhey Sharma", features: ["Bluetooth", "Rear camera"] }),
  vehicle({ id: "my-re350", brand: "Royal Enfield", model: "Classic 350", type: "Bike", fuel: "Petrol", transmission: "Manual", seats: 2, year: 2021, price: 900, rating: 4.9, trips: 9, location: "Model Town, Ludhiana", lat: 30.8988, lng: 75.8381, color: "orange", image: null, ownerName: "Abhey Sharma", available: false, features: ["Two helmets", "Saddle bags"] }),
];
const vehicleById = Object.fromEntries(vehicles.map((v) => [v.id, v]));
 
// ── Bookings + the host request that goes with each one ──────────────────────
const bookings = [];
const hostRequests = [];
const payoutFor = (v, days) => Math.round(v.price * days * (1 - SERVICE_FEE_RATE));
 
// A renter's booking and the owner's request are created together and linked
// by bookingId, exactly like the app does at runtime.
function booking(id, renter, vehicleId, start, end, bookingStatus, requestStatus) {
  const v = vehicleById[vehicleId];
  const q = quote(v, start, end);
  bookings.push({
    id, vehicleId, vehicle: v.name, location: v.location, start, end,
    days: q.days, total: q.total, status: bookingStatus, protection: false, userId: renter.id,
    payment: bookingStatus === "Completed"
      ? { status: "paid", method: "upi", gateway: "demo", amount: q.total, paidAt: new Date().toISOString(), txnId: `demo_pay_${id}` }
      : { status: "unpaid" },
  });
  hostRequests.push({
    id: `req-${id}`, vehicleId, vehicle: v.name, renter: renter.name, renterId: renter.id,
    bookingId: id, start, end, days: q.days, payout: payoutFor(v, q.days),
    status: requestStatus, ownerId: v.ownerId,
  });
}
 
const demo = users[0];
booking("booking-1", demo, "creta", d(-60), d(-58), "Completed", "Accepted");
booking("booking-2", demo, "city", d(-90), d(-89), "Completed", "Accepted");
booking("booking-4", demo, "swift", d(7), d(9), "Confirmed", "Accepted");  // already accepted by Kabir
booking("booking-3", demo, "nexon", d(3), d(5), "Pending", "Pending");     // waiting: sign in as rahul@example.com to accept
 
// Requests on the demo user's own vehicles (the renters are not app users, so there is
// no renterId/bookingId. Never store null in a field ending in "Id": json-server
// crashes on every DELETE when it finds one.).
function incoming(id, renter, vehicleId, start, end, status) {
  const v = vehicleById[vehicleId];
  const days = Math.max(1, Math.round((new Date(end) - new Date(start)) / 86400000));
  hostRequests.push({
    id, vehicleId, vehicle: v.name, renter,
    start, end, days, payout: payoutFor(v, days), status, ownerId: v.ownerId,
  });
}
incoming("req-1", "Rohit Nair", "my-i20", d(2), d(4), "Pending");
incoming("req-2", "Meera Joshi", "my-re350", d(6), d(7), "Pending");
incoming("req-3", "Vikram Rao", "my-i20", d(-12), d(-10), "Accepted");
incoming("req-4", "Sana Qureshi", "my-re350", d(-20), d(-18), "Accepted");
 
// ── Conversations (the logged-in demo user's inbox) ──────────────────────────
const convo = (ownerName, vehicleName, unread, messages) => ({
  id: `chat-${demo.id}-${slug(ownerName)}`,
  name: ownerName,
  initials: ownerName.split(" ").map((p) => p[0]).join(""),
  vehicle: vehicleName,
  unread,
  userId: demo.id,
  messages,
});
const conversations = [
  convo("Arjun Mehta", "Hyundai Creta", 2, [
    { from: "them", text: "Hi! Is the car available for tomorrow?", time: "10:40 AM" },
    { from: "me", text: "Yes, it is available. What time would you like to pick it up?", time: "10:41 AM" },
  ]),
  convo("Priya Sharma", "Honda City", 0, [{ from: "them", text: "Thanks! I will pick it up at 9 AM.", time: "Yesterday" }]),
  convo("Rahul Verma", "Tata Nexon EV", 1, [{ from: "them", text: "Can we extend the booking by one day?", time: "Yesterday" }]),
];
 
// ── Ride pooling ─────────────────────────────────────────────────────────────
// seats = seats still free; seatsTotal = what the driver offered.
const ride = (id, driverName, rating, trips, verified, from, to, day, time, durationMin, seatsTotal, price, vehicleName, womenOnly, prefs) => {
  const driver = userByName[driverName];
  return {
    id, driver: driverName, driverName, driverId: driver.id, driverPhone: driver.phone,
    rating, trips, verified, from, to, date: d(day), time, durationMin,
    seats: seatsTotal, seatsTotal, price, vehicle: vehicleName, womenOnly, prefs,
  };
};
const rides = [
  ride("ride-1", "Aarav Sharma", 4.9, 128, true, "Rajpura", "Chandigarh", 1, "09:00", 60, 3, 150, "Maruti Swift", false, ["No smoking", "Music"]),
  ride("ride-2", "Priya Verma", 5.0, 86, true, "Patiala", "Chandigarh", 2, "10:30", 85, 2, 120, "Hyundai i20", true, ["Women only", "No smoking"]),
  ride("ride-3", "Kabir Singh", 4.7, 54, true, "Rajpura", "Patiala", 1, "08:15", 40, 3, 80, "Honda City", false, ["Quiet ride"]),
  ride("ride-4", "Simran Kaur", 4.8, 71, true, "Chandigarh", "Rajpura", 1, "18:30", 60, 3, 140, "Tata Nexon", false, ["Music", "Pets ok"]),
  ride("ride-5", "Harpreet Gill", 4.6, 40, false, "Ludhiana", "Chandigarh", 3, "07:45", 120, 4, 300, "Toyota Innova", false, ["No smoking"]),
  // the demo user drives this one, so there are requests waiting for them to approve
  ride("ride-6", "Abhey Sharma", 5.0, 0, false, "Ludhiana", "Chandigarh", 2, "07:30", 110, 3, 300, "Hyundai i20", false, ["No smoking", "Music"]),
  ride("ride-7", "Simran Kaur", 4.8, 71, true, "Ludhiana", "Patiala", 2, "17:30", 80, 2, 180, "Tata Nexon", false, ["Quiet ride"]),
];
const rideById = Object.fromEntries(rides.map((r) => [r.id, r]));

// A seat request. "Confirmed" ones have already used up seats on the ride.
const rideBookings = [];
const payments = [];
function seatRequest(id, rideId, passenger, seatCount, status, note, payment = { status: "unpaid" }) {
  const r = rideById[rideId];
  if (status === "Confirmed") r.seats -= seatCount;
  rideBookings.push({
    id, rideId, driverId: r.driverId, seatCount, total: r.price * seatCount, status, note,
    ride: r, userId: passenger.id, passengerName: passenger.name, passengerPhone: passenger.phone,
    createdAt: new Date(Date.now() - 3600_000 * 5).toISOString(), payment,
  });
}
const paidUpi = (id, amount) => ({ status: "paid", method: "upi", gateway: "demo", amount, paidAt: new Date().toISOString(), txnId: `demo_pay_${id}` });

const U = userByName;
// Abhey as a passenger
seatRequest("rb-1", "ride-3", demo, 1, "Confirmed", "I'll be at Rajpura bus stand.");               // approved, UNPAID -> try paying
seatRequest("rb-2", "ride-3", U["Ananya Rao"], 1, "Confirmed", "", paidUpi("rb-2", 80));            // co-passenger, already paid
seatRequest("rb-3", "ride-1", demo, 1, "Pending", "Can you wait 5 minutes at the flyover?");        // waiting for Aarav
// Abhey as a driver
seatRequest("rb-4", "ride-6", U["Simran Kaur"], 1, "Pending", "Can you drop me near Sector 17?");   // waiting for Abhey
seatRequest("rb-5", "ride-6", U["Priya Verma"], 1, "Confirmed", "Thanks!", paidUpi("rb-5", 300));   // approved + paid
payments.push(
  { id: "pay-seed-1", userId: U["Ananya Rao"].id, kind: "ride", refId: "rb-2", ...paidUpi("rb-2", 80) },
  { id: "pay-seed-2", userId: U["Priya Verma"].id, kind: "ride", refId: "rb-5", ...paidUpi("rb-5", 300) },
);

// Ride group chat (one row per message)
const at = (minAgo) => new Date(Date.now() - minAgo * 60_000).toISOString();
const rideMessages = [
  { id: "msg-1", rideId: "ride-3", system: true, text: "Kabir Singh created this ride group.", createdAt: at(300) },
  { id: "msg-2", rideId: "ride-3", fromId: U["Kabir Singh"].id, fromName: "Kabir Singh", text: "Welcome! I'll pick everyone up from Rajpura bus stand at 8:15 sharp.", createdAt: at(240) },
  { id: "msg-3", rideId: "ride-3", fromId: U["Ananya Rao"].id, fromName: "Ananya Rao", text: "Great, I'll be there. Which colour is the car?", createdAt: at(200) },
  { id: "msg-4", rideId: "ride-3", fromId: U["Kabir Singh"].id, fromName: "Kabir Singh", text: "White Honda City.", createdAt: at(190) },
  { id: "msg-5", rideId: "ride-6", system: true, text: "Abhey Sharma created this ride group.", createdAt: at(120) },
  { id: "msg-6", rideId: "ride-6", fromId: U["Priya Verma"].id, fromName: "Priya Verma", text: "Hi! Is it okay if I carry one small bag?", createdAt: at(60) },
];

// ── Write db.json ────────────────────────────────────────────────────────────
const db = {
  users,
  vehicles,
  bookings,
  hostRequests,
  conversations,
  rides,
  rideBookings,
  rideMessages,
  payments,
  favorites: [{ id: "fav-1", userId: demo.id, vehicleId: "creta" }],
  earningsHistory: [{ id: "eh-1", userId: demo.id, data: [3200, 4100, 5200, 4800, 6400] }],
};
 
const target = resolve(dirname(fileURLToPath(import.meta.url)), "../db.json");
writeFileSync(target, JSON.stringify(db, null, 2) + "\n");
console.log(`db.json written for ${today}: ${users.length} users, ${vehicles.length} vehicles, ${bookings.length} bookings, ${hostRequests.length} host requests, ${rides.length} rides, ${rideBookings.length} seat requests.`);