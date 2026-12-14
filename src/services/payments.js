/**
 * src/services/payments.js
 *
 * Browser side of the payment gateway. It only ever talks to OUR payment server
 * (server/payments.mjs); the secret key never reaches the browser.
 *
 * Flow (identical for the demo gateway and Razorpay):
 *   1. createOrder(kind, refId)   server reads the price from the database
 *   2. customer pays              Razorpay Checkout (real) or demoPay() (sandbox)
 *   3. verifyPayment(...)         server checks the signature -> only then is it "paid"
 */
const BASE = import.meta.env.VITE_PAYMENTS_API_URL || "http://localhost:8788";

async function call(path, body) {
  let res;
  try {
    res = await fetch(`${BASE}${path}`, {
      method: body ? "POST" : "GET",
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error("Can't reach the payment server. Start it with `npm run dev` (or `npm run pay`).");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Payment server error (${res.status})`);
  return data;
}

export const getPaymentConfig = () => call("/api/payments/config");
export const createOrder = (kind, refId) => call("/api/payments/order", { kind, refId });
export const demoPay = (orderId, method, vpa) => call("/api/payments/demo/pay", { orderId, method, vpa });
export const verifyPayment = (payload) => call("/api/payments/verify", payload);

// ── Razorpay Checkout ─────────────────────────────────────────────────────────
let scriptPromise;
function loadRazorpay() {
  if (window.Razorpay) return Promise.resolve();
  if (!scriptPromise) {
    scriptPromise = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "https://checkout.razorpay.com/v1/checkout.js";
      s.onload = resolve;
      s.onerror = () => {
        scriptPromise = null;
        reject(new Error("Couldn't load Razorpay. Check your internet connection."));
      };
      document.body.appendChild(s);
    });
  }
  return scriptPromise;
}

/**
 * Opens Razorpay Checkout with UPI shown first, then cards / netbanking / wallets.
 * Resolves with { orderId, paymentId, signature } on success.
 * Rejects with Error("dismissed") if the person closes it, or the failure reason.
 */
export async function openRazorpayCheckout({ keyId, order, user, description }) {
  await loadRazorpay();
  return new Promise((resolve, reject) => {
    const rzp = new window.Razorpay({
      key: keyId,
      order_id: order.orderId,
      amount: order.amount,
      currency: order.currency,
      name: "Keys Nearby",
      description,
      prefill: {
        name: user?.name,
        email: user?.email,
        // Razorpay wants a plain 10-digit Indian number, so drop +91 / spaces / dashes
        contact: String(user?.phone || "").replace(/\D/g, "").replace(/^91(?=\d{10}$)/, "") || undefined,
      },
      theme: { color: "#2563eb" },
      retry: { enabled: true, max_count: 3 },
      timeout: 600, // seconds the checkout stays open
      config: {
        display: {
          blocks: {
            upi: { name: "Pay with UPI", instruments: [{ method: "upi" }] },
            other: {
              name: "Cards, netbanking & wallets",
              instruments: [{ method: "card" }, { method: "netbanking" }, { method: "wallet" }],
            },
          },
          sequence: ["block.upi", "block.other"],
          preferences: { show_default_blocks: false },
        },
      },
      handler: (r) =>
        resolve({ orderId: r.razorpay_order_id, paymentId: r.razorpay_payment_id, signature: r.razorpay_signature }),
      modal: { ondismiss: () => reject(new Error("dismissed")) },
    });
    rzp.on("payment.failed", (r) => reject(new Error(r?.error?.description || "Payment failed.")));
    rzp.open();
  });
}

// ── Validation helpers used by the demo gateway form ──────────────────────────
export const isValidUpi = (v) => /^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$/.test(v.trim());

export function luhn(num) {
  const digits = num.replace(/\D/g, "");
  if (digits.length < 13) return false;
  let sum = 0;
  digits
    .split("")
    .reverse()
    .forEach((d, i) => {
      let n = Number(d);
      if (i % 2 === 1) {
        n *= 2;
        if (n > 9) n -= 9;
      }
      sum += n;
    });
  return sum % 10 === 0;
}

export function validExpiry(v) {
  const m = v.match(/^(\d{2})\s*\/\s*(\d{2})$/);
  if (!m) return false;
  const month = Number(m[1]);
  const year = 2000 + Number(m[2]);
  if (month < 1 || month > 12) return false;
  return new Date(year, month, 1) > new Date(); // card is good until the end of that month
}
