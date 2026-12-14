import { useEffect, useState } from "react";
import { useDemo } from "../hooks/useDemo";
import {
  createOrder,
  demoPay,
  getPaymentConfig,
  isValidUpi,
  luhn,
  openRazorpayCheckout,
  validExpiry,
  verifyPayment,
} from "../services/payments";
import { inr } from "../utils/format";
import Icon from "./Icon";

/**
 * <PaymentModal target={...} onClose onPaid />
 *
 * target = { kind: "ride" | "rental", refId, amount, title, subtitle?, allowCash? }  (null = closed)
 * onPaid(result) -> Promise<boolean>   result = { kind, refId, amount, method, gateway, orderId?, paymentId? }
 *
 * With Razorpay keys on the server this opens the real Razorpay Checkout (UPI first).
 * Without keys it shows a sandbox gateway with the same steps, so everything can be tried.
 */
export default function PaymentModal({ target, onClose, onPaid }) {
  if (!target) return null;
  // key = fresh state every time a different thing is paid for
  return <PaymentSheet key={target.refId} target={target} onClose={onClose} onPaid={onPaid} />;
}

const METHOD_LABEL = { upi: "UPI", card: "Card", netbanking: "Netbanking", wallet: "Wallet", cash: "Cash", online: "Online" };
const UPI_APPS = [
  { name: "Google Pay", handle: "okhdfcbank" },
  { name: "PhonePe", handle: "ybl" },
  { name: "Paytm", handle: "paytm" },
  { name: "BHIM", handle: "upi" },
];
const BANKS = ["State Bank of India", "HDFC Bank", "ICICI Bank", "Axis Bank", "Punjab National Bank", "Kotak Mahindra Bank"];

