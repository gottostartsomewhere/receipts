// Amazon, in every English-speaking country it sells in. The order list shows only each order's
// total; the fees sit in each order's summary ("Shipping & Handling", "FREE Shipping", a Fresh
// delivery fee, a bag fee). So after the list, Receipts reads each summary and keeps only its
// money lines: never the payment card, the billing name or the address beside it.

import { normalizeFeeLabel, type Currency, type Fee, type Region } from "../types";
import { parseMoney } from "./parse";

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
 * `found` is false when the lines aren't an order summary at all.
 */
export function amazonFees(lines: string[]): { found: boolean; fees: Fee[] } {
  let found = false;
  let shipping = 0;
  let shipCredit = 0;
  const promos: number[] = [];
  const fees: Fee[] = [];
  for (const l of summaryLines(lines)) {
    if (SUBTOTAL.test(l.label) || GRAND.test(l.label)) {
      found = true;
      continue;
    }
    if (SHIP_CREDIT.test(l.label) || (l.negative && SHIP.test(l.label))) shipCredit += l.amount;
    else if (NOT_FEE.test(l.label)) continue;
    else if (l.negative) promos.push(l.amount);
    else if (COD.test(l.label)) fees.push({ label: "cash on delivery fee", amount: l.amount });
    else if (SHIP.test(l.label)) shipping += l.amount;
    else if (FEE.test(l.label)) fees.push({ label: normalizeFeeLabel(l.label), amount: l.amount });
  }
  if (shipping > 0 && shipCredit === 0) {
    const i = promos.findIndex((p) => Math.abs(p - shipping) < 0.005);
    if (i >= 0) shipCredit = promos.splice(i, 1)[0];
  }
  const netShipping = round2(shipping - shipCredit);
  if (netShipping > 0) fees.unshift({ label: "delivery fee", amount: netShipping });
  return { found, fees: fees.filter((f) => f.amount > 0).map((f) => ({ ...f, amount: round2(f.amount) })) };
}
