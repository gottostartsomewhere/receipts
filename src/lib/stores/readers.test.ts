import { afterEach, describe, expect, it, vi } from "vitest";
import { swiggyOrders, swiggyRowsToOrders } from "./readers";

// Swiggy's order history answers in pages, newest first. These are shaped like its real
// answers (the fields Receipts reads were checked on a real account), with made-up values.
const swiggyOrder = (id: number, time: string, extra: Record<string, unknown> = {}) => ({
  order_id: id,
  order_time: time,
  order_total: 412,
  restaurant_name: "Thalappakatti",
  order_status: "Delivered",
  order_items: [{ name: "Mutton Biryani", quantity: 1 }],
  convenience_fees_with_tax: 17.58,
  discounted_total_delivery_fee: 0,
  charges: { "Packing Charges": "30.00" },
  ...extra,
});

function answer(pages: unknown[]) {
  let i = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      const body = pages[Math.min(i++, pages.length - 1)];
      return { json: async () => (typeof body === "string" ? JSON.parse(body) : body) } as Response;
    }),
  );
}

afterEach(() => vi.unstubAllGlobals());

describe("swiggyOrders", () => {
  it("pages back through the year and stops at the first older order", async () => {
    answer([
      { statusCode: 0, data: { orders: [swiggyOrder(3, "2026-11-20 21:10:00"), swiggyOrder(2, "2026-06-02 13:00:00")] } },
      { statusCode: 0, data: { orders: [swiggyOrder(1, "2026-01-05 22:45:00", { discounted_total_delivery_fee: 35 }), swiggyOrder(0, "2025-12-30 20:00:00")] } },
    ]);
    const { signedIn, rows, changed } = await swiggyOrders(2026);
    expect(signedIn).toBe(true);
    expect(changed).toBeUndefined();
    expect(rows.map((r) => r.id)).toEqual(["3", "2", "1"]);
    expect(rows[2].fees).toEqual([
      { label: "platform fee", amount: 17.58 },
      { label: "delivery fee", amount: 35 },
      { label: "packing charges", amount: 30 },
    ]);
  });

  it("knows a signed-out answer", async () => {
    answer([{ statusCode: 1, statusMessage: "Not logged in", data: {} }]);
    expect(await swiggyOrders(2026)).toEqual({ signedIn: false, rows: [] });
  });

  it("calls a page it doesn't recognise a change, not an empty year", async () => {
    answer([{ orders: [] }]);
    expect((await swiggyOrders(2026)).changed).toBe(true);
    vi.unstubAllGlobals();
    vi.stubGlobal("fetch", vi.fn(async () => ({ json: async () => JSON.parse("<!doctype html>") }) as unknown as Response));
    expect((await swiggyOrders(2026)).changed).toBe(true);
  });
});

describe("swiggyRowsToOrders", () => {
  it("keeps the hour, the restaurant and the status, and skips a row with no readable time", () => {
    const orders = swiggyRowsToOrders([
      { id: "9", time: "2026-03-14 23:05:00", total: 389, restaurant: "A2B", status: "Delivered", items: [{ name: "Ghee Roast", qty: 1 }], fees: [{ label: "platform fee", amount: 14.99 }] },
      { id: "8", time: "", total: 100, restaurant: "X", status: "Delivered", items: [], fees: [] },
      { id: "7", time: "2026-03-10 12:00:00", total: 0, restaurant: "Y", status: "Cancelled", items: [], fees: [] },
    ]);
    expect(orders).toHaveLength(2);
    expect(orders[0]).toMatchObject({ id: "swiggy-9", merchant: "A2B (Swiggy)", date: "2026-03-14", hour: 23, status: "delivered", knownCategory: "food_delivery" });
    expect(orders[1].status).toBe("cancelled");
  });
});
