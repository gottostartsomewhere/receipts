import { feeStep, formatMoney, inCurrency, mainCurrency, moneyStep } from "./money";
import { CATEGORY_NAMES, type Category, type Currency, type ItemLabel, type Order } from "./types";
import { cleanLabel } from "./wrapspec";

export { formatMoney };

export interface YearSummary {
  year: number;
  currency: Currency;
  orderCount: number;
  itemCount: number;
  totalSpend: number;
  byCategory: { category: Category; spend: number; orders: number }[];
  topLabels: { label: string; count: number }[];
  /** Share of orders placed 22:00-03:59, among orders whose store reports the hour. */
  lateNightShare?: number;
  lateNightOrders: number;
  busiestMonth: { month: string; orders: number; spend: number };
  /** `others`: how many other things were in that order, so a two-item order isn't called one buy. */
  biggestOrder: { total: number; label: string; others: number };
  cancelled: number;
  storesUsed: number;
  /** Charges on top of what was bought, from shops that show them. */
  totalFees: number;
  feesByLabel: { label: string; amount: number }[];
  feesByShop: { shop: string; amount: number }[];
}

/** "Thalappakatti (Swiggy)" -> "Swiggy"; "Amazon" -> "Amazon". */
export function shopOf(merchant: string): string {
  return /\(([^)]+)\)\s*$/.exec(merchant)?.[1] ?? merchant;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function normalizeName(name: string): string {
  return name.toLowerCase().replace(/\s+/g, " ").trim();
}

function isLateNight(hour: number): boolean {
  return hour >= 22 || hour < 4;
}

