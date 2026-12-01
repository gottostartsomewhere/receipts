import { describe, expect, it } from "vitest";
import { amazonFees, summaryLines } from "./amazon";

// Order summaries as the reader sees them: one text node per line, money lines and their labels.
// Labels follow Amazon's own wording per country (Item(s) Subtotal, Shipping & Handling, FREE
// Shipping, Estimated tax to be collected, Grand Total; Postage & Packing and VAT in the UK; CDN$
// and GST/HST in Canada; Promotion Applied in India). Amounts are made up.

describe("Amazon order summaries", () => {
  it("counts nothing when free shipping cancels the shipping (a Prime order)", () => {
    const s = amazonFees([
      "Item(s) Subtotal:", "$45.98",
      "Shipping & Handling:", "$5.99",
      "Free Shipping:", "-$5.99",
      "Total before tax:", "$45.98",
      "Estimated tax to be collected:", "$3.68",
      "Grand Total:", "$49.66",
    ]);
    expect(s).toEqual({ found: true, fees: [], waived: [{ label: "delivery fee", amount: 5.99 }] });
  });

  it("counts shipping that was paid", () => {
    const s = amazonFees(["Item(s) Subtotal:", "$18.49", "Shipping & Handling:", "$6.99", "Total before tax:", "$25.48", "Estimated tax to be collected:", "$1.53", "Grand Total:", "$27.01"]);
    expect(s.fees).toEqual([{ label: "delivery fee", amount: 6.99 }]);
  });

  it("finds a grocery order's delivery, bag and service fees, but not the tip or the tax", () => {
    const s = amazonFees([
      "Item(s) Subtotal:", "$62.40",
      "Shipping & Handling:", "$9.95",
      "Bag Fee:", "$0.40",
      "Service Fee:", "$3.99",
      "Total before tax:", "$76.74",
      "Estimated tax to be collected:", "$1.20",
      "Delivery Tip:", "$5.00",
      "Grand Total:", "$82.94",
    ]);
    expect(s.fees).toEqual([
      { label: "delivery fee", amount: 9.95 },
      { label: "bag fee", amount: 0.4 },
      { label: "service fee", amount: 3.99 },
    ]);
  });

  it("treats an Amazon.in promotion that exactly cancels the shipping as free shipping", () => {
    const s = amazonFees(["Item(s) Subtotal:", "₹1,299.00", "Shipping:", "₹40.00", "Total:", "₹1,339.00", "Promotion Applied:", "-₹40.00", "Grand Total:", "₹1,299.00"]);
    expect(s).toEqual({ found: true, fees: [], waived: [{ label: "delivery fee", amount: 40 }] });
  });

  it("keeps shipping when a promotion was for something else", () => {
    const s = amazonFees(["Item(s) Subtotal:", "₹1,299.00", "Shipping:", "₹40.00", "Promotion Applied:", "-₹100.00", "Grand Total:", "₹1,239.00"]);
    expect(s.fees).toEqual([{ label: "delivery fee", amount: 40 }]);
  });

  it("reads one-line rows and a cash on delivery fee", () => {
    const s = amazonFees(["Item(s) Subtotal: ₹349.00", "Shipping: ₹40.00", "Cash/Pay on Delivery fee: ₹10.00", "Grand Total: ₹399.00"]);
    expect(s.fees).toEqual([
      { label: "delivery fee", amount: 40 },
      { label: "cash on delivery fee", amount: 10 },
    ]);
  });

  it("reads the UK's postage and VAT", () => {
    const paid = amazonFees(["Item(s) Subtotal:", "£18.50", "Postage & Packing:", "£2.99", "Total before VAT:", "£17.91", "VAT:", "£3.58", "Grand Total:", "£21.49"]);
    expect(paid.fees).toEqual([{ label: "delivery fee", amount: 2.99 }]);
    const free = amazonFees(["Item(s) Subtotal:", "£18.50", "Postage & Packing:", "£2.99", "Free Delivery:", "-£2.99", "Grand Total:", "£18.50"]);
    expect(free.fees).toEqual([]);
  });

  it("reads Canada's CDN$ amounts and leaves GST/HST out", () => {
    const s = amazonFees(["Item(s) Subtotal: CDN$ 24.99", "Shipping & Handling: CDN$ 6.99", "Total before tax: CDN$ 31.98", "Estimated GST/HST: CDN$ 4.16", "Grand Total: CDN$ 36.14"]);
    expect(s.fees).toEqual([{ label: "delivery fee", amount: 6.99 }]);
  });

  it("reads amounts written with a currency code", () => {
    const s = amazonFees(["Item(s) Subtotal: GBP 9.63", "Shipping & Handling: GBP 4.24", "Total before tax: GBP 13.87", "Estimated tax to be collected: GBP 1.22", "Grand Total: GBP 15.09"]);
    expect(s.fees).toEqual([{ label: "delivery fee", amount: 4.24 }]);
  });

  it("ignores gift cards, Subscribe & Save and coupons, which are how it was paid or discounts", () => {
    const s = amazonFees([
      "Item(s) Subtotal:", "$30.00",
      "Shipping & Handling:", "$0.00",
      "Subscribe & Save:", "-$1.50",
      "Your Coupon Savings:", "-$3.00",
      "Gift Card Amount:", "-$10.00",
      "Grand Total:", "$15.50",
    ]);
    // shipping printed as $0.00: free, but the bill doesn't say what it would have cost
    expect(s).toEqual({ found: true, fees: [], waived: [{ label: "delivery fee", amount: 0 }] });
  });

  it("says when the lines aren't an order summary", () => {
    expect(amazonFees(["Buy it again", "Orders 2"]).found).toBe(false);
  });
});

describe("summary lines", () => {
  it("pairs labels with amounts, wherever the sign and the minus are", () => {
    expect(summaryLines(["Free Shipping:", "$-5.99", "Promotion:", "−₹40", "Versand:", "2,99 €", "Item(s) Subtotal: $12.00"])).toEqual([
      { label: "Free Shipping", amount: 5.99, negative: true },
      { label: "Promotion", amount: 40, negative: true },
      { label: "Versand", amount: 2.99, negative: false },
      { label: "Item(s) Subtotal", amount: 12, negative: false },
    ]);
  });

  it("doesn't mistake words for money", () => {
    expect(summaryLines(["Orders 2", "Returns 30 days"])).toEqual([]);
  });
});
