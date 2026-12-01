import type { Order, Region, StoreId } from "../types";
import { MEMBERSHIPS, membershipKey } from "../memberships";
import { saveMembership } from "../store";
import { AMAZON_SITES, amazonFees, amazonOrderSummary, amazonSite, primePageLines, readPrimePage } from "./amazon";
import { readGmail } from "./gmail";
import { parseDishString, parseLooseDate, parseMoney, parseSqlTime, parseZomatoTime, statusFrom } from "./parse";
import { readPage } from "./anypage";
import { loadOrdersPage, type CatalogShop } from "./catalog";
import type { PageGrab } from "./pages";
import { closeTab, navigateTab, NotSignedIn, openBackgroundTab, PageChanged, runInTab } from "./tab";

export interface StoreInfo {
  id: Exclude<StoreId, "sample" | "web">;
  label: string;
  origins: string[];
  /** "ANY" for a source that works in every country (receipt emails). */
  region: Region | "ANY";
}

export const STORES: StoreInfo[] = [
  // every shop emails a receipt, in every country
  { id: "gmail", label: "Gmail receipts", origins: ["https://mail.google.com/*"], region: "ANY" },
  ...AMAZON_SITES.map((s) => ({ id: s.id, label: s.label, origins: [`https://${s.host}/*`], region: s.region })),
  { id: "swiggy", label: "Swiggy", origins: ["https://www.swiggy.com/*"], region: "IN" },
  // Zomato's website became app-only in 2026 (no sign-in, no order history), so it is not
  // offered. The reader below stays for the day the web history returns.
];

export type ReadProgress = (ordersSoFar: Order[], note?: string) => void;

// ---------- Functions that run inside the store page (must be self-contained) ----------

interface AmazonRow {
  orderNo: string;
  placed: string;
  total: string;
  titles: string[];
  text: string;
  /** The order's own page, where its summary (and its fees) are. */
  details: string;
}

/**
 * Reads the rendered "Your Orders" page. Never reads the "Ship to" / "Deliver to" field.
 * Says "changed" when the page has no order cards and doesn't look like an empty year either,
 * so a redesign at Amazon shows up as a problem instead of as "no orders".
 */
async function amazonPage(): Promise<AmazonRow[] | "signin" | "changed"> {
  if (/\/ap\/signin|\/ax\/claim/.test(location.pathname)) return "signin";
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const deadline = Date.now() + 12_000;
  let cards: Element[] = [];
  while (Date.now() < deadline) {
    cards = [...document.querySelectorAll(".order-card.js-order-card")];
    const withTitles = cards.filter((c) => c.querySelector(".yohtmlc-product-title")).length;
    // Amazon fills item titles in after load; a few order types (services) never have one.
    if (cards.length > 0 && withTitles >= Math.max(1, cards.length - 3)) break;
    if (cards.length === 0 && document.querySelector(".your-orders-content-container") && Date.now() > deadline - 9_000) break;
    await sleep(300);
  }
  await sleep(400);
  cards = [...document.querySelectorAll(".order-card.js-order-card")];
  if (cards.length === 0) {
    const emptyYear =
      document.querySelector(".your-orders-content-container") || /\b0 orders\b|haven't placed any orders|no orders/i.test(document.body.innerText.slice(0, 20_000));
    if (!emptyYear) return "changed";
  }
  return cards.map((card) => {
    const row: AmazonRow = { orderNo: "", placed: "", total: "", titles: [], text: "", details: "" };
    const link = card.querySelector<HTMLAnchorElement>('a[href*="order-details"]') ?? card.querySelector<HTMLAnchorElement>('a[href*="orderID="]');
    if (link?.href.startsWith(location.origin)) row.details = link.href;
    for (const li of card.querySelectorAll(".order-header__header-list-item")) {
      const lines = (li as HTMLElement).innerText.split("\n").map((s) => s.trim()).filter(Boolean);
      const head = (lines[0] ?? "").toUpperCase();
      if (head.startsWith("ORDER PLACED")) row.placed = lines.slice(1).join(" ") || head.replace("ORDER PLACED", "");
      else if (head.startsWith("TOTAL")) row.total = lines.slice(1).join(" ") || head.replace("TOTAL", "");
      else if (head.startsWith("ORDER #")) row.orderNo = head.replace("ORDER #", "").trim() || (lines[1] ?? "");
    }
    row.titles = [...card.querySelectorAll(".yohtmlc-product-title")].map((e) => (e as HTMLElement).innerText.trim()).filter(Boolean);
    if (row.titles.length === 0) {
      row.titles = [...card.querySelectorAll("img[alt]")].map((i) => (i as HTMLImageElement).alt.trim()).filter((a) => a.length > 3);
    }
    // Only the delivery status line, used to spot cancelled or refunded orders.
    row.text = [...card.querySelectorAll(".yohtmlc-shipment-status-primaryText, .delivery-box__primary-text, .a-color-success, .a-color-error")]
      .map((e) => (e as HTMLElement).innerText)
      .join(" ");
    return row;
  });
}

