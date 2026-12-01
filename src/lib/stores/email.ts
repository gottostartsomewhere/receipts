// Receipt emails: every shop, in every country, emails one. This turns one email into one order,
// on the laptop, by plain pattern matching: the shop from the sender, the date from the email,
// and the total and fees from the receipt's own summary block (Subtotal, Shipping, Tax, Total).
// Shipping notices, refunds and statements aren't orders, and are left out.

import { currencyForLocale, detectCurrency } from "../money";
import { shopOf } from "../summary";
import type { Category, Currency, Order } from "../types";
import { feesFromSummary, summaryLines, type SummaryLine } from "./amazon";

export interface ReceiptEmail {
  /** Gmail's id for the conversation. */
  id: string;
  /** The sender's address, e.g. "orders@allbirds.com". */
  from: string;
  /** The sender's name, e.g. "Allbirds". */
  fromName: string;
  subject: string;
  /** ISO date the email was sent. */
  date: string;
  /** The email's text, one line per line. */
  text: string;
}

export type ReceiptKind = "order" | "refund" | "shipping" | "statement" | "other";

/** What kind of email this is, from its subject (and, for a vague subject, its opening). */
export function kindOf(subject: string, text = ""): ReceiptKind {
  const s = subject.toLowerCase();
  if (/refund|return (received|processed|started)|cancel+ed|cancellation|has been cancel/.test(s)) return "refund";
  if (/statement|payment (due|reminder|received|failed)|bill is (ready|due|available)|autopay|invoice is (ready|available)|price (change|increase)/.test(s)) return "statement";
  // "Order confirmed: arriving Friday" is a confirmation, not a shipping notice
  if (/confirm|receipt|thank(s| you) for (your )?(order|purchase)/.test(s)) return "order";
  if (/shipped|on (its|the) way|out for delivery|was delivered|been delivered|has been dispatched|dispatched|tracking|arriving|arrives|ready for pickup|delivery update/.test(s)) return "shipping";
  if (/order|receipt|purchase|confirm|thank(s| you) for|invoice|booking|your .*tickets?|payment to|you paid|you sent/.test(s)) return "order";
  if (/order (number|#|no)|receipt|order summary|order total/i.test(text.slice(0, 1500))) return "order";
  return "other";
}

const NAME_NOISE = /\b(no-?reply|do-?not-?reply|orders?|receipts?|order confirmations?|confirmations?|notifications?|customer (service|care|support)|support|team|store|shop|billing|purchases?|mailer|info|hello)\b/gi;

/** "Allbirds Orders" -> "Allbirds"; "no-reply@uniqlo.com" -> "Uniqlo"; "Amazon.in" -> "Amazon". */
export function merchantName(fromName: string, from: string): string {
  const cleaned = fromName
    .replace(/["<>]/g, "")
    .replace(/\.(com|in|co\.uk|ca|com\.au)\b/gi, "")
    .replace(NAME_NOISE, "")
    .replace(/[|:,.-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (cleaned && !/@/.test(cleaned)) return cleaned;
  const domain = (from.split("@")[1] ?? "").toLowerCase().replace(/^(mail|email|e|em|orders?|shop|store|news|info|reply|notify|notifications?)\./, "");
  const base = domain.split(".")[0] ?? "";
  return base ? base.charAt(0).toUpperCase() + base.slice(1) : "Online order";
}

/** Shop names compare without case, dots or a country ending: "Amazon.in" and "Amazon" are one shop. */
export const sameShop = (name: string) =>
  name
    .toLowerCase()
    .replace(/\.(com|in|co\.uk|ca|com\.au)\b/g, "")
    .replace(/[^a-z0-9]/g, "");

const KNOWN_CATEGORY: [RegExp, Category][] = [
  [/doordash|ubereats|uber eats|grubhub|swiggy|zomato|deliveroo|just ?eat|postmates|seamless/i, "food_delivery"],
  [/instacart|blinkit|zepto|bigbasket|instamart|freshdirect|gopuff/i, "groceries"],
  [/\buber\b|lyft|\bola\b|rapido|airline|airways|expedia|booking\.com|airbnb/i, "travel"],
  [/ticketmaster|eventbrite|bookmyshow|stubhub|seatgeek|fandango|district/i, "entertainment"],
];

const SUBTOTAL = /sub-?total|items? total|item\(s\) subtotal|merchandise total/i;
const STRONG_TOTAL = /grand total|order total|total (paid|charged|amount)|amount (paid|charged)|you paid|total for this order|payment total|charged to/i;
const PLAIN_TOTAL = /^total\b|^total[:\s]*$/i;
const NOT_TOTAL = /before tax|before vat|savings|saved|you save|discount|points|rewards|items? total|sub-?total/i;
const NOT_ITEM = /total|tax|vat|gst|shipping|delivery|postage|fee|charge|discount|saving|saved|coupon|promo|order|payment|paid|card|visa|mastercard|amex|balance|points|credit|refund|\btip\b|gift|price|amount|quantity|each|per\b/i;

/** The receipt's total: the last "Grand total" or "Order total", else the last plain "Total". */
function pickTotal(lines: SummaryLine[]): number {
  let best = -1;
  let bestScore = 0;
  lines.forEach((l, i) => {
    if (l.negative || NOT_TOTAL.test(l.label)) return;
    const score = STRONG_TOTAL.test(l.label) ? 2 : PLAIN_TOTAL.test(l.label) ? 1 : 0;
    if (score > 0 && score >= bestScore) {
      best = i;
      bestScore = score;
    }
  });
  return best;
}

// an order number has a digit in it, so "Order Confirmation" isn't read as one
const ORDER_NO = /(?:order|confirmation|receipt|invoice|booking)\s*(?:number|no\.?|#|id)?\s*[:#]?\s*([A-Z0-9-]*\d[A-Z0-9-]{2,})/i;

const MONEY_ONLY = /^[-−]?\s*(?:[₹$£€]|Rs\.?|USD|INR|GBP|EUR|CAD|AUD|CDN\$|CA\$|A\$)?\s*\d[\d.,]*\s*(?:USD|INR|GBP|EUR|CAD|AUD)?$/i;
const MONEY_AT_END = /\s*(?:[₹$£€]|Rs\.?|CDN\$|CA\$|A\$)\s?\d[\d.,]*\s*(?:USD|INR|GBP|EUR|CAD|AUD)?$/i;
// a product's colour, size or pack line sits between its name and its price
const VARIANT = /\/|\bsize\b|\bcolou?r\b|\bqty\b|quantity|^\d+(\.\d+)?\s*(oz|ml|l|g|kg|lb|ct|pack)\b/i;

/**
 * The things bought, from the lines above the summary: each price, named by the nearest line
 * above it that reads like a product (not a colour or size, a total or a fee).
 */
function itemsFromLines(raw: string[], end: number): { name: string; qty: number }[] {
  const out: { name: string; qty: number }[] = [];
  const used = new Set<number>();
  for (let i = Math.max(0, end - 40); i < end; i++) {
    const line = raw[i];
    let name = "";
    if (MONEY_ONLY.test(line)) {
      for (let j = i - 1; j >= Math.max(0, i - 3); j--) {
        const above = raw[j];
        if (used.has(j) || MONEY_ONLY.test(above) || MONEY_AT_END.test(above)) break;
        if (VARIANT.test(above)) continue;
        name = above;
        used.add(j);
        break;
      }
    } else if (MONEY_AT_END.test(line)) name = line.replace(MONEY_AT_END, "");
    const item = name ? itemOf(name.replace(/[:\s]+$/, "")) : undefined;
    if (item && item.name.length >= 3 && item.name.length <= 90 && !NOT_ITEM.test(item.name) && /[a-z]{3}/i.test(item.name)) out.push(item);
  }
  return out.slice(0, 10);
}

/** "Wool Runners × 2" -> { name: "Wool Runners", qty: 2 }. */
function itemOf(label: string): { name: string; qty: number } {
  const m = /^(.*?)\s*(?:[×x]|qty:?)\s*(\d{1,3})$/i.exec(label);
  return m && m[1].length >= 3 ? { name: m[1].trim(), qty: Number(m[2]) } : { name: label, qty: 1 };
}

/**
 * One receipt email as an order, or null when it isn't one (a shipping notice, a refund, a
 * statement) or has no total to count. `fallback` is the currency to use when nothing on the
 * receipt says which.
 */
export function parseReceipt(e: ReceiptEmail, fallback: Currency = currencyForLocale(globalThis.navigator?.language) ?? "INR"): (Order & { orderNo?: string }) | null {
  if (kindOf(e.subject, e.text) !== "order") return null;
  const raw = e.text.split("\n").map((t) => t.replace(/\s+/g, " ").trim()).filter(Boolean);
  const lines = summaryLines(raw);
  const t = pickTotal(lines);
  if (t < 0 || !(lines[t].amount > 0)) return null;
  // the summary block: from the last subtotal before the total (or a few lines up) to the total,
  // so "Free shipping on orders over $35" further down the email doesn't count
  let start = -1;
  for (let i = t - 1; i >= 0; i--) if (SUBTOTAL.test(lines[i].label)) {
    start = i;
    break;
  }
  if (start < 0) start = Math.max(0, t - 6);
  const block = lines.slice(start, t + 1);
  const { fees, waived } = feesFromSummary(block.map((l) => (l === lines[t] ? { ...l, label: "Grand total" } : l)));
  const app = merchantName(e.fromName, e.from);
  const domain = (e.from.split("@")[1] ?? "").toLowerCase();
  const category = KNOWN_CATEGORY.find(([re]) => re.test(`${app} ${domain}`))?.[1];
  // food apps name the restaurant in the subject: "Your order from Chipotle" -> "Chipotle (DoorDash)"
  const restaurant = category === "food_delivery" ? /\bfrom ([^|:!]{2,60}?)\s*$/i.exec(e.subject)?.[1]?.trim() : undefined;
  const merchant = restaurant && sameShop(restaurant) !== sameShop(app) ? `${restaurant} (${app})` : app;
  // things bought: the priced lines above the summary's first line
  const firstSummaryLabel = block[0]?.label ?? "";
  const rawEnd = firstSummaryLabel ? raw.findIndex((l) => l.startsWith(firstSummaryLabel)) : -1;
  const items = rawEnd > 0 ? itemsFromLines(raw, rawEnd) : [];
  const orderNo = ORDER_NO.exec(e.subject)?.[1] ?? ORDER_NO.exec(raw.slice(0, 40).join("\n"))?.[1];
  return {
    id: `gmail-${e.id}`,
    store: "gmail",
    merchant,
    date: e.date,
    total: Math.round(lines[t].amount * 100) / 100,
    currency: detectCurrency(raw.join("\n"), domain, fallback),
    status: "delivered",
    items: items.length ? items : [{ name: `${restaurant ?? app} order`, qty: 1 }],
    ...(fees.length ? { fees } : {}),
    ...(waived.length ? { waived } : {}),
    ...(category ? { knownCategory: category } : {}),
    ...(orderNo ? { orderNo } : {}),
  };
}

/**
 * A shop read directly and that shop's receipt emails are the same orders. The direct read has
 * more in it (every item, every fee), so it stays and the shop's emails go.
 */
export function dropEmailDuplicates(orders: Order[], directShops: string[]): Order[] {
  const direct = new Set([...directShops, ...orders.filter((o) => o.store !== "gmail").map((o) => shopOf(o.merchant))].map(sameShop));
  return orders.filter((o) => o.store !== "gmail" || !direct.has(sameShop(shopOf(o.merchant))));
}

/**
 * Several emails can be one order (a receipt and an updated receipt). Keeps one per shop and
 * order number, or per shop, day and total when there's no number.
 */
export function dedupeReceipts<T extends Order & { orderNo?: string }>(orders: T[]): T[] {
  const seen = new Set<string>();
  return orders.filter((o) => {
    const key = o.orderNo ? `${sameShop(o.merchant)}|${o.orderNo}` : `${sameShop(o.merchant)}|${o.date}|${o.total}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
