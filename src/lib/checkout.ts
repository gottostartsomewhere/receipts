// Reads the bill on a shop's checkout page (the "Bill details" box) from its text, so Receipts
// can say what this order adds in fees before it's paid. Plain pattern matching, no model: it
// runs on every change of the cart and has to be instant.

import { parseMoney } from "./stores/parse";
import { normalizeFeeLabel, type Fee } from "./types";

export interface Bill {
  /** `label` is Receipts' name for the fee; `name` is the shop's own word for it, as printed. */
  fees: (Fee & { name: string })[];
  feeTotal: number;
  itemTotal?: number;
  toPay?: number;
  /** "Add ₹68 to avoid the small cart fee", when the page says so. */
  hint?: { amount: number; fee: string; name: string };
}

// A price in any currency Receipts knows: ₹42, Rs. 42, $4.99, CA$4.99, £2.99, 2,99 €. Letter
// signs need a word boundary, so "Offers 20% off" isn't read as Rs 20.
const SIGN = String.raw`(?:₹|\brs\.?|\binr|\busd|\bus\$|\bcdn\$|\bca\$|\bc\$|\bau\$|\ba\$|\$|£|€|\bgbp|\beur|\bcad|\baud)`;
const MONEY = new RegExp(String.raw`${SIGN}\s?(\d[\d.,]*\d|\d)|(\d[\d.,]*\d|\d)\s?€`, "gi");
const MONEY_START = new RegExp(String.raw`${SIGN}\s?\d|\d[\d.,]*\s?€`, "i");
// a line that's only a price: "$9.00", "USD $409.20" (Shopify), "2,99 €", or "FREE"
const ONLY_MONEY = new RegExp(String.raw`^(?:[-−]?\s*(?:(?:usd|cad|aud|gbp|eur|inr)\s*)?(?:${SIGN}\s?\d[\d.,]*|\d[\d.,]*\s?€)\s*(?:usd|cad|aud|gbp|eur|inr)?\s*|free\s*)+$`, "i");
const IS_FEE =
  /platform|convenience|booking fee|delivery|shipping|postage|packing|packaging|handling|protection|small (cart|order|basket)|cart fee|service|late ?night|surge|rain|busy|peak|long distance|bag fee|bag charge|cancellation|regulatory|expanded range|processing|facility|venue fee|resort fee|cleaning fee|destination fee|ticket fee|order fee|driver benefit|heavy|oversize|priority/i;
const NOT_FEE = /\btax|gst|vat|\btip\b|discount|saving|saved|coupon|offer|item|sub ?total|to pay|grand total|^total|amount|wallet|cashback|donat|dut(y|ies)|import/i;
const ITEM_TOTAL = /^(items?|item) ?total|^sub ?total|^item (cost|price)/i;
const TO_PAY = /^to pay|grand total|^total( amount| payable| due)?\b|amount payable|order total|^bill total|estimated total|due today|payment total/i;

function amounts(line: string): number[] {
  return [...line.matchAll(MONEY)].map((m) => parseMoney(m[1] ?? m[2]));
}

/** Bill rows often come as "label" on one line and "₹42" on the next; this joins them. */
function rows(text: string): string[] {
  const lines = text.split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const next = lines[i + 1] ?? "";
    const onlyMoney = (l: string) => ONLY_MONEY.test(l);
    if (!amounts(line).length && !/free\b/i.test(line) && onlyMoney(next)) {
      // a label, then its amount (or a struck-out amount and the real one)
      let j = i + 1;
      let joined = line;
      while (j < lines.length && onlyMoney(lines[j])) joined += ` ${lines[j++]}`;
      out.push(joined);
      i = j - 1;
    } else out.push(line);
  }
  return out;
}

/** The label part of a bill row: everything before the first amount, without "| 3.4 kms" style notes. */
function labelOf(row: string): string {
  return row.split(MONEY_START)[0].split("|")[0].replace(/[:\s]+$/, "").trim();
}

/** What a row charges: the last amount on it (the first is often the struck-out price), or 0 if FREE. */
function charged(row: string): number | undefined {
  if (/\bfree\b/i.test(row)) return 0;
  const a = amounts(row);
  return a.length ? a[a.length - 1] : undefined;
}

/** Null when the text isn't a bill: no total to pay and no fee line. */
export function parseBill(text: string): Bill | null {
  const fees: Bill["fees"] = [];
  let itemTotal: number | undefined;
  let toPay: number | undefined;
  let hint: Bill["hint"];
  for (const row of rows(text)) {
    const label = labelOf(row);
    const add = new RegExp(String.raw`^add .*?${SIGN}\s?(\d[\d.,]*\d|\d).*\b(avoid|skip|remove|waive|free)\b(.*)$`, "i").exec(row);
    if (add) {
      const name = (add[3] || "small order fee").trim().replace(/^(the|a)\s+/i, "").replace(/[.!\s]+$/, "").toLowerCase();
      hint = { amount: parseMoney(add[1]), fee: normalizeFeeLabel(name), name };
      continue;
    }
    const amount = charged(row);
    if (amount === undefined || !label) continue;
    if (ITEM_TOTAL.test(label)) itemTotal = amount;
    else if (TO_PAY.test(label)) toPay = amount;
    else if (IS_FEE.test(label) && !NOT_FEE.test(label)) {
      if (amount > 0) fees.push({ label: normalizeFeeLabel(label), name: label.toLowerCase(), amount });
    }
  }
  if (toPay === undefined && !fees.length) return null;
  const feeTotal = Math.round(fees.reduce((n, f) => n + f.amount, 0) * 100) / 100;
  return { fees, feeTotal, itemTotal, toPay, hint };
}
