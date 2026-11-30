// Exports for claiming food or travel back from work, or for taxes: a CSV of the chosen month's
// orders, and the rows for a printable statement. Made on the laptop, saved by the person.

import { shopOf } from "./summary";
import type { Order } from "./types";

const placeOf = (merchant: string) => merchant.replace(/\s*\([^)]*\)\s*$/, "").trim() || merchant;
const round2 = (n: number) => Math.round(n * 100) / 100;

export interface ExportRow {
  date: string;
  time: string;
  shop: string;
  place: string;
  items: string;
  status: string;
  itemTotal: number;
  fees: number;
  feeDetails: string;
  total: number;
  currency: string;
}

/** One row per order, oldest first, with the fees split out from what was bought. */
export function exportRows(orders: Order[]): ExportRow[] {
  return [...orders]
    .sort((a, b) => a.date.localeCompare(b.date) || (a.hour ?? 0) - (b.hour ?? 0))
    .map((o) => {
      const fees = (o.fees ?? []).filter((f) => f.amount > 0);
      const feeSum = round2(fees.reduce((n, f) => n + f.amount, 0));
      const shop = shopOf(o.merchant);
      const place = placeOf(o.merchant);
      return {
        date: o.date,
        time: o.hour === undefined ? "" : `${String(o.hour).padStart(2, "0")}:00`,
        shop,
        place: place === shop ? "" : place,
        items: o.items.map((i) => (i.qty > 1 ? `${i.qty} x ${i.name}` : i.name)).join("; "),
        status: o.status,
        itemTotal: round2(o.total - feeSum),
        fees: feeSum,
        feeDetails: fees.map((f) => `${f.label} ${round2(f.amount)}`).join("; "),
        total: round2(o.total),
        currency: o.currency,
      };
    });
}

/** A field as CSV: quoted when it has a comma, quote or line break; formulas defused. */
function cell(v: string | number): string {
  let s = String(v);
  // a spreadsheet would run "=..." as a formula; an order name should never do that
  if (/^[=+\-@]/.test(s) && typeof v === "string") s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function ordersCsv(orders: Order[]): string {
  const head = ["Date", "Time", "App", "Restaurant or store", "Items", "Status", "Items total", "Fees", "Fee details", "Total paid", "Currency"];
  const lines = exportRows(orders).map((r) =>
    [r.date, r.time, r.shop, r.place, r.items, r.status, r.itemTotal, r.fees, r.feeDetails, r.total, r.currency].map(cell).join(","),
  );
  // a byte order mark, so Excel opens rupee signs and non-English names correctly
  return `﻿${[head.join(","), ...lines].join("\r\n")}\r\n`;
}
