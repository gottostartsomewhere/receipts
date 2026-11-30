// What was actually read from each shop, kept with the saved year, so the statement can say
// plainly where its numbers came from and what couldn't be read.

import type { Order } from "./types";

export type ReadStatus = "ok" | "empty" | "signin" | "changed" | "needs_nano" | "failed";

export interface ShopRead {
  /** Store or catalog id ("swiggy"), or the host for a page added by hand. */
  id: string;
  label: string;
  status: ReadStatus;
  /** Delivered orders from the year. */
  orders: number;
  /** Of those, how many had a fee printed on them. */
  withFees: number;
}

/** Shops whose order lists are known not to print fees, so "no fees" is the shop, not a miss. */
const NO_FEES_ON_LIST = new Set(["amazon_in", "amazon_com", "flipkart"]);

export function shopRead(id: string, label: string, status: ReadStatus, orders: Order[] = [], year?: number): ShopRead {
  const delivered = orders.filter((o) => o.status === "delivered" && (year === undefined || o.date.startsWith(String(year))));
  return { id, label, status, orders: delivered.length, withFees: delivered.filter((o) => (o.fees ?? []).some((f) => f.amount > 0)).length };
}

/** A read that went wrong in a way the person should hear about. "empty" is not a problem. */
export const isProblem = (r: ShopRead) => r.status === "signin" || r.status === "changed" || r.status === "needs_nano" || r.status === "failed";

/** What a shop's read amounted to, in one plain sentence, for its slip. */
export function readNote(r: ShopRead, year: number): string {
  switch (r.status) {
    case "ok":
      if (r.withFees > 0) return `${r.withFees.toLocaleString()} of these orders had fees printed on them.`;
      return NO_FEES_ON_LIST.has(r.id)
        ? `${r.label}'s order list doesn't print fees, so none are counted from it.`
        : `No fees were printed on these orders.`;
    case "empty":
      return `${r.label} had no orders from ${year}.`;
    case "signin":
      return `You weren't signed in to ${r.label} in Chrome. Sign in there, then read again.`;
    case "needs_nano":
      return `${r.label} is read by Gemini Nano, which isn't available on this laptop yet.`;
    case "changed":
      return `${r.label}'s order page looked different from what Receipts knows. That usually means the shop changed it, and Receipts needs an update.`;
    case "failed":
      return `Something went wrong while reading ${r.label}.`;
  }
}

/**
 * A prefilled GitHub issue for a shop that couldn't be read. It carries the shop, what went
 * wrong and the versions; nothing about the person's orders.
 */
export function reportUrl(r: ShopRead, version: string, chrome: string, today = new Date()): string {
  const what: Record<ReadStatus, string> = {
    ok: "read fine",
    empty: "no orders found",
    signin: "said I wasn't signed in",
    changed: "the order page looked different",
    needs_nano: "needs Gemini Nano",
    failed: "something went wrong",
  };
  const body = [
    `Shop: ${r.label}`,
    `What happened: ${what[r.status]}`,
    `Receipts version: ${version}`,
    `Chrome: ${chrome}`,
    `Date: ${today.toISOString().slice(0, 10)}`,
    "",
    "Nothing about my orders is in this report.",
  ].join("\n");
  const q = new URLSearchParams({ title: `${r.label} couldn't be read (${what[r.status]})`, body, labels: "shop-reader" });
  return `https://github.com/gottostartsomewhere/receipts/issues/new?${q}`;
}
