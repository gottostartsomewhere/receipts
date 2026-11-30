import { describe, expect, it } from "vitest";
import { currenciesIn, currencyForLocale, detectCurrency, exactMoney, formatMoney, inCurrency, mainCurrency } from "./money";
import { sampleOrders } from "./sample";
import { parseMoney } from "./stores/parse";
import { summarize, toCloudPayload } from "./summary";
import { normalizeFeeLabel, type Order } from "./types";
import { checkFacts } from "./wrapspec";

const order = (o: Partial<Order>): Order => ({
  id: Math.random().toString(36),
  store: "sample",
  merchant: "Shop",
  date: "2026-03-14",
  total: 100,
  currency: "INR",
  status: "delivered",
  items: [{ name: "Thing", qty: 1 }],
  ...o,
});

describe("money", () => {
  it("writes each currency the way its users do", () => {
    expect(formatMoney(129999, "INR")).toBe("₹1,29,999");
    expect(formatMoney(1299.5, "USD")).toBe("$1,299.50");
    expect(formatMoney(12.5, "GBP")).toBe("£12.50");
    expect(formatMoney(40, "EUR")).toBe("€40");
    expect(exactMoney(17.58, "INR")).toBe("₹17.58");
    expect(exactMoney(4.99, "CAD")).toBe("$4.99");
  });

  it("never adds two currencies together", () => {
    const orders = [
      order({ total: 1000, currency: "INR" }),
      order({ total: 2000, currency: "INR" }),
      order({ total: 50, currency: "USD" }),
    ];
    expect(mainCurrency(orders)).toBe("INR");
    expect(currenciesIn(orders)).toEqual([
      { currency: "INR", orders: 2 },
      { currency: "USD", orders: 1 },
    ]);
    const s = summarize(orders, new Map(), 2026);
    expect(s.currency).toBe("INR");
    expect(s.totalSpend).toBe(3000);
    expect(s.orderCount).toBe(2);
    const us = summarize(orders, new Map(), 2026, "USD");
    expect(us.totalSpend).toBe(50);
    expect(inCurrency(orders, "USD")).toHaveLength(1);
  });

  it("picks the currency most orders were paid in, counting only delivered ones", () => {
    const orders = [order({ currency: "USD", status: "cancelled" }), order({ currency: "USD", status: "cancelled" }), order({ currency: "GBP" })];
    expect(mainCurrency(orders)).toBe("GBP");
    expect(mainCurrency([order({ currency: "EUR", status: "refunded" })])).toBe("EUR");
    expect(mainCurrency([], "USD")).toBe("USD");
  });

  it("works out a page's currency from its signs and its address", () => {
    expect(detectCurrency("Order total ₹459 Item total ₹412")).toBe("INR");
    expect(detectCurrency("Order total $45.10 Subtotal $40.00")).toBe("USD");
    expect(detectCurrency("Total £23.40, delivery £2.99")).toBe("GBP");
    expect(detectCurrency("Gesamt 23,40 € Lieferung 2,99 €")).toBe("EUR");
    expect(detectCurrency("Total CA$45.10 Delivery CA$3.99")).toBe("CAD");
    expect(detectCurrency("Total $45.10 Delivery $3.99", "www.ubereats.com.au")).toBe("AUD");
    expect(detectCurrency("Total $45.10", "www.instacart.ca")).toBe("CAD");
    // no sign at all: the browser's region decides
    expect(detectCurrency("Order 1123 placed 4 March", "", "GBP")).toBe("GBP");
  });

  it("reads the browser's region", () => {
    expect(currencyForLocale("en-US")).toBe("USD");
    expect(currencyForLocale("en-GB")).toBe("GBP");
    expect(currencyForLocale("de-DE")).toBe("EUR");
    expect(currencyForLocale("hi-IN")).toBe("INR");
    expect(currencyForLocale("en")).toBeUndefined();
    expect(currencyForLocale("ja-JP")).toBeUndefined();
  });

  it("reads decimal commas as most of Europe writes them", () => {
    expect(parseMoney("₹1,299.00")).toBe(1299);
    expect(parseMoney("₹1,29,999")).toBe(129999);
    expect(parseMoney("Rs. 450")).toBe(450);
    expect(parseMoney("$12.34")).toBe(12.34);
    expect(parseMoney("12,50 €")).toBe(12.5);
    expect(parseMoney("1.299,00 €")).toBe(1299);
    expect(parseMoney("£1,234.56")).toBe(1234.56);
    expect(parseMoney("no money here")).toBe(0);
  });

  it("lets every supported currency through the Wrapped check", () => {
    for (const currency of ["GBP", "EUR", "CAD", "AUD"] as const) {
      const facts = toCloudPayload(summarize([order({ total: 1234, currency })], new Map(), 2026));
      expect(checkFacts(facts).currency).toBe(currency);
    }
  });
});

describe("US fee names", () => {
  it("puts each app's wording in one bucket", () => {
    expect(normalizeFeeLabel("Fees & Estimated Taxes")).toBe("fees and taxes");
    expect(normalizeFeeLabel("Regulatory Response Fee")).toBe("regulatory response fee");
    expect(normalizeFeeLabel("Expanded Range Fee")).toBe("long distance fee");
    expect(normalizeFeeLabel("Long distance delivery fee")).toBe("long distance fee");
    expect(normalizeFeeLabel("Priority Delivery")).toBe("priority delivery fee");
    expect(normalizeFeeLabel("Heavy item delivery fee")).toBe("heavy item fee");
    expect(normalizeFeeLabel("Checkout Bag Fee")).toBe("bag fee");
    expect(normalizeFeeLabel("CA Driver Benefits Fee")).toBe("driver benefits fee");
    expect(normalizeFeeLabel("Order Processing Fee")).toBe("processing fee");
    expect(normalizeFeeLabel("Small Order Fee")).toBe("small order fee");
    expect(normalizeFeeLabel("Service Fee")).toBe("service fee");
    // the Indian names still land where they did
    expect(normalizeFeeLabel("Packaging charges")).toBe("packing charges");
    expect(normalizeFeeLabel("Internet handling fee")).toBe("convenience fee");
    expect(normalizeFeeLabel("Small cart fee")).toBe("small order fee");
    expect(normalizeFeeLabel("Rain fee")).toBe("surge fee");
  });
});

describe("Seattle sample year", () => {
  const orders = sampleOrders("seattle", 2026);

  it("is all in dollars and has Instacart groceries with their fees", () => {
    expect(orders.every((o) => o.currency === "USD")).toBe(true);
    const instacart = orders.filter((o) => /\(Instacart\)$/.test(o.merchant));
    expect(instacart.length).toBe(34);
    expect(instacart.every((o) => o.fees?.some((f) => f.label === "service fee"))).toBe(true);
  });

  it("has DoorDash's Seattle regulatory response fee on every DoorDash order", () => {
    const dd = orders.filter((o) => /\(DoorDash\)$/.test(o.merchant));
    expect(dd.length).toBeGreaterThan(40);
    expect(dd.every((o) => o.fees?.some((f) => f.label === "regulatory response fee" && f.amount === 4.99))).toBe(true);
  });

  it("rounds every total to the cent", () => {
    for (const o of orders) expect(Number.isInteger(Math.round(o.total * 100))).toBe(true);
  });
});
