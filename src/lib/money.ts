// Money in more than one currency. Every order keeps the currency its shop printed, and
// nothing here ever adds two currencies together: a year is shown in one currency at a time.

import type { Currency, Order } from "./types";

export const CURRENCIES: readonly Currency[] = ["INR", "USD", "GBP", "EUR", "CAD", "AUD"];

/** Each currency is written the way people who use it write it: ₹1,29,999, $1,299.99, £12.50. */
const LOCALE: Record<Currency, string> = {
  INR: "en-IN",
  USD: "en-US",
  GBP: "en-GB",
  EUR: "en-IE",
  CAD: "en-CA",
  AUD: "en-AU",
};

export const CURRENCY_NAMES: Record<Currency, string> = {
  INR: "rupees",
  USD: "US dollars",
  GBP: "pounds",
  EUR: "euros",
  CAD: "Canadian dollars",
  AUD: "Australian dollars",
};

export function isCurrency(x: unknown): x is Currency {
  return typeof x === "string" && (CURRENCIES as readonly string[]).includes(x);
}

/** Totals and round figures: rupees whole, other currencies with cents when there are any. */
export function formatMoney(amount: number, currency: Currency): string {
  const cents = currency !== "INR" && !Number.isInteger(amount) ? 2 : 0;
  return new Intl.NumberFormat(LOCALE[currency], {
    style: "currency",
    currency,
    minimumFractionDigits: cents,
    maximumFractionDigits: cents,
  }).format(amount);
}

/** Money as printed on a bill: paise and cents kept when there are any (₹17.58, ₹200, $4.99). */
export function exactMoney(amount: number, currency: Currency): string {
  return new Intl.NumberFormat(LOCALE[currency], {
    style: "currency",
    currency,
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

/** How far totals are rounded before they may leave the laptop (₹100 or 10 of anything else). */
export function moneyStep(currency: Currency): number {
  return currency === "INR" ? 100 : 10;
}

/** Fees are smaller, so they're rounded less (₹10 or 1 of anything else). */
export function feeStep(currency: Currency): number {
  return currency === "INR" ? 10 : 1;
}

/** Currencies in these orders, the one with the most delivered orders first. */
export function currenciesIn(orders: Order[]): { currency: Currency; orders: number }[] {
  const counts = new Map<Currency, number>();
  for (const o of orders) if (o.status === "delivered") counts.set(o.currency, (counts.get(o.currency) ?? 0) + 1);
  // a year of only cancelled orders still has a currency
  if (counts.size === 0) for (const o of orders) counts.set(o.currency, 0);
  return [...counts.entries()].map(([currency, n]) => ({ currency, orders: n })).sort((a, b) => b.orders - a.orders);
}

/** The currency a year is shown in by default: the one most orders were paid in. */
export function mainCurrency(orders: Order[], fallback: Currency = "INR"): Currency {
  return currenciesIn(orders)[0]?.currency ?? fallback;
}

export function inCurrency(orders: Order[], currency: Currency): Order[] {
  return orders.filter((o) => o.currency === currency);
}

const EURO_REGIONS = new Set(["AT", "BE", "CY", "DE", "EE", "ES", "FI", "FR", "GR", "HR", "IE", "IT", "LT", "LU", "LV", "MT", "NL", "PT", "SI", "SK"]);

/** "en-GB" -> GBP, "de-DE" -> EUR. Undefined when the locale names no region we know. */
export function currencyForLocale(locale: string | undefined): Currency | undefined {
  const region = /[-_]([A-Za-z]{2})\b/.exec(locale ?? "")?.[1]?.toUpperCase();
  if (!region) return undefined;
  if (region === "IN") return "INR";
  if (region === "US") return "USD";
  if (region === "GB" || region === "UK") return "GBP";
  if (region === "CA") return "CAD";
  if (region === "AU") return "AUD";
  if (EURO_REGIONS.has(region)) return "EUR";
  return undefined;
}

/**
 * Which currency a page is priced in, by counting the signs on it. A plain "$" is US dollars
 * unless the shop's own address says Canada or Australia. Ties go to the fallback.
 */
export function detectCurrency(text: string, host = "", fallback: Currency = "INR"): Currency {
  const count = (re: RegExp) => (text.match(re) ?? []).length;
  const cad = count(/\bC\$|\bCA\$|\bCAD\b/g);
  const aud = count(/\bA\$|\bAU\$|\bAUD\b/g);
  const dollars = count(/\$/g) - count(/\bC\$|\bCA\$|\bA\$|\bAU\$/g) + count(/\bUSD\b/g);
  const counts: [Currency, number][] = [
    ["INR", count(/₹|\bRs\.?|\bINR\b/g)],
    ["GBP", count(/£|\bGBP\b/g)],
    ["EUR", count(/€|\bEUR\b/g)],
    ["CAD", cad],
    ["AUD", aud],
    ["USD", dollars],
  ];
  const best = Math.max(...counts.map(([, n]) => n));
  if (best === 0) return fallback;
  const top = counts.filter(([, n]) => n === best).map(([c]) => c);
  if (top.includes(fallback)) return fallback;
  if (top[0] === "USD") {
    if (/\.ca$/i.test(host)) return "CAD";
    if (/\.au$/i.test(host)) return "AUD";
  }
  return top[0];
}