function PaymentSheet({ target, onClose, onPaid }) {
  const { user } = useDemo();
  const [cfg, setCfg] = useState({ status: "loading" });
  const [method, setMethod] = useState("upi");
  const [phase, setPhase] = useState("choose"); // choose | processing | success
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState(null);

  useEffect(() => {
    let cancelled = false;
    getPaymentConfig()
      .then((d) => !cancelled && setCfg({ status: "ready", ...d }))
      .catch((e) => !cancelled && setCfg({ status: "error", error: e.message }));
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && phase !== "processing" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, onClose]);

  const live = cfg.mode === "razorpay";

  async function pay(chosen, details = {}) {
    setError("");
    setPhase("processing");
    setMessage("Creating a secure order…");
    try {
      const order = await createOrder(target.kind, target.refId);
      let proof;
      if (live) {
        setMessage("Complete the payment in the Razorpay window…");
        proof = await openRazorpayCheckout({ keyId: cfg.keyId, order, user, description: target.title });
      } else {
        setMessage(chosen === "upi" ? "Payment request sent. Approve it in your UPI app…" : "Contacting your bank…");
        proof = await demoPay(order.orderId, chosen, details.vpa);
      }
      setMessage("Verifying payment…");
      const v = await verifyPayment(proof);
      // kind / refId / amount come back from the server (it read them from Razorpay), not from the browser
      const result = {
        kind: v.kind || target.kind,
        refId: v.refId || target.refId,
        amount: v.amount ?? order.amount / 100,
        method: v.method || chosen,
        gateway: v.gateway,
        orderId: v.orderId,
        paymentId: v.paymentId,
      };
      const saved = await onPaid(result);
      setReceipt({ ...result, unsaved: saved === false });
      setPhase("success");
    } catch (err) {
      setPhase("choose");
      if (err.message !== "dismissed") setError(err.message);
    }
  }

  async function payCash() {
    setError("");
    setPhase("processing");
    setMessage("Saving your choice…");
    const result = { kind: target.kind, refId: target.refId, amount: target.amount, method: "cash", gateway: "cash" };
    const saved = await onPaid(result);
    setReceipt({ ...result, unsaved: saved === false });
    setPhase("success");
  }

  const busy = phase === "processing";

  return (
    <div className="modal-backdrop" onMouseDown={busy ? undefined : onClose}>
      <div className="modal pay-modal" role="dialog" aria-modal="true" aria-label="Payment" onMouseDown={(e) => e.stopPropagation()}>
        <header className="pay-head">
          <div>
            <small>You're paying</small>
            <strong>{target.title}</strong>
            {target.subtitle && <span>{target.subtitle}</span>}
          </div>
          <div className="pay-amount">{inr(target.amount)}</div>
          {!busy && (
            <button type="button" className="icon-btn pay-close" onClick={onClose} aria-label="Close payment">
              <Icon name="close" size={18} />
            </button>
          )}
        </header>

        {cfg.status === "loading" && (
          <div className="pay-center"><span className="spinner" /> Connecting to the payment server…</div>
        )}

        {cfg.status === "error" && (
          <div className="pay-body">
            <div className="notice notice-error"><Icon name="alert" size={16} /><span>{cfg.error}</span></div>
            <div className="pay-actions"><button type="button" className="btn btn-ghost" onClick={onClose}>Close</button></div>
          </div>
        )}

        {cfg.status === "ready" && phase === "choose" && (
          <div className="pay-body">
            <div className="pay-mode">
              <Icon name="shield" size={14} />
              {live ? (cfg.testMode ? "Razorpay · test mode" : "Secured by Razorpay") : "Demo mode · no real money moves"}
            </div>

            <div className="pay-methods" role="tablist" aria-label="Payment method">
              {live ? (
                <MethodTile id="online" active={method !== "cash"} icon="wallet" label="Pay online" sub="UPI · Cards · Netbanking" onPick={() => setMethod("upi")} />
              ) : (
                <>
                  <MethodTile id="upi" active={method === "upi"} icon="phone" label="UPI" sub="GPay · PhonePe · Paytm" onPick={setMethod} />
                  <MethodTile id="card" active={method === "card"} icon="wallet" label="Card" sub="Debit / Credit" onPick={setMethod} />
                  <MethodTile id="netbanking" active={method === "netbanking"} icon="shield" label="Netbanking" sub="All major banks" onPick={setMethod} />
                </>
              )}
              {target.allowCash && <MethodTile id="cash" active={method === "cash"} icon="users" label="Cash" sub="Pay the driver" onPick={setMethod} />}
            </div>

            {error && <div className="notice notice-error" role="alert"><Icon name="alert" size={16} /><span>{error}</span></div>}

            {method === "cash" ? (
              <div className="pay-form">
                <p className="muted">
                  You'll hand {inr(target.amount)} to the driver at pickup. Online payment is safer: it's recorded and refundable if the ride is cancelled.
                </p>
                <button type="button" className="btn btn-primary btn-block" onClick={payCash}>Confirm cash payment</button>
              </div>
            ) : live ? (
              <div className="pay-form">
                <p className="muted">A secure Razorpay window opens with UPI first (your UPI app, QR code or UPI ID), then cards, netbanking and wallets.</p>
                {cfg.testMode && (
                  <div className="notice notice-warn"><Icon name="info" size={16} /><span>Razorpay test keys: in the UPI box enter <b>success@razorpay</b> to pass or <b>failure@razorpay</b> to fail. No real money moves.</span></div>
                )}
                <button type="button" className="btn btn-primary btn-block" onClick={() => pay("online")}>Pay {inr(target.amount)}</button>
              </div>
            ) : method === "upi" ? (
              <UpiForm amount={target.amount} onPay={(vpa) => pay("upi", { vpa })} />
            ) : method === "card" ? (
              <CardForm amount={target.amount} onPay={() => pay("card")} defaultName={user?.name} />
            ) : (
              <BankForm amount={target.amount} onPay={() => pay("netbanking")} />
            )}
          </div>
        )}

        {phase === "processing" && (
          <div className="pay-center pay-processing" aria-live="polite">
            <span className="spinner spinner-lg" />
            <strong>{message}</strong>
            <small className="muted">Please don't close this window.</small>
          </div>
        )}

        {phase === "success" && receipt && (
          <div className="pay-success">
            <span className="pay-tick"><Icon name="check" size={30} /></span>
            <h3>{receipt.method === "cash" ? "Cash payment chosen" : "Payment successful"}</h3>
            <p className="muted">
              {receipt.method === "cash"
                ? `Pay ${inr(receipt.amount)} to the driver at pickup.`
                : `${inr(receipt.amount)} paid via ${METHOD_LABEL[receipt.method] || receipt.method}.`}
            </p>
            {receipt.paymentId && <code className="pay-ref">Ref {receipt.paymentId}</code>}
            {receipt.unsaved && (
              <div className="notice notice-warn"><Icon name="info" size={16} /><span>We couldn't save the receipt. Keep the reference above.</span></div>
            )}
            <button type="button" className="btn btn-primary btn-block" onClick={onClose}>Done</button>
          </div>
        )}
      </div>
    </div>
  );
}

function MethodTile({ id, active, icon, label, sub, onPick }) {
  return (
    <button type="button" role="tab" aria-selected={active} className={`pay-method${active ? " on" : ""}`} onClick={() => onPick(id)}>
      <Icon name={icon} size={18} />
      <strong>{label}</strong>
      <small>{sub}</small>
    </button>
  );
}

