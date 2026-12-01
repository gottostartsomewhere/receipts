// On a checkout page: a small slip in the corner that says what this order adds in fees, before
// it's paid. It reads the page's own bill, changes when the cart does, and can be closed. It runs
// on any page when the person clicks Receipts there, and on its own only on sites they chose
// (see background.ts). Sends nothing.

import { parseBill, type Bill } from "./lib/checkout";
import { currencyForLocale, detectCurrency, exactMoney, formatMoney } from "./lib/money";
import { shopOf } from "./lib/summary";
import type { Currency, Order } from "./lib/types";

const SHOP_BY_HOST: [RegExp, string][] = [
  [/swiggy\.com$/, "Swiggy"],
  [/blinkit\.com$/, "Blinkit"],
  [/zepto/, "Zepto"],
  [/doordash\.com$/, "DoorDash"],
  [/ubereats\.com$/, "Uber Eats"],
  [/instacart\.com$/, "Instacart"],
];
/** "www.allbirds.com" -> "Allbirds"; "shop.example.co.uk" -> "Example". */
function siteName(host: string): string {
  const parts = host.replace(/^www\./, "").split(".");
  const base = (parts.length > 2 && /^(shop|store|checkout|secure|pay|m)$/.test(parts[0]) ? parts[1] : parts[0]) ?? host;
  return base.charAt(0).toUpperCase() + base.slice(1);
}
const SHOP = document.documentElement.dataset.receiptsShop ?? SHOP_BY_HOST.find(([re]) => re.test(location.hostname))?.[1] ?? siteName(location.hostname);
/** Shop names compare without case, dots or a country ending: "Amazon.in" and "Amazon" match. */
const sameShop = (name: string) =>
  name
    .toLowerCase()
    .replace(/\.(com|in|co\.uk|ca|com\.au)\b/g, "")
    .replace(/[^a-z0-9]/g, "");

const BILL_WORDS = /to pay|grand total|bill (details|summary)|order (total|summary)|amount payable|subtotal|estimated total|total due|due today/i;

/** The bill's text: the smallest block around a "to pay" line that also holds the fee lines. */
function billText(): string | null {
  if (!BILL_WORDS.test(document.body.textContent ?? "")) return null;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!BILL_WORDS.test(n.textContent ?? "")) continue;
    let el = n.parentElement;
    while (el && el !== document.body) {
      const t = el.innerText ?? "";
      if (t.length > 4000) break;
      const money = (t.match(/₹|\$|£|€|\brs\.?\s?\d/gi) ?? []).length;
      if (money >= 3 && /fee|charge|shipping|delivery|postage|service/i.test(t)) return t;
      el = el.parentElement;
    }
  }
  return null;
}

// ---------- the slip, in a shadow root so the shop's styles can't touch it ----------

const host = document.createElement("div");
host.setAttribute("data-receipts", "checkout");
const root = host.attachShadow({ mode: "open" });
root.innerHTML = `<style>
  :host { all: initial; }
  .slip { position: fixed; left: 16px; bottom: 16px; z-index: 2147483000; width: 290px; box-sizing: border-box;
    padding: 14px 16px 22px; background: #fcfcfa; color: #1c1c1a; font: 12px/1.5 "IBM Plex Mono", ui-monospace, Consolas, monospace;
    text-transform: uppercase; box-shadow: 4px 4px 0 rgba(28,28,26,.12);
    -webkit-mask: conic-gradient(from -45deg at bottom, #0000, #000 1deg 89deg, #0000 90deg) bottom / 12px 51% repeat-x, linear-gradient(#000 0 0) top / 100% 51% no-repeat;
    mask: conic-gradient(from -45deg at bottom, #0000, #000 1deg 89deg, #0000 90deg) bottom / 12px 51% repeat-x, linear-gradient(#000 0 0) top / 100% 51% no-repeat;
    animation: print .4s steps(5, end); }
  @keyframes print { from { clip-path: inset(100% 0 0 0); } to { clip-path: inset(0 0 0 0); } }
  @media (prefers-reduced-motion: reduce) { .slip { animation: none; } }
  .head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; padding-bottom: 6px; border-bottom: 1px dotted #a3a39d; }
  .head b { letter-spacing: .22em; }
  .x { all: unset; cursor: pointer; padding: 0 4px; font-size: 16px; line-height: 1; color: #5a5a55; }
  .x:hover, .x:focus-visible { color: #1c1c1a; outline: 2px solid #c8452f; outline-offset: 2px; }
  .row { display: flex; gap: 6px; align-items: baseline; padding: 2px 0; }
  .row .l { color: #5a5a55; }
  .row .d { flex: 1; min-width: 10px; border-bottom: 1px dotted #a3a39d; transform: translateY(-4px); }
  .row.big { margin: 2px 0; font-weight: 700; }
  .row.big .l { color: #1c1c1a; }
  .row.big .v { color: #c8452f; font-size: 15px; }
  .sub { margin: -2px 0 6px; color: #5a5a55; font-size: 11px; }
  .tip { margin-top: 8px; padding: 6px 8px; background: #f2f1ec; font-family: "IBM Plex Sans", system-ui, sans-serif; font-size: 12px; text-transform: none; }
  .year { margin-top: 8px; padding-top: 6px; border-top: 1px dashed #a3a39d; }
</style><div class="slip" role="status" aria-live="polite" hidden></div>`;
const slip = root.querySelector<HTMLElement>(".slip")!;
let closed = false;
let shown = "";
/** The "no bill on this page" note is up; it stays until a bill appears or it's closed. */
let showingNone = false;

