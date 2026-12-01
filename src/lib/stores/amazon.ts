// Amazon, in every English-speaking country it sells in. The order list shows only each order's
// total; the fees sit in each order's summary ("Shipping & Handling", "FREE Shipping", a Fresh
// delivery fee, a bag fee). So after the list, Receipts reads each summary and keeps only its
// money lines: never the payment card, the billing name or the address beside it.

import { normalizeFeeLabel, type Currency, type Fee, type Region } from "../types";
import { parseLooseDate, parseMoney } from "./parse";

export type AmazonId = "amazon_in" | "amazon_com" | "amazon_uk" | "amazon_ca" | "amazon_au";

export interface AmazonSite {
  id: AmazonId;
  label: string;
  host: string;
  currency: Currency;
  region: Region;
}

export const AMAZON_SITES: AmazonSite[] = [
  { id: "amazon_in", label: "Amazon.in", host: "www.amazon.in", currency: "INR", region: "IN" },
  { id: "amazon_com", label: "Amazon.com", host: "www.amazon.com", currency: "USD", region: "US" },
  { id: "amazon_uk", label: "Amazon.co.uk", host: "www.amazon.co.uk", currency: "GBP", region: "GB" },
  { id: "amazon_ca", label: "Amazon.ca", host: "www.amazon.ca", currency: "CAD", region: "CA" },
  { id: "amazon_au", label: "Amazon.com.au", host: "www.amazon.com.au", currency: "AUD", region: "AU" },
];

export const amazonSite = (id: string): AmazonSite | undefined => AMAZON_SITES.find((s) => s.id === id);

/**
 * Runs inside an Amazon page (so it must be self-contained). With a URL, it downloads that
 * order's page with the person's sign-in and reads it without showing it; without one, it reads
 * the order page the tab is on, waiting for it to finish drawing. Returns the summary's money
 * lines and the label in front of each, or null when there's no summary to read.
 */
export async function amazonOrderSummary(url: string | null): Promise<string[] | "signin" | null> {
  const MONEY = /(?:₹|\bRs\.?|\bINR|\bUSD|\bGBP|\bEUR|\bCAD|\bCDN|\bAUD|\$|£|€)\s?[-−]?\s?\d|\d\s?€/i;
  const TOTALS = /grand total|order total|total for this order|total of this order/i;
  const pick = (doc: Document): string[] | null => {
    // the smallest block on the page that holds both a subtotal and a grand total
    let best: Element | null = null;
    let bestLen = Infinity;
    for (const el of doc.querySelectorAll("div, section, table, tbody, ul, dl")) {
      const t = el.textContent ?? "";
      if (t.length >= bestLen || t.length > 4000) continue;
      if (!/subtotal/i.test(t) || !TOTALS.test(t)) continue;
      best = el;
      bestLen = t.length;
    }
    if (!best) return null;
    const raw: string[] = [];
    const walker = doc.createTreeWalker(best, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const tag = n.parentElement?.tagName ?? "";
      if (tag === "SCRIPT" || tag === "STYLE" || tag === "NOSCRIPT") continue;
      const t = (n.textContent ?? "").replace(/\s+/g, " ").trim();
      if (t) raw.push(t);
    }
    // Money lines, and the label just before each. Nothing else leaves the page.
    const keep = raw.filter((t, i) => t.length <= 80 && (MONEY.test(t) || (i + 1 < raw.length && MONEY.test(raw[i + 1]))));
    return keep.slice(0, 40);
  };

  if (url) {
    try {
      const res = await fetch(url, { credentials: "include" });
      if (/\/ap\/signin/.test(res.url)) return "signin";
      if (!res.ok) return null;
      return pick(new DOMParser().parseFromString(await res.text(), "text/html"));
    } catch {
      return null;
    }
  }
  if (/\/ap\/signin|\/ax\/claim/.test(location.pathname)) return "signin";
  const deadline = Date.now() + 8_000;
  while (Date.now() < deadline) {
    const lines = pick(document);
    if (lines?.length) return lines;
    await new Promise((r) => setTimeout(r, 300));
  }
  return pick(document);
}

/**
 * Runs inside Amazon's Prime page (self-contained). Returns only the lines about the plan: its
 * price, when it renews, or the offer to join. Nothing else on the page leaves it.
 */
