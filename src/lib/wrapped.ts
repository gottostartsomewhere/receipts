import { CLOUD_MODELS, firebaseConfigured, WRAP_URL, wrapModel } from "./firebase";
import { checkFacts, wrapPrompt } from "./wrapspec";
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

/** A random id for this install, so the server can limit how many Wrappeds one install asks for. */
async function installId(): Promise<string> {
  const KEY = "install:v1";
  try {
    const area = globalThis.chrome?.storage?.local;
    const got = area ? ((await area.get(KEY))[KEY] as string | undefined) : localStorage.getItem(`receipts:${KEY}`);
    if (got) return got;
    const id = crypto.randomUUID();
    if (area) await area.set({ [KEY]: id });
    else localStorage.setItem(`receipts:${KEY}`, id);
    return id;
  } catch {
    return crypto.randomUUID();
  }
}

/** Through Receipts' own server, which holds the key and accepts only these facts. */
async function viaServer(payload: CloudPayload): Promise<Wrapped> {
  const facts = checkFacts(payload); // the same check the server makes, so a refusal can't surprise anyone
  const sent = JSON.stringify(facts, null, 2);
  await recordCloud({ purpose: "Write your Wrapped", model: "Receipts server, then Gemini", sent });
  const res = await fetch(WRAP_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ install: await installId(), facts }),
    signal: AbortSignal.timeout(90_000),
  });
  if (!res.ok) throw new Error(res.status === 429 ? "Too many Wrappeds today (429). Try again tomorrow, or keep it local." : `The server said ${res.status}`);
  const data = undash(await res.json()) as Omit<Wrapped, "source">;
  return { ...data, cards: (data.cards ?? []).slice(0, 5), source: "in_cloud", model: data.model };
}

/** The one request that reaches the cloud: the rounded facts the person has already seen. */
export async function writeWrapped(payload: CloudPayload): Promise<Wrapped> {
  if (WRAP_URL) return viaServer(payload);
  if (!firebaseConfigured) return localWrapped(payload);
  const sent = JSON.stringify(payload, null, 2);
  const prompt = wrapPrompt(payload);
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