export interface SwiggyRow {
  id: string;
  time: string;
  total: number;
  restaurant: string;
  status: string;
  items: { name: string; qty: number }[];
  fees: { label: string; amount: number }[];
}

/**
 * Pages through Swiggy's order history API from inside swiggy.com. Takes only these fields.
 * `changed` means the answer wasn't the JSON Receipts knows, so Swiggy has changed something.
 */
export async function swiggyOrders(year: number): Promise<{ signedIn: boolean; rows: SwiggyRow[]; changed?: boolean }> {
  const rows: SwiggyRow[] = [];
  let cursor = "";
  for (let page = 0; page < 80; page++) {
    const res = await fetch(`/dapi/order/all?order_id=${encodeURIComponent(cursor)}`, { credentials: "include" });
    let json: any;
    try {
      json = await res.json();
    } catch {
      return { signedIn: true, rows, changed: true };
    }
    if (!json || typeof json !== "object" || !("statusCode" in json || "data" in json)) return { signedIn: true, rows, changed: true };
    const orders: Record<string, unknown>[] = json?.data?.orders ?? [];
    if (json?.statusCode !== 0 && orders.length === 0) return { signedIn: page > 0, rows };
    if (orders.length === 0) break;
    let reachedOlder = false;
    for (const o of orders as any[]) {
      const time = String(o.order_time ?? o.orderTime ?? "");
      const y = Number(time.slice(0, 4));
      if (y && y < year) {
        reachedOlder = true;
        continue;
      }
      if (y && y > year) continue;
      rows.push({
        id: String(o.order_id ?? o.orderId ?? rows.length),
        time,
        total: Number(o.order_total ?? o.net_total ?? o.order_total_with_tip ?? 0),
        restaurant: String(o.restaurant_name ?? o.restaurant?.name ?? "Swiggy"),
        status: String(o.order_status ?? o.status ?? ""),
        items: (o.order_items ?? []).map((it: any) => ({ name: String(it.name ?? ""), qty: Number(it.quantity ?? 1) || 1 })),
        // Swiggy's "convenience fee" is the platform fee shown in the app (with its GST).
        // GST on the food is a tax, and the tip is a choice, so neither counts as a fee.
        fees: [
          { label: "platform fee", amount: Number(o.convenience_fees_with_tax ?? (Number(o.convenience_fees ?? 0) + Number(o.platform_fee_tax ?? 0))) },
          { label: "delivery fee", amount: Number(o.discounted_total_delivery_fee ?? o.charges?.["Total Delivery Fees"] ?? 0) },
          { label: "packing charges", amount: Number(o.charges?.["Packing Charges"] ?? o.restaurant_packing_charges ?? 0) },
          { label: "cancellation fee", amount: Number(o.charges?.["Cancellation Fee"] ?? 0) },
        ].filter((f) => Number.isFinite(f.amount) && f.amount > 0),
      });
    }
    if (reachedOlder) break;
    cursor = String((orders[orders.length - 1] as any).order_id ?? "");
    if (!cursor) break;
    await new Promise((r) => setTimeout(r, 250));
  }
  return { signedIn: true, rows };
}

interface ZomatoRow {
  id: string;
  date: string;
  total: string;
  restaurant: string;
  status: string;
  dishes: string;
}

/** Pages through Zomato's order history from inside zomato.com. Takes only these fields. */
async function zomatoOrders(year: number): Promise<ZomatoRow[]> {
  const rows: ZomatoRow[] = [];
  for (let page = 1; page <= 60; page++) {
    const res = await fetch(`/webroutes/user/orders?page=${page}`, { credentials: "include" });
    const json = await res.json();
    const orders = Object.values(json?.entities?.ORDER ?? {}) as any[];
    const section = json?.sections?.SECTION_USER_ORDER_HISTORY;
    if (orders.length === 0) break;
    let reachedOlder = false;
    for (const o of orders) {
      const date = String(o.orderDate ?? "");
      const y = Number((/\b(20\d\d)\b/.exec(date) ?? [])[1]);
      if (y && y < year) {
        reachedOlder = true;
        continue;
      }
      if (y && y > year) continue;
      rows.push({
        id: String(o.orderId ?? o.id ?? rows.length),
        date,
        total: String(o.totalCost ?? o.total ?? ""),
        restaurant: String(o.resInfo?.name ?? "Zomato"),
        status: String(o.deliveryDetails?.deliveryLabel ?? o.deliveryDetails?.deliveryStatus ?? o.status ?? ""),
        dishes: String(o.dishString ?? ""),
      });
    }
    if (reachedOlder || (section?.totalPages && page >= section.totalPages)) break;
    await new Promise((r) => setTimeout(r, 250));
  }
  return rows;
}

