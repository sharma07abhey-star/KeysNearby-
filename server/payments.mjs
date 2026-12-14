// Payment server for Keys Nearby.   Run:  npm run pay      (also started by `npm run dev`)
//
// TWO MODES (chosen automatically):
//   • Razorpay  - when RAZORPAY_KEY_ID + RAZORPAY_KEY_SECRET are set in .env.
//                 Real checkout with UPI (apps, QR, collect), cards, netbanking, wallets.
//                 Use Razorpay TEST keys while developing: no real money moves.
//   • Demo      - no keys needed. A built-in sandbox gateway that behaves the same way
//                 (order -> pay -> signed verification), so the whole flow can be tried.
//
// SECURITY RULES this file follows (keep them if you extend it):
//   1. The secret key lives only here, never in the React bundle.
//   2. The amount is read from the database by booking id. The browser can NOT choose the price.
//   3. A payment only counts after its signature is verified here with HMAC-SHA256.
//
// PROTOTYPE LIMITS (fix before real launch): json-server has no login, so this server
// can't tell WHO is paying; use real auth + a Razorpay webhook (payment.captured) so a
// payment is still recorded if the browser closes mid-way; and pay hosts/drivers out
// via Razorpay Route / RazorpayX Payouts.

import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

// tiny .env reader so no extra dependency is needed
function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
loadEnv(path.resolve(here, "../.env"));

const PORT = Number(process.env.PAYMENTS_PORT || 8788);
const KEY_ID = process.env.RAZORPAY_KEY_ID || "";
const KEY_SECRET = process.env.RAZORPAY_KEY_SECRET || "";
const LIVE = Boolean(KEY_ID && KEY_SECRET);
const WEBHOOK_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET || "";
const RZP_BASE = process.env.RAZORPAY_BASE_URL || "https://api.razorpay.com/v1"; // overridable for tests
const API_URL = process.env.API_URL || "http://localhost:3001"; // json-server, used by the webhook
const DEMO_SECRET = "keys-nearby-demo-secret"; // only signs sandbox payments
const DB_FILE = path.resolve(here, "../db.json");
const ORIGINS = (process.env.PAYMENTS_ALLOWED_ORIGINS || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
// any localhost / 127.0.0.1 port is fine in development (Vite moves to 5174 if 5173 is busy)
const isAllowedOrigin = (o) => ORIGINS.includes(o) || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o);

const demoOrders = new Map(); // orderId -> { amount, kind, refId, paymentId?, method? }

// ── helpers ──────────────────────────────────────────────────────────────────
const hmac = (secret, text) => crypto.createHmac("sha256", secret).update(text).digest("hex");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const newId = (prefix) => `${prefix}_${crypto.randomBytes(7).toString("hex")}`;

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function readDb() {
  return JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
}

/** Looks up what is being paid for and how much, from the database (never from the browser). */
function findPayable(kind, refId) {
  const db = readDb();
  if (kind === "ride") {
    const rb = db.rideBookings?.find((b) => b.id === refId);
    if (!rb) return { error: "Ride booking not found.", status: 404 };
    if (rb.status !== "Confirmed") return { error: "The driver hasn't approved this seat yet.", status: 409 };
    if (rb.payment?.status === "paid") return { error: "This ride is already paid.", status: 409 };
    return { amount: rb.total, description: `Ride ${rb.ride?.from} to ${rb.ride?.to}` };
  }
  if (kind === "rental") {
    const b = db.bookings?.find((x) => x.id === refId);
    if (!b) return { error: "Booking not found.", status: 404 };
    if (b.status !== "Confirmed") return { error: "The owner hasn't accepted this booking yet.", status: 409 };
    if (b.payment?.status === "paid") return { error: "This booking is already paid.", status: 409 };
    return { amount: b.total, description: `Rental ${b.vehicle}` };
  }
  return { error: "Unknown payment type.", status: 400 };
}

async function razorpay(method, url, body) {
  const res = await fetch(`${RZP_BASE}${url}`, {
    method,
    headers: {
      Authorization: `Basic ${Buffer.from(`${KEY_ID}:${KEY_SECRET}`).toString("base64")}`,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.description || `Razorpay error ${res.status}`);
  return data;
}

async function readJson(req) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 10_000) throw Object.assign(new Error("Request too large"), { status: 413 });
  }
  try {
    return raw ? JSON.parse(raw) : {};
  } catch {
    throw Object.assign(new Error("Invalid JSON"), { status: 400 });
  }
}

