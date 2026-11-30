import { describe, expect, it } from "vitest";
import { isProblem, readNote, reportUrl, shopRead } from "./coverage";
import type { Order } from "./types";

const order = (o: Partial<Order>): Order => ({
  id: Math.random().toString(36),
  store: "swiggy",
  merchant: "Thalappakatti (Swiggy)",
  date: "2026-11-02",
  total: 400,
  currency: "INR",
  status: "delivered",
  items: [],
  ...o,
});

describe("shopRead", () => {
  it("counts the year's delivered orders and how many had fees", () => {
    const r = shopRead("swiggy", "Swiggy", "ok", [
      order({ fees: [{ label: "platform fee", amount: 14.99 }] }),
      order({}),
      order({ status: "cancelled", fees: [{ label: "platform fee", amount: 14.99 }] }),
      order({ date: "2025-12-30", fees: [{ label: "platform fee", amount: 14.99 }] }),
    ], 2026);
    expect(r).toEqual({ id: "swiggy", label: "Swiggy", status: "ok", orders: 2, withFees: 1 });
  });
});

describe("readNote", () => {
  it("says when a shop doesn't print fees, rather than implying none were charged", () => {
    expect(readNote(shopRead("amazon_in", "Amazon.in", "ok", [order({ store: "amazon_in", merchant: "Amazon" })], 2026), 2026)).toBe(
      "Amazon.in's order list doesn't print fees, so none are counted from it.",
    );
  });

  it("explains each problem in plain words, and only problems count as problems", () => {
    expect(readNote(shopRead("blinkit", "Blinkit", "changed"), 2026)).toContain("looked different");
    expect(readNote(shopRead("swiggy", "Swiggy", "signin"), 2026)).toBe("You weren't signed in to Swiggy in Chrome. Sign in there, then read again.");
    expect(isProblem(shopRead("swiggy", "Swiggy", "empty"))).toBe(false);
    expect(isProblem(shopRead("swiggy", "Swiggy", "needs_nano"))).toBe(true);
  });
});

describe("reportUrl", () => {
  it("opens a prefilled issue with the shop and versions, and nothing about orders", () => {
    const url = new URL(reportUrl(shopRead("blinkit", "Blinkit", "changed", [order({ merchant: "Secret Cafe (Blinkit)" })]), "0.2.5", "142", new Date("2026-12-04")));
    expect(url.origin + url.pathname).toBe("https://github.com/gottostartsomewhere/receipts/issues/new");
    expect(url.searchParams.get("title")).toBe("Blinkit couldn't be read (the order page looked different)");
    const body = url.searchParams.get("body")!;
    expect(body).toContain("Receipts version: 0.2.5");
    expect(body).toContain("Chrome: 142");
    expect(body).not.toContain("Secret Cafe");
    expect(body).not.toMatch(/₹|\d{3,}\.\d\d/);
  });
});