export async function primePageLines(): Promise<string[] | "signin"> {
  if (/\/ap\/signin|\/ax\/claim/.test(location.pathname)) return "signin";
  const MONEY = /(?:₹|\bRs\.?|\bINR|\bUSD|\bGBP|\bCAD|\bCDN|\bAUD|\$|£|€)\s?\d/i;
  const ABOUT_PLAN =
    /renew|next (payment|billing|charge)|member since|end (your )?membership|cancel (your )?membership|manage (your )?membership|join prime|free trial|try prime|become a (prime )?member|\/\s?(year|yr|month|mo)\b|per (year|month)|annual|yearly|monthly/i;
  const deadline = Date.now() + 8_000;
  let lines: string[] = [];
  while (Date.now() < deadline) {
    lines = (document.body?.innerText ?? "")
      .split("\n")
      .map((t) => t.replace(/\s+/g, " ").trim())
      .filter((t) => t.length > 0 && t.length <= 140 && ABOUT_PLAN.test(t) && (MONEY.test(t) || !/\d{4,}/.test(t.replace(/\b20\d\d\b/g, ""))));
    if (lines.some((t) => MONEY.test(t))) break;
    await new Promise((r) => setTimeout(r, 400));
  }
  return lines.slice(0, 20);
}

export interface PrimePage {
  member?: boolean;
  price?: number;
  per?: "year" | "month";
  /** ISO date, when the page says when it renews. */
  renews?: string;
}

const PERIOD_OF = (t: string): "year" | "month" | undefined =>
  /\/\s?(year|yr)\b|per year|annual|yearly|a year/i.test(t) ? "year" : /\/\s?(month|mo)\b|per month|monthly|a month/i.test(t) ? "month" : undefined;

/** What the Prime page says: member or not, the plan's price and period, and the renewal date. */
export function readPrimePage(lines: string[]): PrimePage {
  const out: PrimePage = {};
  const isMember = lines.some((t) => /renews? on|renewal date|next (payment|billing|charge)|member since|end (your )?membership|cancel (your )?membership|manage (your )?membership/i.test(t));
  const isOffer = lines.some((t) => /join prime|start your (free|\d+-day) trial|try prime|become a (prime )?member|sign up for prime/i.test(t));
  if (isMember) out.member = true;
  else if (isOffer) out.member = false;
  // the member's own plan is on the renewal line; otherwise the first priced plan on the page
  const renewal = lines.find((t) => /renew|next (payment|billing|charge)/i.test(t));
  const priced = (renewal && MONEY_IN_LINE.test(renewal) ? renewal : undefined) ?? lines.find((t) => MONEY_IN_LINE.test(t) && PERIOD_OF(t));
  const m = priced ? MONEY_IN_LINE.exec(priced) : null;
  if (priced && m) {
    const price = parseMoney(m[3] ?? m[5]);
    // "renews on 5 March for ₹1,499" has no period; another line pricing the same plan may say it
    const per = PERIOD_OF(priced) ?? lines.map((t) => (t.includes(m[0].replace(/^[-−]\s*/, "")) ? PERIOD_OF(t) : undefined)).find(Boolean);
    if (per) {
      out.price = price;
      out.per = per;
    }
  }
  if (renewal) {
    const d = parseLooseDate(renewal);
    if (d) out.renews = d;
  }
  return out;
}

// ---------- what counts as a fee, worked out on the laptop ----------

const SIGN = String.raw`(?:₹|\bRs\.?|\bINR|\bUSD|\bUS\$|\bGBP|\bEUR|\bCDN\$|\bCA\$|\bCAD|\bC\$|\bAUD|\bAU\$|\bA\$|\$|£|€)`;
const MONEY_IN_LINE = new RegExp(String.raw`([-−]\s*)?${SIGN}\s*([-−]\s*)?(\d[\d.,]*\d|\d)|([-−]\s*)?(\d[\d.,]*\d|\d)\s*€`, "i");

export interface SummaryLine {
  label: string;
  amount: number;
  negative: boolean;
}