/** Everything is computed here, on the laptop. Nothing in this file talks to the network. */
export function summarize(orders: Order[], labels: Map<string, ItemLabel>, year: number, only?: Currency): YearSummary {
  const anyCurrency = orders.filter((o) => o.date.startsWith(String(year)));
  // One currency at a time: rupees and dollars are never added together.
  const currency: Currency = only ?? mainCurrency(anyCurrency);
  const inYear = inCurrency(anyCurrency, currency);
  const delivered = inYear.filter((o) => o.status === "delivered");

  const catSpend = new Map<Category, { spend: number; orders: Set<string> }>();
  const labelCount = new Map<string, number>();
  const monthStats = new Map<number, { orders: number; spend: number }>();
  let totalSpend = 0;
  let itemCount = 0;
  let lateNightOrders = 0;
  let withHour = 0;
  let biggest: { total: number; label: string; others: number } = { total: 0, label: "", others: 0 };
  const feeLabels = new Map<string, number>();
  const feeShops = new Map<string, number>();
  let totalFees = 0;

  for (const order of delivered) {
    totalSpend += order.total;
    for (const fee of order.fees ?? []) {
      if (!(fee.amount > 0)) continue;
      totalFees += fee.amount;
      feeLabels.set(fee.label, (feeLabels.get(fee.label) ?? 0) + fee.amount);
      const shop = shopOf(order.merchant);
      feeShops.set(shop, (feeShops.get(shop) ?? 0) + fee.amount);
    }
    const month = Number(order.date.slice(5, 7)) - 1;
    const m = monthStats.get(month) ?? { orders: 0, spend: 0 };
    m.orders += 1;
    m.spend += order.total;
    monthStats.set(month, m);

    if (order.hour !== undefined) {
      withHour += 1;
      if (isLateNight(order.hour)) lateNightOrders += 1;
    }

    const items = order.items.length > 0 ? order.items : [{ name: order.merchant, qty: 1 }];
    const share = order.total / items.length;
    let orderTopLabel = "";
    for (const item of items) {
      itemCount += item.qty;
      const l = labels.get(normalizeName(item.name));
      const category: Category = order.knownCategory ?? l?.category ?? "other";
      const label = l?.label ?? normalizeName(item.name).split(" ").slice(0, 3).join(" ");
      if (!orderTopLabel) orderTopLabel = label;
      labelCount.set(label, (labelCount.get(label) ?? 0) + item.qty);
      const c = catSpend.get(category) ?? { spend: 0, orders: new Set<string>() };
      c.spend += share;
      c.orders.add(order.id);
      catSpend.set(category, c);
    }
    if (order.total > biggest.total) biggest = { total: order.total, label: orderTopLabel, others: items.length - 1 };
  }

  const byCategory = [...catSpend.entries()]
    .map(([category, v]) => ({ category, spend: Math.round(v.spend), orders: v.orders.size }))
    .sort((a, b) => b.spend - a.spend);

  const topLabels = [...labelCount.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .slice(0, 5);

  let busiestMonth = { month: MONTHS[0], orders: 0, spend: 0 };
  for (const [month, v] of monthStats) {
    if (v.orders > busiestMonth.orders) busiestMonth = { month: MONTHS[month], orders: v.orders, spend: Math.round(v.spend) };
  }

  return {
    year,
    currency,
    orderCount: delivered.length,
    itemCount,
    totalSpend: Math.round(totalSpend),
    byCategory,
    topLabels,
    lateNightShare: withHour > 0 ? lateNightOrders / withHour : undefined,
    lateNightOrders,
    busiestMonth,
    biggestOrder: { total: Math.round(biggest.total), label: biggest.label, others: biggest.others },
    cancelled: inYear.filter((o) => o.status === "cancelled" || o.status === "refunded").length,
    storesUsed: new Set(delivered.map((o) => o.store)).size,
    totalFees: Math.round(totalFees * 100) / 100,
    feesByLabel: [...feeLabels.entries()].map(([label, amount]) => ({ label, amount: Math.round(amount * 100) / 100 })).sort((a, b) => b.amount - a.amount),
    feesByShop: [...feeShops.entries()].map(([shop, amount]) => ({ shop, amount: Math.round(amount * 100) / 100 })).sort((a, b) => b.amount - a.amount),
  };
}

/**
 * The complete list of facts that may leave the laptop. The person sees exactly this
 * object before anything is sent. Money is rounded so the cloud never sees exact totals.
 */
export interface CloudPayload {
  year: number;
  currency: Currency;
  total_spend_rounded: number;
  orders: number;
  top_category: string;
  top_category_percent: number;
  favourite_item: string;
  favourite_item_count: number;
  busiest_month: string;
  biggest_order_rounded: number;
  biggest_order_item: string;
  late_night_percent?: number;
  /** Only when some shop showed its fees. */
  fees_rounded?: number;
  fee_share_percent?: number;
}

function roundMoney(amount: number, currency: Currency): number {
  const step = moneyStep(currency);
  return Math.round(amount / step) * step;
}

function roundFees(amount: number, currency: Currency): number {
  const step = feeStep(currency);
  return Math.round(amount / step) * step;
}

export function toCloudPayload(s: YearSummary): CloudPayload {
  const top = s.byCategory[0];
  const fav = s.topLabels[0];
  const payload: CloudPayload = {
    year: s.year,
    currency: s.currency,
    total_spend_rounded: roundMoney(s.totalSpend, s.currency),
    orders: s.orderCount,
    top_category: top ? CATEGORY_NAMES[top.category].toLowerCase() : "nothing",
    top_category_percent: top && s.totalSpend > 0 ? Math.round((top.spend / s.totalSpend) * 100) : 0,
    favourite_item: cleanLabel(fav?.label ?? "", "nothing"),
    favourite_item_count: fav?.count ?? 0,
    busiest_month: s.busiestMonth.month,
    biggest_order_rounded: roundMoney(s.biggestOrder.total, s.currency),
    biggest_order_item: cleanLabel(s.biggestOrder.label),
  };
  if (s.lateNightShare !== undefined) payload.late_night_percent = Math.round(s.lateNightShare * 100);
  if (s.totalFees > 0) {
    payload.fees_rounded = roundFees(s.totalFees, s.currency);
    payload.fee_share_percent = s.totalSpend > 0 ? Math.round((s.totalFees / s.totalSpend) * 1000) / 10 : 0;
  }
  return payload;
}

export function countFacts(payload: CloudPayload): number {
  return Object.values(payload).filter((v) => v !== undefined).length;
}
