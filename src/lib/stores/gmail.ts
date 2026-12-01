// Gmail receipts: the emails Gmail itself files under Purchases, read in a background tab with
// the person's own sign-in. Gmail's search finds the year's receipts; each one is read as text
// and turned into an order on the laptop (see email.ts). Nothing is sent anywhere, and nothing
// but the orders is kept.

import type { Order } from "../types";
import { dedupeReceipts, kindOf, parseReceipt } from "./email";
import { parseLooseDate } from "./parse";
import { closeTab, NotSignedIn, openBackgroundTab, PageChanged, runInTab } from "./tab";

export interface GmailRow {
  /** Gmail's thread id, in hex (the id its print view takes). */
  thread: string;
  subject: string;
  from: string;
  fromName: string;
  /** As Gmail shows it on hover, e.g. "Tue, Oct 29, 2026, 3:45 PM". */
  date: string;
}

/**
 * Runs inside Gmail (self-contained). Searches, then reads the result rows page by page: the
 * thread, subject, sender and date of each. Stops at the end or at an older year.
 */
export async function gmailSearch(query: string, year: number, maxPages: number): Promise<GmailRow[] | "signin" | "changed"> {
  if (location.host !== "mail.google.com") return "signin";
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const visibleRows = () => [...document.querySelectorAll<HTMLElement>('div[role="main"] tr.zA')].filter((r) => r.offsetParent !== null);
  const noResults = () => [...document.querySelectorAll<HTMLElement>('div[role="main"] td.TC')].some((td) => td.offsetParent !== null);
  const idOf = (row: HTMLElement): string => {
    const legacy = row.querySelector("[data-legacy-thread-id]")?.getAttribute("data-legacy-thread-id");
    if (legacy) return legacy;
    const dec = /(\d{10,})/.exec(row.querySelector("[data-thread-id]")?.getAttribute("data-thread-id") ?? "")?.[1];
    return dec ? BigInt(dec).toString(16) : "";
  };
  // wait for Gmail to finish opening
  for (let i = 0; i < 60 && !document.querySelector('div[role="main"]'); i++) await sleep(500);
  if (!document.querySelector('div[role="main"]')) return "changed";

  const base = `#search/${encodeURIComponent(query)}`;
  const out: GmailRow[] = [];
  let previousFirst = "";
  for (let page = 1; page <= maxPages; page++) {
    location.hash = page === 1 ? base : `${base}/p${page}`;
    // wait for this page's rows (or Gmail saying there are none)
    let rows: HTMLElement[] = [];
    for (let i = 0; i < 40; i++) {
      await sleep(300);
      rows = visibleRows();
      if (rows.length && idOf(rows[0]) !== previousFirst) break;
      if (!rows.length && noResults() && i > 3) break;
    }
    if (!rows.length || idOf(rows[0]) === previousFirst) break;
    previousFirst = idOf(rows[0]);
    let older = 0;
    for (const row of rows) {
      const sender = row.querySelector<HTMLElement>(".yW [email], [email]");
      const date = row.querySelector(".xW span[title], td.xW [title]")?.getAttribute("title") ?? "";
      if (/\b(19|20)\d\d\b/.test(date) && !date.includes(String(year))) older += 1;
      out.push({
        thread: idOf(row),
        subject: row.querySelector(".bog")?.textContent?.trim() ?? "",
        from: sender?.getAttribute("email") ?? "",
        fromName: sender?.getAttribute("name") ?? sender?.textContent?.trim() ?? "",
        date,
      });
    }
    if (older === rows.length) break; // a whole page from an older year: done
  }
  if (!out.length && !noResults()) return "changed";
  return out.filter((r) => r.thread);
}

/**
 * Runs inside Gmail, beside Gmail's own scripts (so it can see the account key the print view
 * needs). Downloads each thread's print view and returns its text, one line per line.
 */
export async function gmailThreadTexts(threads: string[]): Promise<{ thread: string; text: string }[] | "signin" | "nokey"> {
  const globals = (window as unknown as { GLOBALS?: unknown[] }).GLOBALS;
  const ik = typeof globals?.[9] === "string" ? (globals[9] as string) : "";
  if (!ik) return "nokey";
  const account = /\/mail\/u\/(\d+)\//.exec(location.pathname)?.[1] ?? "0";
  const BLOCK = /^(P|DIV|TR|LI|TABLE|TBODY|H[1-6]|BR|SECTION|UL|OL|BLOCKQUOTE|CENTER)$/;
  const textOf = (root: Node): string => {
    let out = "";
    const walk = (n: Node) => {
      if (n.nodeType === Node.TEXT_NODE) out += n.textContent ?? "";
      else if (n.nodeType === Node.ELEMENT_NODE) {
        const tag = (n as Element).tagName;
        if (tag === "SCRIPT" || tag === "STYLE" || tag === "HEAD") return;
        const block = BLOCK.test(tag) || tag === "TD";
        if (block) out += "\n";
        n.childNodes.forEach(walk);
        if (block) out += "\n";
      }
    };
    walk(root);
    return out
      .split("\n")
      .map((l) => l.replace(/\s+/g, " ").trim())
      .filter(Boolean)
      .join("\n");
  };
  const out: { thread: string; text: string }[] = [];
  for (const thread of threads) {
    try {
      const res = await fetch(`/mail/u/${account}/?ik=${encodeURIComponent(ik)}&view=pt&search=all&th=${encodeURIComponent(thread)}`, { credentials: "include" });
      if (/ServiceLogin|accounts\.google\.com/.test(res.url)) return "signin";
      if (!res.ok) continue;
      const doc = new DOMParser().parseFromString(await res.text(), "text/html");
      out.push({ thread, text: textOf(doc.body).slice(0, 40_000) });
      // gently: a person's pace, not a burst
      await new Promise((r) => setTimeout(r, 200));
    } catch {
      /* one thread that won't load is skipped */
    }
  }
  return out;
}

