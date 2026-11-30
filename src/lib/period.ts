// Which stretch of the year the statement shows: one month, like a bank statement, or the
// whole year.

import type { Order } from "./types";

export interface Period {
  year: number;
  /** 0 for January. Left out for the whole year. */
  month?: number;
}

export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const monthOf = (o: Order) => Number(o.date.slice(5, 7)) - 1;

export function inPeriod(o: Order, p: Period): boolean {
  return o.date.startsWith(String(p.year)) && (p.month === undefined || monthOf(o) === p.month);
}

export function periodOrders(orders: Order[], p: Period): Order[] {
  return orders.filter((o) => inPeriod(o, p));
}

export function periodName(p: Period): string {
  return p.month === undefined ? String(p.year) : `${MONTHS[p.month]} ${p.year}`;
}

/** Months with at least one delivered order, January first. */
export function activeMonths(orders: Order[], year: number): number[] {
  const seen = new Set(orders.filter((o) => o.status === "delivered" && o.date.startsWith(String(year))).map(monthOf));
  return [...seen].filter((m) => m >= 0 && m < 12).sort((a, b) => a - b);
}

/** Where the statement opens: this month if it has orders yet, otherwise the latest month that does. */
export function defaultPeriod(orders: Order[], year: number, today = new Date()): Period {
  const months = activeMonths(orders, year);
  if (!months.length) return { year };
  const now = today.getFullYear() === year ? today.getMonth() : 11;
  const pick = months.includes(now) ? now : [...months].reverse().find((m) => m <= now) ?? months[months.length - 1];
  return { year, month: pick };
}

/** The month before, within the same year. */
export function previousMonth(p: Period): Period | undefined {
  return p.month !== undefined && p.month > 0 ? { year: p.year, month: p.month - 1 } : undefined;
}
