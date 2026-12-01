import { describe, expect, it } from "vitest";
import { parseBill } from "./checkout";

// Bills shaped like the ones on Swiggy's and Blinkit's checkout pages (as page text: labels and
// amounts often land on separate lines). Values are made up.
const SWIGGY = `Bill Details
Item Total
₹389
Delivery Fee | 3.4 kms
₹42
Extra discount for you
-₹25
Platform fee
₹17.58
GST and Restaurant Charges
₹38.45
Delivery Partner Tip
₹20
TO PAY
₹482`;

const BLINKIT = `Bill details
Items total ₹132
Delivery charge ₹25 ₹0
Handling charge ₹4
Small cart charge ₹20
Grand total ₹156
Add items worth ₹68 to avoid small cart charge`;

describe("parseBill", () => {
  it("finds Swiggy's fees, and leaves out tax, tip and discounts", () => {
    const b = parseBill(SWIGGY)!;
    expect(b.fees).toEqual([
      { label: "delivery fee", name: "delivery fee", amount: 42 },
      { label: "platform fee", name: "platform fee", amount: 17.58 },
    ]);
    expect(b.feeTotal).toBe(59.58);
    expect(b.itemTotal).toBe(389);
    expect(b.toPay).toBe(482);
  });

  it("reads Blinkit's bill: a waived delivery charge is not a fee, and the page's own tip is kept", () => {
    const b = parseBill(BLINKIT)!;
    expect(b.fees).toEqual([
      { label: "handling fee", name: "handling charge", amount: 4 },
      { label: "small order fee", name: "small cart charge", amount: 20 },
    ]);
    expect(b.toPay).toBe(156);
    expect(b.hint).toEqual({ amount: 68, fee: "small order fee", name: "small cart charge" });
  });

  it("reads FREE as nothing charged", () => {
    expect(parseBill("Item total ₹500\nDelivery fee FREE\nPlatform fee ₹10\nTo pay ₹510")!.fees).toEqual([{ label: "platform fee", name: "platform fee", amount: 10 }]);
  });

  it("reads US bills too", () => {
    const b = parseBill("Subtotal\n$24.50\nService Fee\n$3.68\nDelivery Fee\n$2.99\nEstimated Tax\n$2.10\nDasher Tip\n$4.00\nTotal\n$37.27")!;
    expect(b.fees.map((f) => f.label)).toEqual(["service fee", "delivery fee"]);
    expect(b.toPay).toBe(37.27);
  });

  it("reads a store's checkout (the Shopify layout): shipping is the fee, taxes aren't", () => {
    const b = parseBill("Order summary\nWool Runners\n$98.00\nSubtotal\n$368.00\nShipping\n$9.00\nEstimated taxes\n$32.20\nTotal\nUSD $409.20")!;
    expect(b.fees).toEqual([{ label: "delivery fee", name: "shipping", amount: 9 }]);
    expect(b.itemTotal).toBe(368);
    expect(b.toPay).toBe(409.2);
  });

  it("counts a pre-ticked order protection add-on, and doesn't mistake a 3-pack for packing charges", () => {
    const b = parseBill("Order summary\nTrail Runner Jacket × 1\n$148.00\nMerino Socks (3 pack) × 2\n$54.00\nSubtotal\n$202.00\nShipping\n$9.00\nOrder protection\n$2.98\nEstimated taxes\n$18.75\nTotal\nUSD $232.73")!;
    expect(b.fees).toEqual([
      { label: "delivery fee", name: "shipping", amount: 9 },
      { label: "order protection", name: "order protection", amount: 2.98 },
    ]);
    expect(b.feeTotal).toBe(11.98);
  });

  it("finds a ticket site's fees", () => {
    const b = parseBill("Tickets 2 x $89.00\n$178.00\nService Fee\n$38.10\nFacility Charge\n$9.00\nOrder Processing Fee\n$5.95\nTotal\n$231.05")!;
    expect(b.fees.map((f) => [f.label, f.amount])).toEqual([
      ["service fee", 38.1],
      ["facility charge", 9],
      ["processing fee", 5.95],
    ]);
  });

  it("reads pounds and euros, including a decimal comma", () => {
    expect(parseBill("Subtotal £18.50\nDelivery £2.99\nTotal £21.49")!.fees).toEqual([{ label: "delivery fee", name: "delivery", amount: 2.99 }]);
    const eur = parseBill("Zwischensumme 24,50 €\nService fee 1,99 €\nTotal 26,49 €")!;
    expect(eur.fees).toEqual([{ label: "service fee", name: "service fee", amount: 1.99 }]);
    expect(eur.toPay).toBe(26.49);
  });

  it("doesn't read words as money", () => {
    expect(parseBill("Offers 20% off\nOrders 2\nDelivery in 30 mins")).toBeNull();
  });

  it("is not fooled by a page that isn't a bill", () => {
    expect(parseBill("Popular near you\nBiryani from ₹199\nDelivery in 30 mins")).toBeNull();
  });
});
