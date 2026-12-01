import { describe, expect, it } from "vitest";
import { feeReport } from "./fees";
import { breakEvens, MEMBERSHIPS, membershipKey, memberVerdict } from "./memberships";
import { sampleOrders } from "./sample";
import { readPrimePage } from "./stores/amazon";
import type { Order } from "./types";

let n = 0;
const order = (o: Partial<Order>): Order => ({
  id: `o${++n}`,
  store: "sample",
  merchant: "Amazon",
  date: "2026-05-02",
  total: 300,
  currency: "INR",
  status: "delivered",
  items: [{ name: "Notebook", qty: 1 }],
  ...o,
});
const prime = MEMBERSHIPS.find((m) => m.name === "Prime")!;

describe("membership break-even", () => {
  const report = feeReport(
    [
      order({ merchant: "A (Swiggy)", date: "2026-02-01", fees: [{ label: "delivery fee", amount: 40 }, { label: "platform fee", amount: 14.99 }] }),
      order({ merchant: "B (Swiggy)", date: "2026-06-01", fees: [{ label: "delivery fee", amount: 30 }, { label: "surge fee", amount: 20 }] }),
      order({ merchant: "C (Zomato)", date: "2026-07-01", fees: [{ label: "platform fee", amount: 12.5 }] }),
    ],
    2026,
  );

  it("counts only the fees a membership waives, and scales to a full year", () => {
    const [swiggy] = breakEvens(report, 6);
    expect(swiggy).toEqual({ shop: "Swiggy", name: "Swiggy One", paid: 90, perYear: 180, times: 3 });
  });

  it("leaves out apps with nothing a membership would waive", () => {
    expect(breakEvens(report, 6).map((b) => b.shop)).not.toContain("Zomato");
  });

  it("tracks fees by month", () => {
    expect(report.byMonth[1]).toBeCloseTo(54.99);
    expect(report.byMonth[5]).toBe(50);
  });
});

describe("membership verdicts", () => {
  it("counts only free delivery on orders that wouldn't have shipped free anyway, where the rule is known", () => {
    const orders = [
      // under ₹499: only free because of Prime
      ...Array.from({ length: 30 }, () => order({ total: 305, fees: [{ label: "marketplace fee", amount: 5 }], waived: [{ label: "delivery fee", amount: 40 }] })),
      // ₹499 and over: would have shipped free anyway
      ...Array.from({ length: 10 }, () => order({ total: 905, fees: [{ label: "marketplace fee", amount: 5 }], waived: [{ label: "delivery fee", amount: 40 }] })),
    ];
    const v = memberVerdict(orders, prime, { has: true, price: 1499, per: "year" }, 12);
    expect(v).toMatchObject({ freeOrders: 40, waived: 1600, credited: 1200, thresholdKnown: true, otherFees: 200, perYear: 1200, yearlyPrice: 1499, verdict: "doesnt" });
  });

  it("says it pays when the credited saving beats the price, at the year's pace", () => {
    const orders = Array.from({ length: 20 }, () => order({ total: 200, waived: [{ label: "delivery fee", amount: 40 }] }));
    // 20 x ₹40 = ₹800 in 6 months: ₹1,600 a year against ₹1,499
    expect(memberVerdict(orders, prime, { has: true, price: 1499, per: "year" }, 6).verdict).toBe("pays");
  });

  it("is careful where the free-shipping minimum isn't published", () => {
    const us = (total: number) => order({ currency: "USD", total, waived: [{ label: "delivery fee", amount: 5.99 }] });
    const many = memberVerdict(Array.from({ length: 30 }, () => us(60)), prime, { has: true, price: 14.99, per: "month" }, 12);
    expect(many).toMatchObject({ thresholdKnown: false, yearlyPrice: 179.88, perYear: 180, verdict: "likely" });
    const few = memberVerdict(Array.from({ length: 5 }, () => us(60)), prime, { has: true, price: 139, per: "year" }, 12);
    expect(few.verdict).toBe("doesnt");
  });

  it("waits for a price before giving a verdict, and counts bills that only said free", () => {
    const v = memberVerdict([order({ waived: [{ label: "delivery fee", amount: 0 }] })], prime, { has: true }, 12);
    expect(v).toMatchObject({ freeOrders: 1, waived: 0, verdict: "no-price" });
  });

  it("keeps a separate answer per country", () => {
    expect(membershipKey(prime, "INR")).not.toBe(membershipKey(prime, "USD"));
  });

  it("works on the sample years", () => {
    const chennai = memberVerdict(sampleOrders("chennai", 2026), prime, { has: true, price: 1499, per: "year" }, 11);
    expect(chennai.freeOrders).toBeGreaterThan(0);
    expect(chennai.otherFees).toBeGreaterThan(0);
    const seattle = memberVerdict(sampleOrders("seattle", 2026), prime, { has: true, price: 139, per: "year" }, 11);
    expect(seattle.thresholdKnown).toBe(false);
    expect(seattle.freeOrders).toBeGreaterThan(30);
  });
});

describe("the Prime page", () => {
  it("reads a member's plan, price and renewal date", () => {
    expect(readPrimePage(["Your membership renews on 5 March 2027 for ₹1,499/year", "End membership"])).toEqual({
      member: true,
      price: 1499,
      per: "year",
      renews: "2027-03-05",
    });
  });

  it("finds the period on another line when the renewal line has none", () => {
    expect(readPrimePage(["Next payment: $14.99 on January 9, 2027", "Monthly plan: $14.99/month", "Manage membership"])).toEqual({
      member: true,
      price: 14.99,
      per: "month",
      renews: "2027-01-09",
    });
  });

  it("reads the join price when the person isn't a member", () => {
    expect(readPrimePage(["Join Prime", "₹299/month", "₹1,499/year", "Start your 30-day free trial"])).toEqual({ member: false, price: 299, per: "month" });
  });

  it("says nothing when the page says nothing it knows", () => {
    expect(readPrimePage(["Hello"])).toEqual({});
  });
});
