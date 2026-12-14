// Helpers for "contact this person" buttons (call, WhatsApp).

/** Keep digits only and make it an Indian international number: "98765 43210" -> "919876543210". */
export function intlPhone(phone = "") {
  const digits = String(phone).replace(/\D/g, "");
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 12 && digits.startsWith("91")) return digits;
  if (digits.length === 11 && digits.startsWith("0")) return `91${digits.slice(1)}`;
  return digits;
}

export function prettyPhone(phone = "") {
  const n = intlPhone(phone);
  return n.length === 12 ? `+91 ${n.slice(2, 7)} ${n.slice(7)}` : phone;
}

export function contactLinks(phone, message = "") {
  const n = intlPhone(phone);
  if (!n) return { tel: "", wa: "" };
  return {
    tel: `tel:+${n}`,
    wa: `https://wa.me/${n}${message ? `?text=${encodeURIComponent(message)}` : ""}`,
  };
}