async function readRaw(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 100_000) throw Object.assign(new Error("Request too large"), { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** Marks a booking paid through json-server. Safe to call twice (idempotent). */
async function recordPaid({ kind, refId, paymentId, orderId, method, amountPaise }) {
  const collection = kind === "ride" ? "rideBookings" : "bookings";
  const get = await fetch(`${API_URL}/${collection}/${encodeURIComponent(refId)}`);
  if (!get.ok) throw new Error(`${collection}/${refId} not found`);
  const row = await get.json();
  if (row.payment?.status === "paid") return false; // already recorded (browser got there first)
  const summary = {
    status: "paid",
    method: method || "online",
    gateway: "razorpay",
    amount: amountPaise / 100,
    paidAt: new Date().toISOString(),
    txnId: paymentId,
    orderId,
  };
  const patch = await fetch(`${API_URL}/${collection}/${encodeURIComponent(refId)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ payment: summary }),
  });
  if (!patch.ok) throw new Error("Couldn't update booking");
  // receipt row: fixed id so the browser and the webhook never create two
  const rid = `pay-${paymentId}`;
  const exists = await fetch(`${API_URL}/payments/${rid}`);
  if (!exists.ok) {
    await fetch(`${API_URL}/payments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: rid, kind, refId, ...summary }),
    });
  }
  return true;
}

// ── routes ───────────────────────────────────────────────────────────────────
const routes = {
  "GET /api/payments/config": async () => ({
    mode: LIVE ? "razorpay" : "demo",
    keyId: LIVE ? KEY_ID : null,
    testMode: LIVE && KEY_ID.startsWith("rzp_test_"),
    currency: "INR",
  }),

  "POST /api/payments/order": async (req) => {
    const { kind, refId } = await readJson(req);
    const target = findPayable(kind, refId);
    if (target.error) throw Object.assign(new Error(target.error), { status: target.status });
    const amountPaise = Math.round(Number(target.amount) * 100);
    if (!Number.isFinite(amountPaise) || amountPaise < 100) throw Object.assign(new Error("Invalid amount."), { status: 400 });

    if (LIVE) {
      const receipt = crypto.createHash("sha1").update(`${kind}:${refId}`).digest("hex").slice(0, 30);
      const order = await razorpay("POST", "/orders", {
        amount: amountPaise,
        currency: "INR",
        receipt,
        notes: { kind, refId },
      });
      return { orderId: order.id, amount: order.amount, currency: order.currency, description: target.description };
    }
    const orderId = newId("demo_order");
    demoOrders.set(orderId, { amount: amountPaise, kind, refId });
    return { orderId, amount: amountPaise, currency: "INR", description: target.description };
  },

  // Sandbox only: pretends to be the bank/UPI app approving the payment.
  "POST /api/payments/demo/pay": async (req) => {
    if (LIVE) throw Object.assign(new Error("Demo gateway is off when Razorpay keys are set."), { status: 400 });
    const { orderId, method, vpa } = await readJson(req);
    const order = demoOrders.get(orderId);
    if (!order) throw Object.assign(new Error("Unknown order."), { status: 404 });
    if (order.paymentId) throw Object.assign(new Error("Order already paid."), { status: 409 });

    await sleep(method === "upi" ? 2200 : 1400); // "waiting for approval in your UPI app"
    if (method === "upi" && /^fail/i.test(String(vpa || ""))) {
      throw Object.assign(new Error("Payment declined by the UPI app (test: this UPI ID is set to fail)."), { status: 402 });
    }
    order.paymentId = newId("demo_pay");
    order.method = method;
    return {
      orderId,
      paymentId: order.paymentId,
      signature: hmac(DEMO_SECRET, `${orderId}|${order.paymentId}`),
      method,
    };
  },

  "POST /api/payments/verify": async (req) => {
    const { orderId, paymentId, signature } = await readJson(req);
    if (!orderId || !paymentId || !signature) throw Object.assign(new Error("Missing fields."), { status: 400 });

    if (LIVE) {
      if (!safeEqual(hmac(KEY_SECRET, `${orderId}|${paymentId}`), signature)) {
        throw Object.assign(new Error("Payment signature didn't match. Not counted."), { status: 400 });
      }
      // The signature proves the browser got a real payment id for this order. Now ask Razorpay
      // directly what that payment is, so the amount, order and booking come from Razorpay, not the browser.
      let payment;
      let order;
      try {
        payment = await razorpay("GET", `/payments/${encodeURIComponent(paymentId)}`);
        order = await razorpay("GET", `/orders/${encodeURIComponent(orderId)}`);
      } catch (err) {
        throw Object.assign(new Error(`Couldn't confirm the payment with Razorpay: ${err.message}`), { status: 502 });
      }
      if (payment.order_id !== orderId) {
        throw Object.assign(new Error("This payment belongs to a different order."), { status: 400 });
      }
      if (payment.status === "authorized") {
        // account is set to manual capture: capture now so the money is actually collected
        try {
          payment = await razorpay("POST", `/payments/${encodeURIComponent(paymentId)}/capture`, {
            amount: payment.amount,
            currency: payment.currency,
          });
        } catch (err) {
          throw Object.assign(new Error(`Payment authorised but could not be captured: ${err.message}`), { status: 502 });
        }
      }
      if (payment.status !== "captured") {
        throw Object.assign(new Error(`Payment is ${payment.status}, not completed.`), { status: 402 });
      }
      const method = payment.method || "online"; // upi | card | netbanking | wallet
      const paid = {
        kind: order.notes?.kind,
        refId: order.notes?.refId,
        amount: payment.amount / 100,
      };
      return { verified: true, orderId, paymentId, method, gateway: "razorpay", ...paid };
    }

    const order = demoOrders.get(orderId);
    if (!order || order.paymentId !== paymentId || !safeEqual(hmac(DEMO_SECRET, `${orderId}|${paymentId}`), signature)) {
      throw Object.assign(new Error("Payment signature didn't match. Not counted."), { status: 400 });
    }
    return {
      verified: true,
      orderId,
      paymentId,
      method: order.method,
      gateway: "demo",
      kind: order.kind,
      refId: order.refId,
      amount: order.amount / 100,
    };
  },
};