// ---------- Readers (run in the extension) ----------

async function readAmazon(store: StoreInfo, year: number, onProgress: ReadProgress, signal?: AbortSignal): Promise<Order[]> {
  const site = amazonSite(store.id);
  if (!site) throw new Error(`No Amazon site for ${store.id}`);
  const currency = site.currency;
  const base = `https://${site.host}/your-orders/orders?timeFilter=year-${year}`;
  const orders = new Map<string, Order>();
  const details = new Map<string, string>();
  const tabId = await openBackgroundTab(`${base}&startIndex=0`);
  try {
    // 1. The order list: date, total, items and status of every order in the year.
    for (let start = 0; start < 1000; start += 10) {
      if (signal?.aborted) break;
      if (start > 0) await navigateTab(tabId, `${base}&startIndex=${start}`);
      const rows = await runInTab(tabId, amazonPage, []);
      if (rows === "signin") throw new NotSignedIn(store.label);
      if (rows === "changed") {
        if (start === 0) throw new PageChanged(store.label);
        break; // a later page that won't load: keep what was read
      }
      if (!rows || rows.length === 0) break;
      for (const row of rows) {
        const date = parseLooseDate(row.placed);
        if (!date || !date.startsWith(String(year))) continue;
        const id = row.orderNo || `${date}-${orders.size}`;
        const detailsUrl = row.details || (row.orderNo ? `https://${site.host}/gp/your-account/order-details?orderID=${encodeURIComponent(row.orderNo)}` : "");
        if (detailsUrl) details.set(id, detailsUrl);
        orders.set(id, {
          id: `${store.id}-${id}`,
          store: store.id,
          merchant: "Amazon",
          date,
          total: parseMoney(row.total),
          currency,
          status: statusFrom(row.text),
          items: row.titles.map((name) => ({ name, qty: 1 })),
        });
      }
      onProgress([...orders.values()]);
      if (rows.length < 10) break;
    }

    // 2. Each order's summary, for the fees the list doesn't show. Downloading the order's page
    //    from inside the Amazon tab is quick; if Amazon only draws it in the browser, the tab
    //    opens each order instead. If no summary can be read at all, the totals still stand.
    let mode: "fetch" | "page" | undefined;
    let read = 0;
    let missed = 0;
    const list = [...orders.entries()].filter(([, o]) => o.status === "delivered").slice(0, 400);
    for (const [n, [id, order]] of list.entries()) {
      if (signal?.aborted || (read === 0 && missed >= 4)) break;
      const url = details.get(id);
      if (!url) continue;
      let lines: string[] | "signin" | null = null;
      try {
        if (mode !== "page") lines = await runInTab(tabId, amazonOrderSummary, [url]);
        if (lines !== "signin" && !lines?.length && mode !== "fetch") {
          mode = "page";
          await navigateTab(tabId, url);
          lines = await runInTab(tabId, amazonOrderSummary, [null]);
        } else if (lines !== "signin" && lines?.length) mode ??= "fetch";
      } catch (err) {
        // a page that won't load costs that one order's fees, not the orders already read
        console.warn("Receipts: could not read an Amazon order summary", err);
        lines = null;
      }
      if (lines === "signin") break; // signed out partway: keep what was read
      const summary = lines?.length ? amazonFees(lines) : null;
      if (summary?.found) {
        read += 1;
        order.fees = summary.fees;
        if (summary.waived.length) order.waived = summary.waived;
      } else missed += 1;
      onProgress([...orders.values()], `Reading order summaries for fees, ${n + 1} of ${list.length}`);
      if (mode === "fetch") await new Promise((r) => setTimeout(r, 200));
    }

    // 3. The Prime page: member or not, the plan's price and when it renews. Only those lines
    //    are kept, and anything the person typed in Receipts wins over them.
    if (!signal?.aborted && orders.size > 0) {
      try {
        await navigateTab(tabId, `https://${site.host}/gp/primecentral`);
        const lines = await runInTab(tabId, primePageLines, []);
        if (lines && lines !== "signin") {
          const page = readPrimePage(lines);
          const prime = MEMBERSHIPS.find((m) => m.name === "Prime")!;
          if (page.member !== undefined || page.price !== undefined) {
            await saveMembership(membershipKey(prime, currency), {
              ...(page.member !== undefined ? { has: page.member, hasFrom: "page" as const } : {}),
              ...(page.price !== undefined ? { price: page.price, per: page.per, priceFrom: "page" as const } : {}),
              ...(page.renews ? { renews: page.renews } : {}),
            });
          }
        }
      } catch (err) {
        console.warn("Receipts: could not read the Prime page", err);
      }
    }
  } finally {
    await closeTab(tabId);
  }
  return [...orders.values()];
}