function UpiForm({ amount, onPay }) {
  const [vpa, setVpa] = useState("");
  const [touched, setTouched] = useState(false);
  const valid = isValidUpi(vpa);

  function pickApp(handle) {
    const name = vpa.split("@")[0];
    setVpa(`${name}@${handle}`);
  }

  return (
    <form className="pay-form" onSubmit={(e) => { e.preventDefault(); setTouched(true); if (valid) onPay(vpa.trim()); }} noValidate>
      <label className="ui-field">
        <span className="pay-label">Your UPI ID</span>
        <input
          className={`ui-control${touched && !valid ? " has-error" : ""}`}
          value={vpa}
          onChange={(e) => setVpa(e.target.value.replace(/\s/g, ""))}
          onBlur={() => setTouched(true)}
          placeholder="yourname@okhdfcbank"
          inputMode="email"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck="false"
          aria-invalid={touched && !valid ? "true" : undefined}
        />
        {touched && !valid && <small className="ui-error" role="alert">Enter a valid UPI ID like name@bank.</small>}
      </label>
      <div className="upi-apps" aria-label="Quick-fill your UPI app's handle">
        {UPI_APPS.map((a) => (
          <button type="button" key={a.name} className="chip chip-soft" onClick={() => pickApp(a.handle)}>{a.name}</button>
        ))}
      </div>
      <button type="submit" className="btn btn-primary btn-block" disabled={!valid}>Pay {inr(amount)}</button>
      <small className="muted center">Test tip: any valid UPI ID works. Use <b>fail@upi</b> to see a declined payment.</small>
    </form>
  );
}

function CardForm({ amount, onPay, defaultName }) {
  const [f, setF] = useState({ number: "", expiry: "", cvv: "", name: defaultName || "" });
  const [touched, setTouched] = useState({});
  const set = (k) => (e) => {
    let v = e.target.value;
    if (k === "number") v = v.replace(/\D/g, "").slice(0, 19).replace(/(.{4})/g, "$1 ").trim();
    if (k === "expiry") {
      v = v.replace(/\D/g, "").slice(0, 4);
      if (v.length > 2) v = `${v.slice(0, 2)}/${v.slice(2)}`;
    }
    if (k === "cvv") v = v.replace(/\D/g, "").slice(0, 4);
    setF((x) => ({ ...x, [k]: v }));
  };
  const blur = (k) => () => setTouched((t) => ({ ...t, [k]: true }));
  const err = {
    number: luhn(f.number) ? "" : "Enter a valid card number.",
    expiry: validExpiry(f.expiry) ? "" : "Use a future date, MM/YY.",
    cvv: /^\d{3,4}$/.test(f.cvv) ? "" : "3 or 4 digits.",
    name: f.name.trim().length >= 2 ? "" : "Enter the name on the card.",
  };
  const valid = !Object.values(err).some(Boolean);

  return (
    <form className="pay-form" onSubmit={(e) => { e.preventDefault(); setTouched({ number: true, expiry: true, cvv: true, name: true }); if (valid) onPay(); }} noValidate>
      <label className="ui-field">
        <span className="pay-label">Card number</span>
        <input className={`ui-control${touched.number && err.number ? " has-error" : ""}`} value={f.number} onChange={set("number")} onBlur={blur("number")} placeholder="4111 1111 1111 1111" inputMode="numeric" autoComplete="cc-number" />
        {touched.number && err.number && <small className="ui-error">{err.number}</small>}
      </label>
      <div className="pay-row">
        <label className="ui-field">
          <span className="pay-label">Expiry</span>
          <input className={`ui-control${touched.expiry && err.expiry ? " has-error" : ""}`} value={f.expiry} onChange={set("expiry")} onBlur={blur("expiry")} placeholder="MM/YY" inputMode="numeric" autoComplete="cc-exp" />
          {touched.expiry && err.expiry && <small className="ui-error">{err.expiry}</small>}
        </label>
        <label className="ui-field">
          <span className="pay-label">CVV</span>
          <input className={`ui-control${touched.cvv && err.cvv ? " has-error" : ""}`} value={f.cvv} onChange={set("cvv")} onBlur={blur("cvv")} placeholder="•••" inputMode="numeric" type="password" autoComplete="cc-csc" />
          {touched.cvv && err.cvv && <small className="ui-error">{err.cvv}</small>}
        </label>
      </div>
      <label className="ui-field">
        <span className="pay-label">Name on card</span>
        <input className={`ui-control${touched.name && err.name ? " has-error" : ""}`} value={f.name} onChange={set("name")} onBlur={blur("name")} autoComplete="cc-name" />
        {touched.name && err.name && <small className="ui-error">{err.name}</small>}
      </label>
      <button type="submit" className="btn btn-primary btn-block" disabled={!valid}>Pay {inr(amount)}</button>
      <small className="muted center">Test card: 4111 1111 1111 1111, any future date, any CVV. Card details stay in this window and are never stored.</small>
    </form>
  );
}

function BankForm({ amount, onPay }) {
  const [bank, setBank] = useState("");
  return (
    <form className="pay-form" onSubmit={(e) => { e.preventDefault(); if (bank) onPay(); }}>
      <div className="bank-grid" role="radiogroup" aria-label="Choose your bank">
        {BANKS.map((b) => (
          <button type="button" key={b} role="radio" aria-checked={bank === b} className={`bank${bank === b ? " on" : ""}`} onClick={() => setBank(b)}>{b}</button>
        ))}
      </div>
      <button type="submit" className="btn btn-primary btn-block" disabled={!bank}>Pay {inr(amount)} via {bank || "bank"}</button>
    </form>
  );
}