/** Runs inside Gmail (self-contained): opens one thread in the tab and returns its messages' text. */
export async function gmailOpenThread(thread: string): Promise<string | "signin"> {
  if (location.host !== "mail.google.com") return "signin";
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  location.hash = `#all/${thread}`;
  for (let i = 0; i < 30; i++) {
    await sleep(300);
    const bodies = [...document.querySelectorAll<HTMLElement>('div[role="main"] .a3s')].filter((b) => b.offsetParent !== null);
    if (bodies.length) {
      await sleep(300);
      return bodies.map((b) => b.innerText).join("\n").slice(0, 40_000);
    }
  }
  return "";
}

/** Gmail's hover date ("Tue, Oct 29, 2026, 3:45 PM" or "Tue, 29 Oct 2026, 15:45") as an ISO date. */
export function gmailDate(text: string): string | null {
  return parseLooseDate(text.replace(/^[A-Za-z]{3},\s*/, ""));
}

export type GmailProgress = (orders: Order[], note?: string) => void;

/** The year's receipts from Gmail, as orders. Throws NotSignedIn or PageChanged like a shop. */
export async function readGmail(label: string, year: number, onProgress: GmailProgress, signal?: AbortSignal): Promise<Order[]> {
  const range = `after:${year}/01/01 before:${year + 1}/01/01`;
  // open straight on the search, so the inbox itself is never drawn in the tab
  const tabId = await openBackgroundTab(`https://mail.google.com/mail/u/0/#search/${encodeURIComponent(`category:purchases ${range}`)}`);
  try {
    let rows = await runInTab(tabId, gmailSearch, [`category:purchases ${range}`, year, 25]);
    if (rows === "signin") throw new NotSignedIn(label);
    if (rows === "changed") throw new PageChanged(label);
    // inbox categories turned off: a plain search for receipt-like subjects instead
    if (!rows.length) {
      const plain = await runInTab(tabId, gmailSearch, [`subject:(order OR receipt OR invoice OR purchase OR booking OR confirmation) ${range}`, year, 25]);
      rows = Array.isArray(plain) ? plain : [];
    }
    const seen = new Set<string>();
    const wanted = rows.filter((r) => {
      if (seen.has(r.thread)) return false;
      seen.add(r.thread);
      const d = gmailDate(r.date);
      return kindOf(r.subject) !== "shipping" && kindOf(r.subject) !== "refund" && kindOf(r.subject) !== "statement" && (!d || d.startsWith(String(year)));
    });
    onProgress([], `Found ${wanted.length} possible receipts`);

    const orders: (Order & { orderNo?: string })[] = [];
    const byThread = new Map(wanted.map((r) => [r.thread, r]));
    const take = (thread: string, text: string) => {
      const r = byThread.get(thread);
      if (!r || !text) return;
      const o = parseReceipt({ id: thread, from: r.from, fromName: r.fromName, subject: r.subject, date: gmailDate(r.date) ?? `${year}-01-01`, text });
      if (o) orders.push(o);
    };
    let openEach = false;
    for (let i = 0; i < wanted.length && !signal?.aborted; i += 15) {
      const batch = wanted.slice(i, i + 15).map((r) => r.thread);
      if (!openEach) {
        const texts = await runInTab(tabId, gmailThreadTexts, [batch], "MAIN");
        if (texts === "signin") throw new NotSignedIn(label);
        if (texts === "nokey" || !texts?.length) openEach = true;
        else texts.forEach((t) => take(t.thread, t.text));
      }
      if (openEach) {
        // the print view isn't available: open each email in the tab instead (slower)
        for (const thread of batch) {
          if (signal?.aborted) break;
          const text = await runInTab(tabId, gmailOpenThread, [thread]);
          if (text === "signin") throw new NotSignedIn(label);
          take(thread, text);
        }
      }
      onProgress([...dedupeReceipts(orders)], `Reading receipts, ${Math.min(i + 15, wanted.length)} of ${wanted.length}`);
    }
    return dedupeReceipts(orders).map(({ orderNo: _orderNo, ...o }) => o);
  } finally {
    await closeTab(tabId);
  }
}
