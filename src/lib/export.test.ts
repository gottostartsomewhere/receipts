import { describe, expect, it } from "vitest";
import { exportRows, ordersCsv } from "./export";
import type { Order } from "./types";

const order = (o: Partial<Order>): Order => ({
  id: Math.random().toString(36),
  store: "swiggy",
  merchant: "Thalappakatti (Swiggy)",
  date: "2026-11-12",
  hour: 21,
  total: 459.58,
  currency: "INR",
  status: "delivered",
  items: [{ name: "Mutton Biryani", qty: 2 }],
  fees: [{ label: "platform fee", amount: 17.58 }, { label: "packing charges", amount: 30 }],
  ...o,
});

describe("exportRows", () => {
  it("splits each order into what was bought and the fees, oldest first", () => {
    const rows = exportRows([order({}), order({ date: "2026-11-02", merchant: "Amazon", store: "amazon_in", hour: undefined, total: 1299, fees: [], items: [{ name: "Water bottle", qty: 1 }] })]);
    expect(rows[0]).toMatchObject({ date: "2026-11-02", time: "", shop: "Amazon", place: "", items: "Water bottle", itemTotal: 1299, fees: 0, total: 1299 });
    expect(rows[1]).toMatchObject({ time: "21:00", shop: "Swiggy", place: "Thalappakatti", items: "2 x Mutton Biryani", itemTotal: 412, fees: 47.58, feeDetails: "platform fee 17.58; packing charges 30" });
  });
});

describe("ordersCsv", () => {
  it("writes a header and one line per order, with commas and quotes escaped", () => {
    const csv = ordersCsv([order({ merchant: 'Hotel "Junior" Kuppanna, Adyar (Swiggy)' })]);
    const [head, line] = csv.replace(/^﻿/, "").trim().split("\r\n");
    expect(head).toBe("Date,Time,App,Restaurant or store,Items,Status,Items total,Fees,Fee details,Total paid,Currency");
    expect(line).toBe('2026-11-12,21:00,Swiggy,"Hotel ""Junior"" Kuppanna, Adyar",2 x Mutton Biryani,delivered,412,47.58,platform fee 17.58; packing charges 30,459.58,INR');
  });

  it("never lets an item name run as a spreadsheet formula", () => {
    const csv = ordersCsv([order({ items: [{ name: "=HYPERLINK(\"x\")", qty: 1 }] })]);
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
  });
});
