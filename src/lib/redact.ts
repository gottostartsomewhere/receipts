// Redacted samples: a copy of a shop's order page with every name, address, amount and id
// replaced by a placeholder of the same shape. Someone in another country can send one so a
// reader can be built for their shop, without sending anything personal.
//
//   "Joe's Pizza"   -> "Xxx'x Xxxxx"
//   "$12.99"        -> "$00.00"
//   "Nov 12, 2026"  -> "Nov 00, 0000"
//   "Service Fee"   -> "Service Fee"   (receipt words are kept, so the reader knows what is what)

import type { PageGrab, ShapeNode } from "./stores/pages";

/** Words a receipt uses for its own parts. Everything else on the page is masked. */
const KEEP_WORDS = `
a about account active add added address after again all amount an and any app applied apply are as at
bag bags balance basket before benefit benefits bill billed billing booking by
canceled cancelled cancellation card cart charge charged charges checkout city close completed contact
convenience cost credit credits current customer
dashpass dasher date day days deal delivered delivery delivering details discount discounts distance
done download driver drivers due
each eats edit est estimated expanded express
fee fees fill filter final first for free from fulfilled fuel
get gift grocery groceries
handling has have heavy help here history home hour hours
in included incl invoice is it item items its
last late less list load long
manage member membership method min minimum month months more my
name next night no not now
of off offer on one only or order ordered orders original other our out
packaging packing page paid partial pass past pay payment payments pending per pick pickup placed
platform plus points priority price prices processing promo promotion promotions purchase purchases
qty quantity
range rate rating receipt receipts refund refunded refunds regulatory reorder replaced replacement
response return returned returns review ride rides
sales saved savings search see service services shipped shipping shop show small sort status store
stores subscription subtotal summary surcharge surge
tax taxes the this tip tips to today total totals track trip trips type
upcoming update
via view
was we weight were will with within
year years you your
`;

/** Shops, months and days: not personal, and readers need them to find dates and brands. */
const KEEP_NAMES = `
amazon blinkit bookmyshow doordash dash flipkart grubhub instacart lyft myntra postmates swiggy
target uber ubereats walmart zepto zomato prime
jan feb mar apr may jun jul aug sep sept oct nov dec
january february march april june july august september october november december
mon tue wed thu fri sat sun monday tuesday wednesday thursday friday saturday sunday
am pm usd inr
`;

const KEEP = new Set(`${KEEP_WORDS} ${KEEP_NAMES}`.split(/\s+/).filter(Boolean));

/** Letters become x or X, digits become 0; everything else (punctuation, spacing) stays. */
export function maskWord(word: string): string {
  return word.replace(/\p{L}|\p{N}/gu, (c) => (/\p{N}/u.test(c) ? "0" : /\p{Lu}/u.test(c) ? "X" : "x"));
}

/** A word is kept only if it is entirely letters and on the list; "late-night" is two words. */
function redactWord(word: string): string {
  if (/@/.test(word) && /\./.test(word)) return "[email]";
  return word
    .split(/([._-])/)
    .map((part) => (/^[._-]$/.test(part) || (/^\p{L}+$/u.test(part) && KEEP.has(part.toLowerCase())) ? part : maskWord(part)))
    .join("");
}

/** Masks free text while keeping its shape: line breaks, punctuation, currency signs. */
export function redactText(text: string): string {
  return text.replace(/https?:\/\/\S+|[\p{L}\p{N}@._%+-]+/gu, (w) => (/^https?:\/\//.test(w) ? redactUrl(w) : redactWord(w)));
}

/** Path words that name parts of a web API, not a person. */
const URL_WORDS = new Set(["api", "graphql", "gql", "rest", "dapi", "p", "v1", "v2", "v3", "v4", "web", "consumer", "mobile", "json", "ajax", "rpc", "gateway", "orders", "my", "mye", "myebay"]);

/**
 * Keeps a URL's host and the shape of its path. A path part made of receipt or API words
 * ("orders", "graphql") stays; ids and anything else are masked. Query keys stay; values are
 * masked unless they look like an API operation name ("getConsumerOrdersWithDetails").
 */
export function redactUrl(url: string): string {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return maskWord(url);
  }
  const keepPart = (part: string) =>
    part === "" || isOperation(part) || part.split(/[-_]/).every((p) => p === "" || KEEP.has(p.toLowerCase()) || URL_WORDS.has(p.toLowerCase()));
  const path = u.pathname.split("/").map((part) => (keepPart(part) ? part : maskWord(part))).join("/");
  const query = [...u.searchParams.entries()].map(([k, v]) => `${k}=${isOperation(v) ? v : maskWord(v)}`).join("&");
  return `${u.protocol}//${u.host}${path}${query ? `?${query}` : ""}`;
}

/** camelCase API names like getPastOrdersV1. Letters and a trailing version only, so no personal text. */
function isOperation(v: string): boolean {
  return /^[a-z]+(?:[A-Z][a-z]+)+(?:V\d+)?$/.test(v) && v.length <= 60;
}

/** One indented line per element: tag, classes, test id, link shape and masked text. */
export function redactShape(nodes: ShapeNode[]): string {
  return nodes
    .map((n) => {
      const parts = [n.tag];
      if (n.cls) parts.push(`.${n.cls.trim().split(/\s+/).slice(0, 4).map((c) => maskDigits(c)).join(".")}`);
      if (n.tid) parts.push(`[data-testid=${maskDigits(n.tid)}]`);
      if (n.href) parts.push(`[href=${redactHref(n.href)}]`);
      if (n.label) parts.push(`[aria-label="${redactText(n.label)}"]`);
      if (n.text) parts.push(`"${redactText(n.text)}"`);
      return `${"  ".repeat(Math.min(n.d, 30))}${parts.join(" ")}`;
    })
    .join("\n");
}

function redactHref(href: string): string {
  if (/^https?:\/\//.test(href)) return redactUrl(href);
  if (href.startsWith("/")) return redactUrl(`https://x.invalid${href}`).slice("https://x.invalid".length);
  return maskWord(href);
}

/** Class names and test ids are code, not personal data, but long numbers in them can be ids. */
function maskDigits(s: string): string {
  return s.replace(/\d{4,}/g, (d) => "0".repeat(d.length));
}

/** The whole file a tester saves: what it is, then the page with everything personal masked. */
export function buildSample(page: PageGrab, now = new Date()): string {
  const out = [
    "RECEIPTS: REDACTED PAGE SAMPLE",
    "",
    "Every name, address, amount, date number and order id below has been replaced with a",
    "placeholder of the same shape (letters with x, digits with 0). Only words a receipt uses",
    "for its own parts (subtotal, service fee, delivered...) and shop and month names are kept.",
    "Read it before you send it. Nothing was uploaded: this file only exists on your computer.",
    "",
    `Page: ${redactUrl(page.url)}`,
    `Title: ${redactText(page.title)}`,
    `Saved: ${now.toISOString().slice(0, 10)}`,
  ];
  if (page.requests?.length) out.push("", "== Data the page loaded ==", ...[...new Set(page.requests.map(redactUrl))]);
  out.push("", "== Visible text ==", redactText(page.text));
  if (page.shape?.length) out.push("", "== Page structure ==", redactShape(page.shape));
  return `${out.join("\n")}\n`;
}

export function sampleFileName(page: PageGrab, now = new Date()): string {
  return `receipts-sample-${page.host.replace(/[^a-z0-9.-]/gi, "")}-${now.toISOString().slice(0, 10)}.txt`;
}
