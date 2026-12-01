import { describe, expect, it } from "vitest";
import { levers } from "./levers";
import { activeMonths, defaultPeriod, periodOrders, previousMonth } from "./period";
import type { Order } from "./types";

let n = 0;
const order = (o: Partial<Order>): Order => ({
  id: `o${++n}`,
  store: "sample",
  merchant: "Thalappakatti (Swiggy)",
  date: "2026-11-02",
  total: 400,
  currency: "INR",
  status: "delivered",
  items: [{ name: "biryani", qty: 1 }],
  ...o,
});
const money = (x: number) => `₹${x.toLocaleString("en-IN")}`;

describe("levers", () => {
  it("finds the basket size that avoids a small cart fee, only when the orders show it", () => {
    const orders = [
      order({ merchant: "Blinkit", total: 120 + 25, fees: [{ label: "small cart fee", amount: 25 }] }),
      order({ merchant: "Blinkit", total: 140 + 30, fees: [{ label: "small cart fee", amount: 30 }] }),
      order({ merchant: "Blinkit", total: 320 }),
      order({ merchant: "Blinkit", total: 410 }),
    ];
    const [l] = levers(orders, money);
    expect(l.kind).toBe("small order fee");
    expect(l.amount).toBe(55);
    expect(l.times).toBe(2);
    expect(l.text).toBe(" in small cart fees on 2 Blinkit orders. None of your Blinkit orders over ₹140 had one, so adding a little to a small basket would have skipped it.");
  });

  it("does not claim a size cutoff for a fee that came and went at random", () => {
    const orders = [
      order({ total: 300 + 40, fees: [{ label: "delivery fee", amount: 40 }] }),
      order({ total: 150 }),
      order({ total: 200 }),
      order({ total: 250 }),
      order({ total: 900 }),
    ];
    const [l] = levers(orders, money);
    expect(l.text).toBe(" in delivery fees on 1 Swiggy order. Swiggy One waives most of these.");
  });

  it("says when a late night fee was charged, from the order times", () => {
    const orders = [
      order({ hour: 23, fees: [{ label: "late night fee", amount: 20 }] }),
      order({ hour: 1, fees: [{ label: "late night fee", amount: 15 }] }),
    ];
    expect(levers(orders, money)[0].text).toBe(" in late night fees on 2 Swiggy orders, all placed between 11 pm and 2 am. Ordering a little earlier would have skipped it.");
  });

  it("names the restaurant with the highest packing charges, and lists every order newest first", () => {
    const orders = [
      order({ merchant: "A2B (Swiggy)", date: "2026-11-01", fees: [{ label: "packing charges", amount: 10 }] }),
      order({ merchant: "Thalappakatti (Swiggy)", date: "2026-11-05", fees: [{ label: "packing charges", amount: 30 }] }),
      order({ merchant: "Thalappakatti (Swiggy)", date: "2026-11-09", fees: [{ label: "packing charges", amount: 25 }] }),
    ];
    const [l] = levers(orders, money);
    expect(l.text).toBe(" in packing charges on 3 Swiggy orders. Restaurants set these, and Thalappakatti charged you the most: ₹55 over 2 orders.");
    expect(l.orders.map((o) => o.date)).toEqual(["2026-11-09", "2026-11-05", "2026-11-01"]);
    expect(l.orders[0].place).toBe("Thalappakatti");
  });

  it("is honest that a platform fee has no way around it, and ignores cancelled orders", () => {
    const orders = [
      order({ fees: [{ label: "platform fee", amount: 14.99 }] }),
      order({ status: "cancelled", fees: [{ label: "platform fee", amount: 14.99 }] }),
    ];
    const [l] = levers(orders, money);
    expect(l.times).toBe(1);
    expect(l.text).toContain("even with Swiggy One, so fewer, bigger orders is the only way to pay less.");
  });

  it("knows Amazon's marketplace fee has no way around it, and that Prime waives delivery", () => {
    const orders = [
      order({ merchant: "Amazon", total: 439, fees: [{ label: "delivery fee", amount: 60 }, { label: "marketplace fee", amount: 5 }] }),
      order({ merchant: "Amazon", total: 165, fees: [{ label: "delivery fee", amount: 40 }, { label: "marketplace fee", amount: 5 }] }),
    ];
    const [delivery, market] = levers(orders, money);
    expect(delivery.text).toBe(" in delivery fees on 2 Amazon orders. Prime waives most of these.");
    expect(market.text).toBe(" in marketplace fees on 2 Amazon orders. Amazon charges it on every order, even with Prime, so fewer, bigger orders is the only way to pay less.");
  });

  it("doesn't tell a member to join, and says what their membership didn't cover", () => {
    const orders = [order({ merchant: "Amazon", total: 165, fees: [{ label: "delivery fee", amount: 40 }] })];
    const [l] = levers(orders, money, new Set(["amazon"]));
    expect(l.text).toBe(" in delivery fees on 1 Amazon order that Prime didn't cover. Prime only covers items with the Prime badge, so it's worth looking for it before you buy.");
  });

  it("puts the biggest saving first", () => {
    const orders = [order({ fees: [{ label: "platform fee", amount: 14.99 }, { label: "packing charges", amount: 40 }] })];
    expect(levers(orders, money).map((l) => l.kind)).toEqual(["packing charges", "platform fee"]);
  });
});

describe("period", () => {
  const orders = [order({ date: "2026-03-04" }), order({ date: "2026-11-20" }), order({ date: "2026-11-21", status: "cancelled" }), order({ date: "2025-12-31" })];

  it("lists the months that have orders, and opens on this month if it has any", () => {
    expect(activeMonths(orders, 2026)).toEqual([2, 10]);
    expect(defaultPeriod(orders, 2026, new Date("2026-11-30"))).toEqual({ year: 2026, month: 10 });
    expect(defaultPeriod(orders, 2026, new Date("2026-12-02"))).toEqual({ year: 2026, month: 10 });
    expect(defaultPeriod(orders, 2026, new Date("2026-06-10"))).toEqual({ year: 2026, month: 2 });
  });

  it("picks a month's orders, and knows the month before", () => {
    expect(periodOrders(orders, { year: 2026, month: 10 })).toHaveLength(2);
    expect(periodOrders(orders, { year: 2026 })).toHaveLength(3);
    expect(previousMonth({ year: 2026, month: 10 })).toEqual({ year: 2026, month: 9 });
    expect(previousMonth({ year: 2026, month: 0 })).toBeUndefined();
  });
});