// Razorpay calls this when a payment is captured, even if the customer closed the browser
// mid-payment. Needs a public URL (ngrok / your host) and RAZORPAY_WEBHOOK_SECRET.
async function webhook(req) {
  if (!LIVE || !WEBHOOK_SECRET) throw Object.assign(new Error("Webhook not configured."), { status: 404 });
  const raw = await readRaw(req);
  const sig = req.headers["x-razorpay-signature"];
  if (!sig || !safeEqual(hmac(WEBHOOK_SECRET, raw), sig)) {
    throw Object.assign(new Error("Bad webhook signature."), { status: 400 });
  }
  const event = JSON.parse(raw);
  if (event.event === "payment.captured" || event.event === "order.paid") {
    const p = event.payload?.payment?.entity;
    const notes = p?.notes?.kind ? p.notes : null;
    let kind = notes?.kind;
    let refId = notes?.refId;
    if (!kind && p?.order_id) {
      const order = await razorpay("GET", `/orders/${encodeURIComponent(p.order_id)}`);
      kind = order.notes?.kind;
      refId = order.notes?.refId;
    }
    if (p && kind && refId) {
      await recordPaid({ kind, refId, paymentId: p.id, orderId: p.order_id, method: p.method, amountPaise: p.amount });
    }
  }
  return { received: true };
}

// ── server ───────────────────────────────────────────────────────────────────
http
  .createServer(async (req, res) => {
    const origin = req.headers.origin;
    if (origin && isAllowedOrigin(origin)) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
    }
    res.setHeader("Access-Control-Allow-Headers", "content-type");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
    if (req.method === "OPTIONS") return res.writeHead(204).end();

    const route = `${req.method} ${req.url.split("?")[0]}`;
    const handler = route === "POST /api/payments/webhook" ? webhook : routes[route];
    if (!handler) return res.writeHead(404, { "Content-Type": "application/json" }).end(JSON.stringify({ error: "Not found" }));

    try {
      const data = await handler(req);
      res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(data));
    } catch (err) {
      res.writeHead(err.status || 500, { "Content-Type": "application/json" }).end(JSON.stringify({ error: err.message || "Server error" }));
    }
  })
  .listen(PORT, () => {
    console.log(
      LIVE
        ? `Payments: Razorpay mode on http://localhost:${PORT} (key ${KEY_ID.slice(0, 12)}…)`
        : `Payments: DEMO gateway on http://localhost:${PORT}  (add RAZORPAY_KEY_ID/SECRET to .env for real checkout)`,
    );
  });
