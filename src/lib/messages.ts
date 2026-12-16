import { date, money } from "./format";
const hi = (name: string) => `Hello ${name.split(" ")[0]},`;
export function reminder(d: {
  customer: string;
  business: string;
  outstanding: number;
  currency: string;
  due: string | null;
  overdue: boolean;
  what?: string | null;
}) {
  const a = money(d.outstanding, d.currency);
  return `${hi(d.customer)} ${d.overdue ? `this is a gentle reminder that your balance of ${a}${d.what ? ` for ${d.what}` : ""} was due on ${date(d.due)}.` : `this is a reminder of your balance of ${a}${d.what ? ` for ${d.what}` : ""}${d.due ? `, due on ${date(d.due)}` : ""}.`} Please let me know when you can pay. If you have already paid, kindly send me the receipt. Thank you. ${d.business}`;
}
export function reengage(d: { customer: string; business: string; last: string | null; item?: string | null }) {
  return `${hi(d.customer)} it has been a while since your last order${d.last ? ` in ${new Date(`${d.last}T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" })}` : ""}. I hope you are doing well.${d.item ? ` Did you enjoy the ${d.item.toLowerCase()}?` : ""} I would be happy to help if you need anything. ${d.business}`;
}
export function thankYou(d: { customer: string; business: string; item?: string | null }) {
  return `${hi(d.customer)} thank you for buying from us${d.item ? `. I hope the ${d.item.toLowerCase()} is serving you well` : ""}. If anything is not right, please tell me. ${d.business}`;
}
/** Nigerian numbers written 080… become 23480… for WhatsApp links. */
export function whatsappNumber(phone: string | null, currency = "NGN") {
  if (!phone) return null;
  const d = phone.replace(/[^\d+]/g, "");
  const n = d.startsWith("+") ? d.slice(1) : d.startsWith("0") && currency === "NGN" ? `234${d.slice(1)}` : d;
  return /^\d{10,15}$/.test(n) ? n : null;
}
