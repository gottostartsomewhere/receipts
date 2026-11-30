import { describe, expect, it } from "vitest";
import { buildSample, maskWord, redactShape, redactText, redactUrl } from "./redact";
import type { PageGrab } from "./stores/pages";

// A made-up receipt in the shape a US delivery app prints one.
const RECEIPT = `Joe's Pizza Kitchen
Delivered to Sarah Mitchell, 4127 Alder Street Apt 3B, Seattle WA 98103
Order #A1F9-22K7 placed Nov 12, 2026 at 7:42 PM
2x Pepperoni Large $31.98
Subtotal $31.98
Service Fee $4.80
Delivery Fee $2.99
Small Order Fee $2.00
Regulatory Response Fee $0.50
Dasher Tip $5.00
Taxes $3.27
Total $50.54
Paid with Visa ending 4421. Receipt sent to sarah.m@example.com`;

describe("redactText", () => {
  const out = redactText(RECEIPT);

  it("masks names, addresses, items, amounts and ids", () => {
    for (const secret of ["Joe", "Pizza", "Sarah", "Mitchell", "4127", "Alder", "Seattle", "98103", "A1F9", "Pepperoni", "31.98", "50.54", "4421", "sarah.m@example.com"])
      expect(out).not.toContain(secret);
    expect(out).toContain("[email]");
  });

  it("keeps the words a receipt uses, so a reader knows which line is which", () => {
    for (const kept of ["Subtotal", "Service Fee", "Delivery Fee", "Small Order Fee", "Regulatory Response Fee", "Tip", "Taxes", "Total", "Delivered", "placed", "Nov", "PM"])
      expect(out).toContain(kept);
  });

  it("keeps the shape of every line", () => {
    expect(out.split("\n")).toHaveLength(RECEIPT.split("\n").length);
    expect(out).toContain("Xxx'x Xxxxx Xxxxxxx");
    expect(out).toContain("Service Fee $0.00");
    expect(out).toContain("Order #X0X0-00X0 placed Nov 00, 0000 at 0:00 PM");
  });

  it("treats hyphenated receipt words as words", () => {
    expect(redactText("Late-night fee")).toBe("Late-night fee");
    expect(redactText("small-order fee from Sam-Lee")).toBe("small-order fee from Xxx-Xxx");
  });
});

describe("redactUrl", () => {
  it("keeps the host, receipt words and API names, and masks ids and values", () => {
    expect(redactUrl("https://www.doordash.com/orders/3f2a9c11-77b0")).toBe("https://www.doordash.com/orders/0x0x0x00-00x0");
    expect(redactUrl("https://www.doordash.com/graphql/getConsumerOrdersWithDetails?operation=getConsumerOrdersWithDetails&offset=20")).toBe(
      "https://www.doordash.com/graphql/getConsumerOrdersWithDetails?operation=getConsumerOrdersWithDetails&offset=00",
    );
    expect(redactUrl("https://www.ubereats.com/_p/api/getPastOrdersV1?localeCode=en")).toBe("https://www.ubereats.com/_p/api/getPastOrdersV1?localeCode=xx");
    expect(redactUrl("https://www.ubereats.com/store/joes-pizza/abc123")).toBe("https://www.ubereats.com/store/xxxx-xxxxx/xxx000");
  });
});

describe("redactShape and buildSample", () => {
  const page: PageGrab = {
    url: "https://www.doordash.com/orders/3f2a9c11",
    host: "doordash.com",
    title: "Joe's Pizza order",
    text: RECEIPT,
    at: 0,
    shape: [
      { d: 0, tag: "main" },
      { d: 1, tag: "div", cls: "OrderRow sc-12345678", tid: "order-row-998877" },
      { d: 2, tag: "a", href: "/orders/3f2a9c11/receipt", text: "View receipt" },
      { d: 2, tag: "span", text: "Sarah Mitchell" },
      { d: 2, tag: "span", label: "Service Fee $4.80", text: "Service Fee" },
    ],
    requests: ["https://www.doordash.com/graphql/getConsumerOrdersWithDetails?operation=getConsumerOrdersWithDetails&cursor=xyz789"],
  };

  it("draws the structure with nothing personal in it", () => {
    const s = redactShape(page.shape!);
    expect(s).toContain('  div .OrderRow.sc-00000000 [data-testid=order-row-000000]');
    expect(s).toContain('    a [href=/orders/0x0x0x00/receipt] "View receipt"');
    expect(s).toContain('"Xxxxx Xxxxxxxx"');
    expect(s).toContain('[aria-label="Service Fee $0.00"] "Service Fee"');
  });

  it("puts it all in one file with a plain explanation at the top", () => {
    const file = buildSample(page, new Date("2026-12-04T10:00:00Z"));
    expect(file.startsWith("RECEIPTS: REDACTED PAGE SAMPLE")).toBe(true);
    expect(file).toContain("Page: https://www.doordash.com/orders/0x0x0x00");
    expect(file).toContain("operation=getConsumerOrdersWithDetails&cursor=xxx000");
    for (const secret of ["Sarah", "Mitchell", "Joe's", "4.80", "3f2a9c11", "xyz789"]) expect(file).not.toContain(secret);
  });
});

describe("maskWord", () => {
  it("swaps letters and digits and leaves the rest", () => {
    expect(maskWord("Ab-12.c")).toBe("Xx-00.x");
  });
});
