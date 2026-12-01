// Memberships: is the one you pay for paying for itself, and would the one you don't?
//
// For a member, the saving is only what the bills printed and took off ("FREE Shipping -$5.99").
// Some of those orders were big enough to ship free anyway; where the shop publishes the size
// that ships free without the membership (Amazon.in: ₹499), only the smaller orders count.
// For everyone else, the break-even price: the most a year of membership could cost and still
// pay off, from the delivery fees actually paid. No price is guessed; prices come from the
// person, or from the shop's own membership page.

import type { FeeReport } from "./fees";
import { shopOf } from "./summary";
import type { Currency, Order } from "./types";

export interface MembershipOffer {
  shop: string;
  name: string;
  /** Fee kinds the membership waives on eligible orders (kept conservative). */
  covers: string[];
  /** The basket size that ships free without the membership, where the shop publishes it. */
  freeWithoutOver?: Partial<Record<Currency, number>>;
}

export const MEMBERSHIPS: MembershipOffer[] = [
  { shop: "Swiggy", name: "Swiggy One", covers: ["delivery fee", "surge fee"] },
  { shop: "Zomato", name: "Zomato Gold", covers: ["delivery fee"] },
  { shop: "DoorDash", name: "DashPass", covers: ["delivery fee"] },
  { shop: "Uber Eats", name: "Uber One", covers: ["delivery fee"] },
  { shop: "Instacart", name: "Instacart+", covers: ["delivery fee"] },
  { shop: "Blinkit", name: "Blinkit membership", covers: ["delivery fee", "small order fee"] },
  // Prime has other parts (video, music), so delivery alone is the least it's worth to someone.
  // Amazon India's help pages: without Prime, orders of ₹499 and over ship free. Other Amazon
  // countries set the minimum by place, so there no order is assumed to have shipped free anyway.
  { shop: "Amazon", name: "Prime", covers: ["delivery fee"], freeWithoutOver: { INR: 499 } },
];

/** What the person said about a membership, or what the shop's membership page said. */
export interface MembershipChoice {
  has?: boolean;
  hasFrom?: "typed" | "page";
  price?: number;
  per?: "year" | "month";
  priceFrom?: "typed" | "page";
  /** ISO date. */
  renews?: string;
}

/** One answer per membership and currency: Prime in India and Prime in the US are different plans. */
export const membershipKey = (m: { shop: string; name: string }, currency: Currency) => `${m.shop}|${m.name}|${currency}`;

export interface BreakEven {
  shop: string;
  name: string;
  /** Covered fees paid so far this year. */
  paid: number;
  /** The same rate over twelve months: the most a yearly membership could cost and still pay off. */
  perYear: number;
  times: number;
}

/** `monthsSoFar` is how many months of the year the orders cover (11 in late November). */
export function breakEvens(report: FeeReport, monthsSoFar: number): BreakEven[] {
  const months = Math.min(12, Math.max(1, monthsSoFar));
  return MEMBERSHIPS.map((m) => {
    const covered = report.lines.filter((l) => l.shop.toLowerCase() === m.shop.toLowerCase() && m.covers.includes(l.label));
    const paid = covered.reduce((n, l) => n + l.amount, 0);
    const times = covered.reduce((n, l) => n + l.times, 0);
    return { shop: m.shop, name: m.name, paid: Math.round(paid * 100) / 100, perYear: Math.round((paid * 12) / months), times };
  })
    .filter((b) => b.paid > 0)
    .sort((a, b) => b.paid - a.paid);
}

export interface MemberVerdict {
  shop: string;
  name: string;
  /** Orders whose bill printed a covered fee as free. */
  freeOrders: number;
  /** What those bills printed and took off (0 where a bill only said "free"). */
  waived: number;
  /** The part of `waived` on orders that wouldn't have shipped free without it, where that's known. */
  credited: number;
  /** Whether `credited` leaves out orders big enough to ship free anyway. */
  thresholdKnown: boolean;
  /** Covered fees still paid at this shop (orders that weren't eligible). */
  coveredStillPaid: number;
  /** Fees the membership doesn't touch, paid at this shop (a marketplace or platform fee). */
  otherFees: number;
  /** `credited` at the same pace over twelve months. */
  perYear: number;
  /** The plan's price for a year, when known. */
  yearlyPrice?: number;
  /**
   * pays: saves more than it costs; doesnt: saves less, even counting every free delivery;
   * likely: the bills show more waived than it costs, but some of those orders might have
   * shipped free anyway; no-price: the price isn't known yet.
   */
  verdict: "pays" | "doesnt" | "likely" | "no-price";
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const itemsTotal = (o: Order) => o.total - (o.fees ?? []).reduce((n, f) => n + Math.max(0, f.amount), 0);

/** For a member: what the bills say it saved, against what it costs. Orders should be one currency. */
export function memberVerdict(orders: Order[], plan: MembershipOffer, choice: MembershipChoice, monthsSoFar: number): MemberVerdict {
  const months = Math.min(12, Math.max(1, monthsSoFar));
  const mine = orders.filter((o) => o.status === "delivered" && shopOf(o.merchant).toLowerCase() === plan.shop.toLowerCase());
  const currency = mine[0]?.currency;
  const threshold = currency ? plan.freeWithoutOver?.[currency] : undefined;
  let freeOrders = 0;
  let waived = 0;
  let credited = 0;
  let coveredStillPaid = 0;
  let otherFees = 0;
  for (const o of mine) {
    const free = (o.waived ?? []).filter((w) => plan.covers.includes(w.label));
    if (free.length) {
      freeOrders += 1;
      const amount = free.reduce((n, w) => n + Math.max(0, w.amount), 0);
      waived += amount;
      if (threshold === undefined || itemsTotal(o) < threshold) credited += amount;
    }
    for (const f of o.fees ?? []) {
      if (!(f.amount > 0)) continue;
      if (plan.covers.includes(f.label)) coveredStillPaid += f.amount;
      else otherFees += f.amount;
    }
  }
  const yearlyPrice = choice.price === undefined ? undefined : choice.per === "month" ? choice.price * 12 : choice.price;
  const perYear = Math.round((credited * 12) / months);
  const perYearAll = Math.round((waived * 12) / months);
  const verdict: MemberVerdict["verdict"] =
    yearlyPrice === undefined
      ? "no-price"
      : threshold !== undefined
        ? perYear >= yearlyPrice
          ? "pays"
          : "doesnt"
        : perYearAll < yearlyPrice
          ? "doesnt"
          : "likely";
  return {
    shop: plan.shop,
    name: plan.name,
    freeOrders,
    waived: round2(waived),
    credited: round2(credited),
    thresholdKnown: threshold !== undefined,
    coveredStillPaid: round2(coveredStillPaid),
    otherFees: round2(otherFees),
    perYear,
    yearlyPrice,
    verdict,
  };
}
