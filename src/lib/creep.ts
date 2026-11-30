// Fee creep: a flat fee (like a platform fee) that went up during the year, found in the
// person's own orders, with what the rise has cost them so far.

import { shopOf } from "./summary";
import type { Order } from "./types";

export interface FeeLevel {
  amount: number;
  /** First and last order at this amount. */
  from: string;
  to: string;
  orders: number;
}

export interface Creep {
  shop: string;
  label: string;
  levels: FeeLevel[];
  /** What the orders after each rise paid above the first amount. */
  extra: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Only flat fees count: ones that sit at one amount for a stretch of orders, then move to
 * another and stay there. A fee that varies order to order (delivery, surge) is never a "rise".
 */
export function feeCreep(orders: Order[]): Creep[] {
  const series = new Map<string, { shop: string; label: string; hits: { date: string; amount: number }[] }>();
  const sorted = orders.filter((o) => o.status === "delivered").sort((a, b) => a.date.localeCompare(b.date) || (a.hour ?? 0) - (b.hour ?? 0));
  for (const o of sorted) {
    const shop = shopOf(o.merchant);
    for (const f of o.fees ?? []) {
      if (!(f.amount > 0)) continue;
      const key = `${shop}|${f.label}`;
      const s = series.get(key) ?? { shop, label: f.label, hits: [] };
      s.hits.push({ date: o.date, amount: round2(f.amount) });
      series.set(key, s);
    }
  }

  const out: Creep[] = [];
  for (const s of series.values()) {
    if (s.hits.length < 6) continue;
    // runs of the same amount; a level is a run of at least 3 orders
    const runs: FeeLevel[] = [];
    for (const h of s.hits) {
      const last = runs[runs.length - 1];
      if (last && last.amount === h.amount) {
        last.to = h.date;
        last.orders += 1;
      } else runs.push({ amount: h.amount, from: h.date, to: h.date, orders: 1 });
    }
    const levels = runs.filter((r) => r.orders >= 3);
    const steady = levels.reduce((n, l) => n + l.orders, 0) / s.hits.length;
    // merge levels split by a one-off in between
    const merged: FeeLevel[] = [];
    for (const l of levels) {
      const prev = merged[merged.length - 1];
      if (prev && prev.amount === l.amount) {
        prev.to = l.to;
        prev.orders += l.orders;
      } else merged.push({ ...l });
    }
    if (merged.length < 2 || steady < 0.8) continue;
    const base = merged[0].amount;
    const extra = round2(merged.slice(1).reduce((n, l) => n + Math.max(0, l.amount - base) * l.orders, 0));
    out.push({ shop: s.shop, label: s.label, levels: merged, extra });
  }
  return out.sort((a, b) => b.extra - a.extra);
}