/** "Shipping & Handling:" then "$5.99", or both on one line, as label and amount. */
export function summaryLines(lines: string[]): SummaryLine[] {
  const out: SummaryLine[] = [];
  let pending = "";
  for (const raw of lines) {
    const line = raw.replace(/\s+/g, " ").trim();
    const m = MONEY_IN_LINE.exec(line);
    if (!m) {
      pending = /[a-z]/i.test(line) && line.length <= 60 ? line : "";
      continue;
    }
    const before = line
      .slice(0, m.index)
      .replace(/\b(USD|GBP|EUR|CAD|CDN|AUD|INR)\s*$/i, "")
      .replace(/[:\s]+$/, "")
      .trim();
    const label = (before || pending).replace(/[:\s]+$/, "").trim();
    pending = "";
    if (!label) continue;
    out.push({ label, amount: parseMoney(m[3] ?? m[5]), negative: Boolean(m[1] || m[2] || m[4]) });
  }
  return out;
}

const SUBTOTAL = /sub-?total/i;
const GRAND = /grand total|order total|total for this order|total of this order|^total$/i;
const SHIP = /shipping|delivery|postage/i;
const SHIP_CREDIT = /free (shipping|delivery|postage)|(shipping|delivery|postage) (discount|promotion|savings|credit|refund)/i;
const COD = /cash on delivery|pay on delivery|\bcod\b/i;
// Taxes, tips, things bought on purpose (gift wrap, warranties), government deposits, and how
// the order was paid are not fees.
const NOT_FEE =
  /\btax|\bvat\b|\bgst\b|\bhst\b|\bpst\b|\bqst\b|dut(y|ies)|import fees? deposit|\btip\b|gratuity|gift|warranty|protection plan|insurance|recycl|environmental|deposit|refund|payment|points|rewards|total/i;
const FEE = /\bfees?\b|charge|surcharge|handling|packing|packaging/i;

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * The fees in one order summary. Shipping counts only what was left after any free-shipping
 * credit; a promotion that exactly cancels the shipping (as Amazon.in prints it) is one too.
 * `waived` is the delivery the bill printed and took off (or printed as 0: free, amount unknown).
 * `found` is false when the lines aren't an order summary at all.
 */
export function amazonFees(lines: string[]): { found: boolean; fees: Fee[]; waived: Fee[] } {
  return feesFromSummary(summaryLines(lines));
}

/** The same rules on lines already paired up: used for receipt emails from any shop too. */
export function feesFromSummary(summary: SummaryLine[]): { found: boolean; fees: Fee[]; waived: Fee[] } {
  let found = false;
  let shipping = 0;
  let shipCredit = 0;
  let shippingLine = false;
  const promos: number[] = [];
  const fees: Fee[] = [];
  for (const l of summary) {
    if (SUBTOTAL.test(l.label) || GRAND.test(l.label)) {
      found = true;
      continue;
    }
    if (SHIP_CREDIT.test(l.label) || (l.negative && SHIP.test(l.label))) shipCredit += l.amount;
    else if (NOT_FEE.test(l.label)) continue;
    else if (l.negative) promos.push(l.amount);
    else if (COD.test(l.label)) fees.push({ label: "cash on delivery fee", amount: l.amount });
    else if (SHIP.test(l.label)) {
      shipping += l.amount;
      shippingLine = true;
    }
    else if (FEE.test(l.label)) fees.push({ label: normalizeFeeLabel(l.label), amount: l.amount });
  }
  if (shipping > 0 && shipCredit === 0) {
    const i = promos.findIndex((p) => Math.abs(p - shipping) < 0.005);
    if (i >= 0) shipCredit = promos.splice(i, 1)[0];
  }
  const netShipping = round2(shipping - shipCredit);
  if (netShipping > 0) fees.unshift({ label: "delivery fee", amount: netShipping });
  const waived: Fee[] =
    shipCredit > 0
      ? [{ label: "delivery fee", amount: round2(shipping > 0 ? Math.min(shipCredit, shipping) : shipCredit) }]
      : shippingLine && shipping === 0
        ? [{ label: "delivery fee", amount: 0 }]
        : [];
  return { found, fees: fees.filter((f) => f.amount > 0).map((f) => ({ ...f, amount: round2(f.amount) })), waived };
}
