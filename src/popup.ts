// The toolbar popup: a short slip with this month's fees and the last order, so a glance is
// enough. Everything is worked out from the year saved in this browser; nothing is fetched.

import { feeReport } from "./lib/fees";
import { inCurrency, mainCurrency } from "./lib/money";
import { MONTHS, periodOrders } from "./lib/period";
import { loadCheckoutSites, loadYear, saveCheckoutSites } from "./lib/store";
import { AMAZON_SITES } from "./lib/stores/amazon";
import { CATALOG } from "./lib/stores/catalog";
import { captureTab } from "./lib/stores/pages";
import { formatMoney, shopOf } from "./lib/summary";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const IN_EXTENSION = Boolean((globalThis as { chrome?: { runtime?: { id?: string } } }).chrome?.runtime?.id);

function line(dl: HTMLElement, label: string, value: string, strong = false) {
  const row = document.createElement("div");
  if (strong) row.className = "strong";
  const dt = document.createElement("dt");
  dt.textContent = label;
  const dots = document.createElement("span");
  dots.className = "dots";
  const dd = document.createElement("dd");
  dd.textContent = value;
  row.append(dt, dots, dd);
  dl.append(row);
}

async function openApp() {
  const url = IN_EXTENSION ? chrome.runtime.getURL("app.html") : "./app.html";
  if (!IN_EXTENSION) return void (location.href = url);
  const [existing] = await chrome.tabs.query({ url });
  if (existing?.id !== undefined) {
    await chrome.tabs.update(existing.id, { active: true });
    if (existing.windowId !== undefined) await chrome.windows.update(existing.windowId, { focused: true });
  } else await chrome.tabs.create({ url });
  window.close();
}
$("pop-open").addEventListener("click", () => void openApp());

async function render() {
  const saved = await loadYear();
  const lines = $("pop-lines");
  const now = new Date();
  if (!saved?.orders?.length || saved.year !== now.getFullYear()) {
    $("pop-head").textContent = "Nothing read yet";
    $("pop-note").textContent = "Open Receipts to read your shops, or try the demo store.";
    $("pop-note").hidden = false;
    $("pop-open").textContent = "OPEN RECEIPTS";
    return;
  }
  // one currency on the slip, the one most orders were paid in; nothing is added across currencies
  const currency = mainCurrency(saved.orders);
  const m = (n: number) => formatMoney(n, currency);
  const month = { year: saved.year, month: now.getMonth() };
  const orders = periodOrders(inCurrency(saved.orders, currency), month).filter((o) => o.status === "delivered");
  const fees = feeReport(orders, saved.year);
  $("pop-head").textContent = `${MONTHS[month.month]} so far`;
  line(lines, "Fees on top", m(fees.total), true);
  line(lines, "Orders", String(orders.length));
  if (fees.byShop[0]) line(lines, `Most to ${fees.byShop[0].shop}`, m(fees.byShop[0].amount));
  const last = inCurrency(saved.orders, currency).filter((o) => o.status === "delivered").sort((a, b) => b.date.localeCompare(a.date) || (b.hour ?? 0) - (a.hour ?? 0))[0];
  if (last) {
    const paid = (last.fees ?? []).reduce((n, f) => n + Math.max(0, f.amount), 0);
    const d = new Date(`${last.date}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
    line(lines, `Last order, ${d}`, paid > 0 ? `${m(paid)} in fees` : "no fees");
    lines.lastElementChild?.setAttribute("title", shopOf(last.merchant));
  }
  const days = Math.floor((Date.now() - Date.parse(saved.savedAt)) / 86_400_000);
  if (saved.source.kind === "shops" && days >= 7) {
    $("pop-note").textContent = `Last read ${days} days ago. Open Receipts to read the new orders.`;
    $("pop-note").hidden = false;
  } else if (saved.source.kind !== "shops") {
    $("pop-note").textContent = `This is ${saved.source.label.toLowerCase().startsWith("sample") ? "a sample year" : "the demo store"}, not your own orders.`;
    $("pop-note").hidden = false;
  }
}

// On a shop's order page, offer to add it (the button press is the person saying yes).
async function offerAdd() {
  if (!IN_EXTENSION) return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.url || !/^https?:\/\//.test(tab.url)) return;
  const add = $<HTMLButtonElement>("pop-add");
  add.hidden = false;
  add.addEventListener("click", async () => {
    add.disabled = true;
    add.textContent = "Reading this page";
    const ok = await captureTab(tab);
    if (ok) return void openApp();
    add.textContent = "This page doesn't look like an order list";
  });
}

// On any page: show this order's fees now (clicking Receipts is the person's say-so for this one
// page), or turn the slip on for this site from now on (Chrome asks them first).
async function offerCheck() {
  if (!IN_EXTENSION) return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id === undefined || !tab.url || !/^https:\/\//.test(tab.url)) return;
  const tabId = tab.id;
  const url = new URL(tab.url);
  if (url.host === "mail.google.com") return;
  const check = $<HTMLButtonElement>("pop-check");
  check.hidden = false;
  check.addEventListener("click", async () => {
    check.disabled = true;
    try {
      await chrome.scripting.executeScript({ target: { tabId }, func: () => void ((globalThis as { __receiptsAsked?: boolean }).__receiptsAsked = true) });
      await chrome.scripting.executeScript({ target: { tabId }, files: ["checkout.js"] });
      window.close();
    } catch {
      check.textContent = "Chrome doesn't let extensions read this page";
    }
  });

  const origin = `${url.origin}/*`;
  const host = url.hostname.replace(/^www\./, "");
  const sites = await loadCheckoutSites();
  const on = sites.includes(origin) && (await chrome.permissions.contains({ origins: [origin] }));
  const always = $<HTMLButtonElement>("pop-always");
  always.hidden = false;
  always.textContent = on ? `Stop checking fees on ${host}` : `Always check fees on ${host}`;
  always.addEventListener("click", async () => {
    always.disabled = true;
    if (on) {
      await saveCheckoutSites(sites.filter((s) => s !== origin));
      // a site added only for the slip gives its access back; a shop Receipts reads keeps it
      if (!READ_ORIGINS.has(origin)) await chrome.permissions.remove({ origins: [origin] }).catch(() => false);
      always.textContent = `Stopped on ${host}`;
      return;
    }
    // noted first: Chrome's question can close this popup before it answers
    await saveCheckoutSites([...sites, origin]);
    const ok = await chrome.permissions.request({ origins: [origin] });
    always.textContent = ok ? `On: the slip shows at ${host}'s checkout` : `Not turned on`;
  });
}

/** Sites Receipts reads orders from: their access stays when the slip is turned off there. */
const READ_ORIGINS = new Set([
  ...CATALOG.flatMap((c) => c.origins),
  ...AMAZON_SITES.map((s) => `https://${s.host}/*`),
  "https://www.swiggy.com/*",
  "https://mail.google.com/*",
]);

void render();
void offerCheck();
void offerAdd();
