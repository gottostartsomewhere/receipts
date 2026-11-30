// The Wrapped request, written once and used in two places: the extension (which shows the
// person these facts before anything is sent) and the small server function that holds the
// Gemini key. The server accepts nothing but these facts, in these shapes, so the key can't be
// borrowed to ask Gemini anything else. No imports, so the server can copy this file as it is.

export interface WrapFacts {
  year: number;
  currency: "INR" | "USD" | "GBP" | "EUR" | "CAD" | "AUD";
  total_spend_rounded: number;
  orders: number;
  top_category: string;
  top_category_percent: number;
  favourite_item: string;
  favourite_item_count: number;
  busiest_month: string;
  biggest_order_rounded: number;
  biggest_order_item: string;
  late_night_percent?: number;
  fees_rounded?: number;
  fee_share_percent?: number;
}

const CATEGORIES = ["food delivery", "groceries", "snacks", "electronics", "fashion", "books", "home", "beauty", "travel", "entertainment", "stationery", "other", "nothing"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** Item labels: a few plain words. No line breaks, quotes, colons or brackets to smuggle instructions in. */
const LABEL = /^[\p{L}\p{N}][\p{L}\p{N} '&.,-]{0,39}$/u;

export class BadFacts extends Error {}

/** Makes an item label safe to send: plain characters only, at most 40, never empty. */
export function cleanLabel(s: string, fallback = "something"): string {
  const out = s.replace(/[^\p{L}\p{N} '&.,-]+/gu, " ").replace(/\s+/g, " ").trim().replace(/^[^\p{L}\p{N}]+/u, "").slice(0, 40).trim();
  return out || fallback;
}

/**
 * Checks that `input` is exactly a set of Wrapped facts and returns a clean copy. Anything
 * extra, missing, out of range or not rounded the way Receipts rounds it is refused.
 */
export function checkFacts(input: unknown): WrapFacts {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new BadFacts("not an object");
  const o = input as Record<string, unknown>;
  const allowed = new Set([
    "year", "currency", "total_spend_rounded", "orders", "top_category", "top_category_percent", "favourite_item", "favourite_item_count",
    "busiest_month", "biggest_order_rounded", "biggest_order_item", "late_night_percent", "fees_rounded", "fee_share_percent",
  ]);
  for (const k of Object.keys(o)) if (!allowed.has(k)) throw new BadFacts(`unexpected field ${k}`);

  const int = (k: string, min: number, max: number, step = 1): number => {
    const v = o[k];
    if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max || v % step !== 0) throw new BadFacts(`bad ${k}`);
    return v;
  };
  const pct = (k: string, decimals = 0): number => {
    const v = o[k];
    const scale = 10 ** decimals;
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 100 || Math.abs(Math.round(v * scale) - v * scale) > 1e-6) throw new BadFacts(`bad ${k}`);
    return v;
  };
  const oneOf = (k: string, list: string[]): string => {
    const v = o[k];
    if (typeof v !== "string" || !list.includes(v)) throw new BadFacts(`bad ${k}`);
    return v;
  };
  const label = (k: string): string => {
    const v = o[k];
    if (typeof v !== "string" || !LABEL.test(v)) throw new BadFacts(`bad ${k}`);
    return v;
  };

  const currency = oneOf("currency", ["INR", "USD", "GBP", "EUR", "CAD", "AUD"]) as WrapFacts["currency"];
  const money = currency === "INR" ? 100 : 10;
  const feeStep = currency === "INR" ? 10 : 1;
  const facts: WrapFacts = {
    year: int("year", 2020, 2100),
    currency,
    total_spend_rounded: int("total_spend_rounded", 0, 100_000_000, money),
    orders: int("orders", 1, 100_000),
    top_category: oneOf("top_category", CATEGORIES),
    top_category_percent: pct("top_category_percent"),
    favourite_item: label("favourite_item"),
    favourite_item_count: int("favourite_item_count", 0, 100_000),
    busiest_month: oneOf("busiest_month", MONTHS),
    biggest_order_rounded: int("biggest_order_rounded", 0, 100_000_000, money),
    biggest_order_item: label("biggest_order_item"),
  };
  if (o.late_night_percent !== undefined) facts.late_night_percent = pct("late_night_percent");
  if (o.fees_rounded !== undefined) facts.fees_rounded = int("fees_rounded", 0, 10_000_000, feeStep);
  if (o.fee_share_percent !== undefined) facts.fee_share_percent = pct("fee_share_percent", 1);
  return facts;
}

/** The user message: the facts and nothing else. */
export function wrapPrompt(facts: WrapFacts): string {
  return `Here are the only facts you get about this person's ${facts.year} of online orders:\n${JSON.stringify(facts, null, 2)}`;
}

export const WRAP_SYSTEM_PROMPT =
  "You write a funny, warm 'year in shopping' recap, like a music-app Wrapped, from a handful of facts. " +
  "Tease, never shame. No profanity. Keep every line short enough to fit on a phone story card. " +
  "Use the person's currency, with its usual symbol (₹, $, £, €, CA$ or A$). Do not invent numbers that are not in the facts, except for playful comparisons " +
  "(for example what the total could have bought), which must be clearly approximate. " +
  "If the facts include fees_rounded, the roast must say how much went on fees on top of what they bought, and be on their side about it. " +
  "Write plainly, the way a friend texts: everyday words, no em dashes or en dashes, no ellipses, no exclamation marks, no middle dots. " +
  "Use commas or full stops instead.";

/** The answer's shape, for the Gemini API's responseSchema (OpenAPI subset). */
export const WRAP_RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    persona: { type: "STRING", description: "A 2-5 word title for this shopper, e.g. 'The Midnight Biryani Loyalist'." },
    cards: {
      type: "ARRAY",
      description: "Exactly 5 story cards in this order: total, favourite item, top category, busiest month, biggest order.",
      items: {
        type: "OBJECT",
        properties: {
          kicker: { type: "STRING", description: "Tiny uppercase label, 1-3 words." },
          headline: { type: "STRING", description: "The big number or phrase, under 18 characters." },
          line: { type: "STRING", description: "One witty sentence, under 90 characters." },
        },
        required: ["kicker", "headline", "line"],
      },
    },
    roast: { type: "STRING", description: "Two or three sentences of affectionate roast, under 280 characters." },
    comparison: { type: "STRING", description: "What the total spend could have bought instead, under 80 characters." },
  },
  required: ["persona", "cards", "roast", "comparison"],
} as const;