function row(label: string, value: string, cls = "") {
  const r = document.createElement("div");
  r.className = `row ${cls}`;
  const l = document.createElement("span");
  l.className = "l";
  l.textContent = label;
  const d = document.createElement("span");
  d.className = "d";
  const v = document.createElement("span");
  v.className = "v";
  v.textContent = value;
  r.append(l, d, v);
  return r;
}

async function yearFees(currency: Currency): Promise<number | undefined> {
  const KEY = "year:v1";
  let saved: { year: number; orders: Order[] } | undefined;
  try {
    const area = globalThis.chrome?.storage?.local;
    saved = area ? ((await area.get(KEY))[KEY] as typeof saved) : JSON.parse(localStorage.getItem(`receipts:${KEY}`) ?? "null") ?? undefined;
  } catch {
    return undefined;
  }
  if (!saved?.orders?.length || saved.year !== new Date().getFullYear()) return undefined;
  const mine = saved.orders.filter((o) => o.status === "delivered" && o.currency === currency && sameShop(shopOf(o.merchant)) === sameShop(SHOP));
  if (!mine.length) return undefined;
  return mine.reduce((n, o) => n + (o.fees ?? []).reduce((m, f) => m + Math.max(0, f.amount), 0), 0);
}

/** The slip's top line: the name, and a close button that hides it for this page. */
function headRow(): HTMLElement {
  const head = document.createElement("div");
  head.className = "head";
  const brand = document.createElement("b");
  brand.textContent = "Receipts";
  const x = document.createElement("button");
  x.className = "x";
  x.textContent = "×";
  x.setAttribute("aria-label", "Close for this page");
  x.addEventListener("click", () => {
    closed = true;
    slip.hidden = true;
  });
  head.append(brand, x);
  return head;
}

/** Clicked on a page with no bill on it (yet): say so, plainly, instead of showing nothing. */
function renderNone() {
  const msg = document.createElement("div");
  msg.className = "tip";
  msg.textContent = "No bill on this page yet. Open the checkout or the order summary, then click Receipts again.";
  slip.replaceChildren(headRow(), msg);
  if (!host.isConnected) document.documentElement.append(host);
  slip.hidden = false;
  showingNone = true;
}

async function render(bill: Bill, currency: Currency) {
  // a bill is exact, so paise and cents are shown as printed (₹17.58, not ₹18)
  const m = (n: number) => exactMoney(n, currency);
  const parts: HTMLElement[] = [headRow(), row("Fees on this order", bill.feeTotal > 0 ? m(bill.feeTotal) : "none", "big")];
  if (bill.toPay && bill.feeTotal > 0) {
    const sub = document.createElement("div");
    sub.className = "sub";
    sub.textContent = `${Math.round((bill.feeTotal / bill.toPay) * 100)}% of the ${m(bill.toPay)} you'd pay`;
    parts.push(sub);
  }
  for (const f of bill.fees) parts.push(row(f.name, m(f.amount)));
  const protection = bill.fees.find((f) => f.label === "order protection");
  if (bill.hint || protection) {
    const tip = document.createElement("div");
    tip.className = "tip";
    tip.textContent = bill.hint
      ? `Add ${m(bill.hint.amount)} more and the ${bill.hint.name} goes away.`
      : `${protection!.name.charAt(0).toUpperCase()}${protection!.name.slice(1)} is usually an add-on you can untick before you pay. That takes ${m(protection!.amount)} off.`;
    parts.push(tip);
  }
  const year = await yearFees(currency);
  if (year !== undefined) {
    const y = row(`${SHOP} fees this year`, formatMoney(Math.round(year), currency));
    y.classList.add("year");
    parts.push(y);
  }
  slip.replaceChildren(...parts);
  slip.hidden = false;
  showingNone = false;
}

/** `asked`: the person just clicked Receipts here, so a page with no bill says so. */
function check(asked = false) {
  if (closed) return;
  const text = billText();
  const bill = text ? parseBill(text) : null;
  if (!bill || (!bill.fees.length && bill.toPay === undefined)) {
    shown = "";
    if (asked) renderNone();
    else if (!showingNone) slip.hidden = true;
    return;
  }
  const key = JSON.stringify(bill);
  if (key === shown) return;
  shown = key;
  if (!host.isConnected) document.documentElement.append(host);
  const fallback: Currency = /\.in$/.test(location.hostname) || SHOP === "Swiggy" || SHOP === "Blinkit" ? "INR" : (currencyForLocale(navigator.language) ?? "USD");
  void render(bill, detectCurrency(text ?? "", location.hostname, fallback));
}

// Clicking Receipts on a page where the slip already runs just checks again; it doesn't add a
// second slip. The click sets __receiptsAsked just before this file runs.
const g = globalThis as unknown as { __receiptsCheckout?: (asked: boolean) => void; __receiptsAsked?: boolean };
const asked = Boolean(g.__receiptsAsked);
g.__receiptsAsked = false;
if (g.__receiptsCheckout) g.__receiptsCheckout(asked);
else {
  g.__receiptsCheckout = (again: boolean) => {
    closed = false;
    shown = "";
    check(again);
  };
  // Shops are single-page apps: watch for the cart changing, at most every half second.
  let timer: ReturnType<typeof setTimeout> | undefined;
  new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(() => check(), 500);
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
  check(asked);
}
