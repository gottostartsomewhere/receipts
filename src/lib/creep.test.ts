import { describe, expect, it } from "vitest";
import { feeCreep } from "./creep";
import { sampleOrders } from "./sample";
import type { Order } from "./types";

let n = 0;
const order = (date: string, fees: { label: string; amount: number }[], o: Partial<Order> = {}): Order => ({
  id: `o${++n}`,
  store: "sample",
  merchant: "A2B (Swiggy)",
  date,
  total: 300,
  currency: "INR",
  status: "delivered",
  items: [],
  fees,
  ...o,
});
const platform = (date: string, amount: number) => order(date, [{ label: "platform fee", amount }]);

describe("feeCreep", () => {
  it("finds a flat fee that went up, and what the rise cost", () => {
    const orders = [
      ...["2026-01-05", "2026-01-20", "2026-02-11", "2026-03-02"].map((d) => platform(d, 14.99)),
      ...["2026-03-25", "2026-04-09", "2026-05-14", "2026-06-30", "2026-08-01"].map((d) => platform(d, 17.58)),
    ];
    const [c] = feeCreep(orders);
    expect(c.shop).toBe("Swiggy");
    expect(c.levels.map((l) => [l.amount, l.from, l.orders])).toEqual([
      [14.99, "2026-01-05", 4],
      [17.58, "2026-03-25", 5],
    ]);
    expect(c.extra).toBe(12.95); // 5 orders x 2.59
  });

  it("ignores fees that vary order to order, and one-offs", () => {
    const delivery = [25, 31, 44, 25, 38, 29, 41, 33].map((a, i) => order(`2026-0${1 + (i % 8)}-10`, [{ label: "delivery fee", amount: a }]));
    expect(feeCreep(delivery)).toEqual([]);
    const oneOff = [14.99, 14.99, 14.99, 19.99, 14.99, 14.99, 14.99].map((a, i) => platform(`2026-0${1 + i}-01`, a));
    expect(feeCreep(oneOff)).toEqual([]);
  });

  it("needs enough orders to say anything", () => {
    expect(feeCreep([platform("2026-01-01", 10), platform("2026-02-01", 10), platform("2026-06-01", 12)])).toEqual([]);
  });

  it("finds the real March 2026 rise in the Chennai sample year", () => {
    const [c] = feeCreep(sampleOrders("chennai", 2026));
    expect(c).toMatchObject({ shop: "Swiggy", label: "platform fee" });
    expect(c.levels.map((l) => l.amount)).toEqual([14.99, 17.58]);
    expect(c.levels[1].from >= "2026-03-24").toBe(true);
  });
});
