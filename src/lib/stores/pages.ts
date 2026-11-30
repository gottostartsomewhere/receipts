// Pages the person added by clicking the Receipts icon on a shop's order page. The text is
// kept in chrome.storage.session: memory only, gone when the browser closes, never uploaded.

export interface PageGrab {
  url: string;
  host: string;
  title: string;
  text: string;
  at: number;
  /** The page's elements, for a redacted sample. Raw here, masked only when a sample is made. */
  shape?: ShapeNode[];
  /** Addresses of the data the page loaded (fetch and XHR), for a redacted sample. */
  requests?: string[];
}

/** One element: depth, tag, classes, test id, link, aria label and its own text. */
export interface ShapeNode {
  d: number;
  tag: string;
  cls?: string;
  tid?: string;
  href?: string;
  label?: string;
  text?: string;
}

const KEY = "pages:v1";
const MAX_PAGES = 12;

export async function getPages(): Promise<PageGrab[]> {
  try {
    const got = await chrome.storage.session.get(KEY);
    return (got[KEY] as PageGrab[] | undefined) ?? [];
  } catch {
    return [];
  }
}

export async function addPage(page: PageGrab): Promise<void> {
  const pages = (await getPages()).filter((p) => p.url !== page.url);
  pages.unshift(page);
  await chrome.storage.session.set({ [KEY]: pages.slice(0, MAX_PAGES) });
}

export async function removePage(url: string): Promise<void> {
  const pages = (await getPages()).filter((p) => p.url !== url);
  await chrome.storage.session.set({ [KEY]: pages });
}

export function onPagesChange(fn: () => void) {
  // Absent outside the extension (for example a plain localhost preview).
  globalThis.chrome?.storage?.session?.onChanged.addListener((changes) => {
    if (KEY in changes) fn();
  });
}

/**
 * Reads the tab the person is looking at (Chrome's one-time activeTab access, granted by
 * clicking the toolbar button) and keeps it if it looks like order history. Says whether it did.
 */
export async function captureTab(tab: { id?: number; url?: string }): Promise<boolean> {
  if (tab.id === undefined || !tab.url || !/^https?:\/\//.test(tab.url)) return false;
  try {
    const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: grabPageText });
    const got = res?.result as ReturnType<typeof grabPageText> | undefined;
    if (!got?.text?.trim() || !looksLikeOrders(got.text, tab.url)) return false;
    const host = new URL(tab.url).host.replace(/^www\./, "");
    await addPage({ url: tab.url, host, title: got.title, text: got.text, at: Date.now(), shape: got.shape, requests: got.requests });
    return true;
  } catch {
    // Some pages (the Chrome Web Store, PDFs) cannot be read by any extension.
    return false;
  }
}

/** Only keep pages that look like order history, so a stray click on a news site adds nothing. */
export function looksLikeOrders(text: string, url: string): boolean {
  const t = text.toLowerCase();
  const words = ["order", "delivered", "total", "placed", "invoice", "purchase", "receipt", "shipped", "refund"];
  const hits = words.filter((w) => t.includes(w)).length;
  return hits >= 2 || /order|purchase|history|account/i.test(url);
}

/** Runs inside the shop page at the moment of the click. Self-contained. */
export function grabPageText(): { title: string; text: string; shape: ShapeNode[]; requests: string[] } {
  const root = (document.querySelector("main") as HTMLElement | null) ?? document.body;
  const text = root.innerText.replace(/\n{3,}/g, "\n\n").slice(0, 40_000);

  // The page's structure: enough for a reader to find order rows and receipt links.
  const shape: ShapeNode[] = [];
  const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "SVG", "PATH", "IFRAME", "TEMPLATE", "LINK", "META"]);
  const walk = (el: Element, d: number) => {
    if (shape.length >= 2500 || SKIP.has(el.tagName.toUpperCase())) return;
    const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent ?? "").join(" ").replace(/\s+/g, " ").trim();
    const node: ShapeNode = { d, tag: el.tagName.toLowerCase() };
    const cls = el.getAttribute("class");
    if (cls) node.cls = cls.slice(0, 120);
    const tid = el.getAttribute("data-testid") ?? el.getAttribute("data-test-id") ?? el.getAttribute("data-test");
    if (tid) node.tid = tid.slice(0, 80);
    const href = el.getAttribute("href");
    if (href) node.href = href.slice(0, 200);
    const label = el.getAttribute("aria-label");
    if (label) node.label = label.slice(0, 120);
    if (own) node.text = own.slice(0, 120);
    shape.push(node);
    for (const child of el.children) walk(child, d + 1);
  };
  walk(root, 0);

  // Where the page fetched its data from (the orders list often comes from one JSON call).
  const requests = performance
    .getEntriesByType("resource")
    .filter((e) => ["fetch", "xmlhttprequest"].includes((e as PerformanceResourceTiming).initiatorType))
    .map((e) => e.name.slice(0, 300))
    .slice(-150);

  return { title: document.title, text, shape, requests };
}
