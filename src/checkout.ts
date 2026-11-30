// On a shop's checkout page: a small slip in the corner that says what this order adds in fees,
// before it's paid. It reads the page's own bill, changes when the cart does, and can be closed.
// Runs only on shops the person has let Receipts open (see background.ts). Sends nothing.

import { parseBill, type Bill } from "./lib/checkout";
import { formatMoney, shopOf } from "./lib/summary";
import type { Currency, Order } from "./lib/types";

const SHOP_BY_HOST: [RegExp, string][] = [
  [/swiggy\.com$/, "Swiggy"],
  [/blinkit\.com$/, "Blinkit"],
  [/zepto/, "Zepto"],
  [/doordash\.com$/, "DoorDash"],
  [/ubereats\.com$/, "Uber Eats"],
  [/instacart\.com$/, "Instacart"],
];
const SHOP = document.documentElement.dataset.receiptsShop ?? SHOP_BY_HOST.find(([re]) => re.test(location.hostname))?.[1] ?? location.hostname;

const BILL_WORDS = /to pay|grand total|bill (details|summary)|order total|amount payable/i;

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
      const money = (t.match(/₹|\$|rs\.?\s?\d/gi) ?? []).length;
      if (money >= 3 && /fee|charge/i.test(t)) return t;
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
  const mine = saved.orders.filter((o) => o.status === "delivered" && o.currency === currency && shopOf(o.merchant) === SHOP);
  if (!mine.length) return undefined;
  return mine.reduce((n, o) => n + (o.fees ?? []).reduce((m, f) => m + Math.max(0, f.amount), 0), 0);
}

async function render(bill: Bill, currency: Currency) {
  // a bill is exact, so paise and cents are shown as printed (₹17.58, not ₹18)
  const m = (n: number) =>
    new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", { style: "currency", currency, minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 }).format(n);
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
  const parts: HTMLElement[] = [head, row("Fees on this order", bill.feeTotal > 0 ? m(bill.feeTotal) : "none", "big")];
  if (bill.toPay && bill.feeTotal > 0) {
    const sub = document.createElement("div");
    sub.className = "sub";
    sub.textContent = `${Math.round((bill.feeTotal / bill.toPay) * 100)}% of the ${m(bill.toPay)} you'd pay`;
    parts.push(sub);
  }
  for (const f of bill.fees) parts.push(row(f.name, m(f.amount)));
  if (bill.hint) {
    const tip = document.createElement("div");
    tip.className = "tip";
    tip.textContent = `Add ${m(bill.hint.amount)} more and the ${bill.hint.name} goes away.`;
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
}

function check() {
  if (closed) return;
  const text = billText();
  const bill = text ? parseBill(text) : null;
  if (!bill || (!bill.fees.length && bill.toPay === undefined)) {
    slip.hidden = true;
    shown = "";
    return;
  }
  const key = JSON.stringify(bill);
  if (key === shown) return;
  shown = key;
  if (!host.isConnected) document.documentElement.append(host);
  void render(bill, /\$/.test(text ?? "") && !/₹/.test(text ?? "") ? "USD" : "INR");
}

// Shops are single-page apps: watch for the cart changing, at most every half second.
let timer: ReturnType<typeof setTimeout> | undefined;
new MutationObserver(() => {
  clearTimeout(timer);
  timer = setTimeout(check, 500);
}).observe(document.body, { childList: true, subtree: true, characterData: true });
check();
