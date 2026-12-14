import Icon from "../../components/Icon";
import { contactLinks, prettyPhone } from "../../utils/contact";

/** Call + WhatsApp buttons. Only render this for people who are on the same confirmed ride. */
export default function ContactButtons({ phone, name = "", showNumber = false }) {
  const { tel, wa } = contactLinks(phone, `Hi ${name.split(" ")[0] || ""}, it's about our Keys Nearby ride.`.replace("Hi ,", "Hi,"));
  if (!tel) return <small className="muted">No number saved</small>;
  return (
    <div className="contact-btns">
      {showNumber && <span className="contact-number">{prettyPhone(phone)}</span>}
      <a className="contact-btn" href={tel} aria-label={`Call ${name}`}>
        <Icon name="phone" size={14} /> Call
      </a>
      <a className="contact-btn" href={wa} target="_blank" rel="noreferrer" aria-label={`WhatsApp ${name}`}>
        <Icon name="message" size={14} /> WhatsApp
      </a>
    </div>
  );
}