/** Swiggy's rows as orders. A row without a readable time is skipped rather than guessed. */
export function swiggyRowsToOrders(rows: SwiggyRow[]): Order[] {
  const orders: Order[] = [];
  for (const r of rows) {
    const t = parseSqlTime(r.time);
    if (!t) continue;
    orders.push({
      id: `swiggy-${r.id}`,
      store: "swiggy",
      merchant: `${r.restaurant} (Swiggy)`,
      date: t.date,
      hour: t.hour,
      total: r.total,
      currency: "INR",
      status: statusFrom(r.status),
      items: r.items.filter((i) => i.name),
      fees: r.fees,
      knownCategory: "food_delivery",
    });
  }
  return orders;
}

async function readSwiggy(store: StoreInfo, year: number, onProgress: ReadProgress): Promise<Order[]> {
  const tabId = await openBackgroundTab("https://www.swiggy.com/dapi/order/all?order_id=");
  try {
    const { signedIn, rows, changed } = await runInTab(tabId, swiggyOrders, [year]);
    if (changed && rows.length === 0) throw new PageChanged(store.label);
    if (!signedIn) throw new NotSignedIn(store.label);
    const orders = swiggyRowsToOrders(rows);
    onProgress(orders);
    return orders;
  } finally {
    await closeTab(tabId);
  }
}

async function readZomato(_store: StoreInfo, year: number, onProgress: ReadProgress): Promise<Order[]> {
  const tabId = await openBackgroundTab("https://www.zomato.com/webroutes/user/orders?page=1");
  try {
    const rows = await runInTab(tabId, zomatoOrders, [year]);
    const orders: Order[] = [];
    for (const r of rows ?? []) {
      const t = parseZomatoTime(r.date);
      if (!t) continue;
      orders.push({
        id: `zomato-${r.id}`,
        store: "zomato",
        merchant: `${r.restaurant} (Zomato)`,
        date: t.date,
        hour: t.hour,
        total: parseMoney(r.total),
        currency: "INR",
        status: statusFrom(r.status),
        items: parseDishString(r.dishes),
        knownCategory: "food_delivery",
      });
    }
    onProgress(orders);
    return orders;
  } finally {
    await closeTab(tabId);
  }
}

/**
 * Catalog shops: open the order page with the person's sign-in, load the year, close the tab,
 * then Gemini Nano reads the text on the laptop (see anypage.ts). Throws NotSignedIn if the
 * shop shows a login page.
 */
export async function readCatalogShop(
  shop: CatalogShop,
  year: number,
  onOrder: (o: Order) => void,
  signal?: AbortSignal,
): Promise<Order[]> {
  const tabId = await openBackgroundTab(shop.ordersUrl);
  let grab: Awaited<ReturnType<typeof loadOrdersPage>>;
  let url = shop.ordersUrl;
  try {
    grab = await runInTab(tabId, loadOrdersPage, [year, 30_000]);
    url = (await chrome.tabs.get(tabId)).url ?? url;
  } finally {
    await closeTab(tabId);
  }
  if (!grab || grab.status === "signin") throw new NotSignedIn(shop.label);
  if (grab.status === "empty") return [];
  const page: PageGrab = { url, host: new URL(url).host.replace(/^www\./, ""), title: grab.title, text: grab.text, at: Date.now() };
  return readPage(page, year, onOrder, signal, {
    shopName: shop.label,
    merchantFromPage: shop.merchantFromPage,
    category: shop.category,
    genericItem: shop.genericItem,
  });
}

export function readStore(store: StoreInfo, year: number, onProgress: ReadProgress, signal?: AbortSignal): Promise<Order[]> {
  if (store.id === "gmail") return readGmail(store.label, year, onProgress, signal);
  if (store.id === "swiggy") return readSwiggy(store, year, onProgress);
  if (store.id === "zomato") return readZomato(store, year, onProgress);
  return readAmazon(store, year, onProgress, signal);
}
