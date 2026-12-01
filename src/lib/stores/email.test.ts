import { describe, expect, it } from "vitest";
import { dedupeReceipts, dropEmailDuplicates, kindOf, merchantName, parseReceipt, sameShop, type ReceiptEmail } from "./email";

// Receipt emails shaped like the real templates (a Shopify store, DoorDash, Zomato): one text
// node per line, labels and amounts as these emails lay them out. Made-up orders and amounts.

const email = (e: Partial<ReceiptEmail>): ReceiptEmail => ({ id: "t1", from: "store@allbirds.com", fromName: "Allbirds", subject: "Order #1043 confirmed", date: "2026-10-04", text: "", ...e });

const shopify = email({
  text: [
    "Thank you for your purchase!",
    "We're getting your order ready to be shipped.",
    "Order summary",
    "Wool Runners × 1", "Natural Black / 10", "$98.00",
    "Tree Dasher 2 × 2", "$270.00",
    "Subtotal", "$368.00",
    "Shipping", "$9.00",
    "Taxes", "$32.20",
    "Total", "$409.20 USD",
    "Free shipping on orders over $450",
    "Customer information",
    "Shipping address",
    "Jordan Avery",
    "1428 Pine Street",
  ].join("\n"),
});

describe("receipt emails", () => {
  it("reads a store's order confirmation: total, shipping, items and order number", () => {
    const o = parseReceipt(shopify, "USD")!;
    expect(o).toMatchObject({
      store: "gmail",
      merchant: "Allbirds",
      date: "2026-10-04",
      total: 409.2,
      currency: "USD",
      fees: [{ label: "delivery fee", amount: 9 }],
      items: [
        { name: "Wool Runners", qty: 1 },
        { name: "Tree Dasher 2", qty: 2 },
      ],
      orderNo: "1043",
    });
  });

  it("only counts the summary block, not the offers further down", () => {
    expect(parseReceipt(shopify, "USD")!.waived).toBeUndefined();
  });

  it("reads a food app's receipt: the restaurant, its fees, and not the tip or tax", () => {
    const o = parseReceipt(
      email({
        from: "no-reply@doordash.com",
        fromName: "DoorDash",
        subject: "Order Confirmation for Jordan from Chipotle",
        text: ["Total: $31.47", "Your order", "1x Burrito Bowl", "Subtotal", "$18.45", "Delivery Fee", "$2.99", "Service Fee", "$2.77", "Estimated Tax", "$1.66", "Dasher Tip", "$5.00", "Total Charged", "$31.47"].join("\n"),
      }),
      "USD",
    )!;
    expect(o).toMatchObject({
      merchant: "Chipotle (DoorDash)",
      total: 31.47,
      knownCategory: "food_delivery",
      fees: [
        { label: "delivery fee", amount: 2.99 },
        { label: "service fee", amount: 2.77 },
      ],
    });
  });

  it("reads rupee receipts", () => {
    const o = parseReceipt(
      email({
        from: "noreply@zomato.com",
        fromName: "Zomato",
        subject: "Your Zomato order from Behrouz Biryani",
        text: ["Item Total ₹480", "Platform fee ₹12.50", "Delivery partner fee ₹30", "GST ₹24", "Grand Total ₹546.50"].join("\n"),
      }),
      "INR",
    )!;
    expect(o).toMatchObject({
      merchant: "Behrouz Biryani (Zomato)",
      total: 546.5,
      currency: "INR",
      fees: [
        { label: "delivery fee", amount: 30 },
        { label: "platform fee", amount: 12.5 },
      ],
    });
  });

  it("leaves out shipping notices, refunds, statements, and offers with no total", () => {
    expect(parseReceipt(email({ subject: "Your order #1043 has shipped", text: shopify.text }))).toBeNull();
    expect(parseReceipt(email({ subject: "Your refund for order #1043", text: shopify.text }))).toBeNull();
    expect(parseReceipt(email({ subject: "Your statement is ready", text: "Total $1,204.00" }))).toBeNull();
    expect(parseReceipt(email({ subject: "Last chance: 30% off your next order", text: "Shop now\nNew arrivals" }))).toBeNull();
  });

  it("sorts emails by kind", () => {
    expect(kindOf("Your receipt from Apple.")).toBe("order");
    expect(kindOf("Your Google Play Order Receipt from Oct 29, 2026")).toBe("order");
    expect(kindOf("Your package was delivered")).toBe("shipping");
    expect(kindOf("Order confirmed: arriving Friday")).toBe("order");
    expect(kindOf("Shipped: Anker 737 Power Bank")).toBe("shipping");
    expect(kindOf("Your order has been cancelled")).toBe("refund");
    expect(kindOf("Payment received, thank you")).toBe("statement");
    expect(kindOf("A note from us", "Order summary\nOrder total $12.00")).toBe("order");
  });

  it("names the shop from the sender", () => {
    expect(merchantName("Allbirds Orders", "store@allbirds.com")).toBe("Allbirds");
    expect(merchantName("", "no-reply@uniqlo.com")).toBe("Uniqlo");
    expect(merchantName("Amazon.in", "auto-confirm@amazon.in")).toBe("Amazon");
    expect(merchantName("no-reply", "orders@em.target.com")).toBe("Target");
    expect(sameShop("Amazon.in")).toBe(sameShop("Amazon"));
  });

  it("drops a shop's emails when that shop was read directly", () => {
    const fromEmail = { ...parseReceipt(email({ from: "auto-confirm@amazon.in", fromName: "Amazon.in", subject: "Your Amazon.in order #403-1234567-1234567", text: "Item Subtotal: ₹349.00\nGrand Total: ₹389.00" }), "INR")! };
    const allbirds = parseReceipt(shopify, "USD")!;
    const direct = { ...fromEmail, id: "amazon_in-403", store: "amazon_in" as const, merchant: "Amazon" };
    expect(dropEmailDuplicates([fromEmail, allbirds, direct], ["Amazon.in"]).map((o) => o.id)).toEqual([allbirds.id, direct.id]);
    expect(dropEmailDuplicates([fromEmail, allbirds], ["Swiggy"])).toHaveLength(2);
  });

  it("keeps one order when two emails are the same order", () => {
    const a = parseReceipt(shopify, "USD")!;
    const b = parseReceipt({ ...shopify, id: "t2", subject: "Updated: Order #1043 confirmed" }, "USD")!;
    expect(dedupeReceipts([a, b])).toHaveLength(1);
  });
});
