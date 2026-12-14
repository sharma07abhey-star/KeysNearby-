# Keys Nearby

Peer-to-peer **vehicle rental + ride pooling** built with React, React Router, Context API and Redux Toolkit.
Rent a vehicle from someone nearby, list your own, or share a ride and split the fuel cost. An AI assistant (KeyBot) helps with all of it.

## Run it

```bash
npm install
npm run reset-db   # regenerate demo data (already done in this zip)
npm run dev        # API (3001) + payments (8788) + Vite (5173)
```
Click **"Explore with a demo account"** on the login page for an instant tour.

## What's inside

| Area | What it does |
| --- | --- |
| **Renting** | Search + filters (type, fuel, seats, price, sort) kept in the URL, save favourites, booking form with live price breakdown, 10% weekly discount, protection add-on, confirm dialog |
| **Hosting** | List a vehicle (live preview, price suggestion, earnings estimate, photo upload), **My Garage** (edit price, pause listing, accept/decline requests), earnings chart |
| **Ride pooling** | BlaBlaCar-style search (from / to / date, swap, women-only), ride timeline cards, request seats, offer a ride with a fair-fare cap |
| **KeyBot (AI)** | Floating assistant on every page: finds vehicles, quotes prices, searches rides, explains policies, estimates host income, deep-links into the app |
| **Extras** | Nearby map with radius, messages with auto-replies, notifications, safety checklist + trusted contact, profile verification, feedback, help centre |

## New: ride approval, group chat, real maps, payments

**Ride pooling flow** (Ride pooling -> *My rides*)
1. A passenger sends a **seat request** (with an optional note). Seats are not taken yet.
2. The **driver approves or declines** in *My rides*. Approving re-checks the seat count so a ride can't be oversold.
3. Once approved, the **driver, and every approved passenger, can see each other's phone numbers** (Call / WhatsApp buttons) and use the **ride group chat** (also listed in Messages). Pending people see nothing.
4. The passenger **pays** (UPI / card / netbanking) or picks cash. Leaving an approved, paid ride marks a refund as pending.
Status changes show up on their own (the app refreshes every 8 s; chat every 3 s).

Try it: sign in as `abhey@example.com` (a request on *your* ride waits for you; your request on Aarav's ride waits for him). In a private window sign in as `aarav@example.com` and approve it. All demo passwords: `demo123`.

**Maps**: Leaflet + OpenStreetMap data (standard OSM tiles, darkened with CSS), no API key. Nearby page uses your GPS (or a city chip), draws a radius, and routes you to a vehicle with road distance and time (OSRM). The offer-a-ride form previews the real route and fills in distance/duration. Place search uses Nominatim. All of it lives in `src/services/geo.js`; swap providers there. Set `VITE_MAP_TILES_URL` for your own tiles in production.

**Payments** (`server/payments.mjs`, port 8788, started by `npm run dev`)
- Without keys: a built-in **demo gateway** with the same order -> pay -> signed-verify steps. Test UPI: any valid ID; `fail@upi` is declined. Test card: `4111 1111 1111 1111`.
- With `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` in `.env`: real Razorpay Checkout, **UPI first** (UPI app, QR or UPI ID), then cards, netbanking, wallets.
  1. Copy `.env.example` to `.env`, paste your **Test Mode** keys (`rzp_test_...`) from Razorpay Dashboard -> Account & Settings -> API Keys, restart `npm run dev`.
  2. The payment window says "Razorpay · test mode". In the UPI box use `success@razorpay` (passes) or `failure@razorpay` (fails).
  3. When ready for real money, complete Razorpay KYC, generate **Live** keys (`rzp_live_...`) and swap them in.
- Safety rules the server enforces: the amount comes from the database, the browser cannot change it. A payment only counts after (a) the HMAC signature is valid, (b) Razorpay itself confirms the payment is captured (manual-capture accounts are captured automatically), (c) it belongs to the order we created. Which booking was paid is read from the Razorpay order, not from the browser.
- **Webhook** (optional but recommended): `POST /api/payments/webhook`. Set `RAZORPAY_WEBHOOK_SECRET`, expose the server with a public URL, and subscribe to `payment.captured`. Then a payment is saved even if the customer closes the tab before the app records it. It is idempotent.
- Before real launch: add real login, and payouts to hosts/drivers (Razorpay Route).

**Nearby map**: if nothing is listed within the chosen radius (for example your GPS is far from the demo data in Ludhiana), the map shows the nearest listings with a banner and a "Jump to the demo area" button. Your own listings appear tagged "Yours". If tiles can't load it shows a notice (pins and routes still work). If you see "API key required" on the map, `VITE_MAP_TILES_URL` in your `.env` points at a provider that needs a key: add the key or delete that line. GPS needs `localhost` or `https`.

**Photos**: the four bundled photos are real. For every other vehicle the app finds a real photo of that model on Wikimedia Commons (credited under the photo) and falls back to the drawn silhouette if offline.

## Syllabus map (Front End Engineering-II, PE-II)

| Topic | Where to find it |
| --- | --- |
| **Navigation layout & page structure** | `src/App.jsx` - nested routes (`/dashboard/*` share the `Dashboard` layout via `<Outlet />`), `RequireAuth` route guard, `React.lazy` + `Suspense` code-splitting, redirects, `NavLink` active states, URL query params (`useSearchParams`) |
| **Context API / state architecture** | `src/context/DemoContext.jsx` holds shared **app data** (user, vehicles, bookings, rides, chats). Page-only state (filters, form fields) stays local with `useState`. Global vs local state is a deliberate split |
| **Redux Toolkit** | `src/store/` - `chatSlice` (with `createAsyncThunk` + pending/fulfilled/rejected), `uiSlice` (toasts, `prepare` callback), `feedbackSlice` |
| **Async state, loading & error handling** | `src/services/api.js` (fake API), `AsyncState` component: skeleton -> error + retry -> content. Chat thunk shows a typing indicator and an error bubble |
| **Form handling & validation** | `src/hooks/useForm.js` (controlled inputs, touched/submit logic), `src/utils/validators.js` (composable rules), reusable `src/components/form/Field.jsx`. Used by login, booking, listing, offer-a-ride, profile, feedback, help, safety |

## KeyBot setup

KeyBot works **offline out of the box** using a rule-based engine over the app's own data (`src/services/assistant.js`).

To use a real language model instead, run the small proxy so your API key never reaches the browser:

```bash
ANTHROPIC_API_KEY=your-key node server/chat-proxy.mjs
# then in .env:  VITE_CHAT_API_URL=http://localhost:8787/api/chat
```
If the proxy is unreachable the app silently falls back to the offline engine.

## Demo tips

- Switch between **Renting / Hosting** in the top bar - the overview changes.
- Show the error state: run `localStorage.setItem("kn_fail","1")` in the console and reload; remove it to recover.
- Try asking KeyBot: *"SUV under 2000"*, *"price of Creta for a week"*, *"rides from Rajpura to Chandigarh"*, *"how much can I earn from my car"*.

## Notes

This is a prototype: json-server has no real authentication (phone-number privacy is enforced in the UI only), login is simulated, and `npm run reset-db` restores the demo data. Seed phone numbers are fake on purpose.
