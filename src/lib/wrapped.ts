import { CLOUD_MODELS, firebaseConfigured, wrapModel } from "./firebase";
import { recordCloud } from "./ledger";
import { formatMoney, type CloudPayload } from "./summary";

export interface WrapCard {
  kicker: string;
  headline: string;
  line: string;
}

export interface Wrapped {
  persona: string;
  cards: WrapCard[];
  roast: string;
  comparison: string;
  source: "in_cloud" | "local";
  model?: string;
}

/** Overload and rate-limit errors are worth retrying on the next model; anything else is not. */
function isRetryable(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /\b(429|500|503|504)\b|high demand|overloaded|unavailable|RESOURCE_EXHAUSTED|timed? ?out|abort/i.test(msg);
}

/** Models like long dashes; the cards read better with a comma. Applied to every string. */
export function undash<T>(value: T): T {
  if (typeof value === "string")
    return value
      .replace(/\s*[—–]\s*/g, ", ")
      .replace(/\s*[·•]\s*/g, ", ")
      .replace(/\s*(…|\.{3})\s*(?=\S)/g, ", ")
      .replace(/\s*(…|\.{3})\s*$/g, ".")
      .replace(/!+/g, ".")
      .replace(/,\s*,/g, ",") as T;
  if (Array.isArray(value)) return value.map(undash) as T;
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, undash(v)])) as T;
  return value;
}

/** The one request that reaches the cloud: the rounded facts the person has already seen. */
export async function writeWrapped(payload: CloudPayload): Promise<Wrapped> {
  if (!firebaseConfigured) return localWrapped(payload);
  const sent = JSON.stringify(payload, null, 2);
  const prompt = `Here are the only facts you get about this person's ${payload.year} of online orders:\n${sent}`;
  let lastError: unknown;
  for (const model of CLOUD_MODELS) {
    // Logged before the call: once it is sent, it has left the laptop, whatever the server says.
    await recordCloud({ purpose: "Write your Wrapped", model, sent });
    try {
      const result = await wrapModel(model).generateContent(prompt);
      const data = undash(JSON.parse(result.response.text())) as Omit<Wrapped, "source">;
      return { ...data, cards: (data.cards ?? []).slice(0, 5), source: "in_cloud", model };
    } catch (err) {
      lastError = err;
      console.warn(`Receipts: ${model} failed`, err);
      if (!isRetryable(err)) break;
    }
  }
  throw lastError;
}

/** Used when the person keeps everything local. Plain, but nothing leaves the laptop. */
export function localWrapped(p: CloudPayload): Wrapped {
  const m = (n: number) => formatMoney(n, p.currency);
  return {
    persona: `The ${p.favourite_item} regular`,
    cards: [
      { kicker: "THIS YEAR", headline: m(p.total_spend_rounded), line: `Across ${p.orders} orders.` },
      { kicker: "FAVOURITE", headline: `${p.favourite_item} ×${p.favourite_item_count}`, line: "Ordered more than anything else." },
      { kicker: "TOP CATEGORY", headline: `${p.top_category_percent}%`, line: `of it went on ${p.top_category}.` },
      { kicker: "BUSIEST MONTH", headline: p.busiest_month, line: "More orders than any other month." },
      { kicker: "BIGGEST ORDER", headline: m(p.biggest_order_rounded), line: `The ${p.biggest_order_item}.` },
    ],
    roast: "Made on this laptop. Nothing went to the cloud.",
    comparison: "",
    source: "local",
  };
}
