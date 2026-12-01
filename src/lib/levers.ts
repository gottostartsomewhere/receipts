// Ways to pay less: for each fee, what it is and what would have avoided it, worked out from the
// person's own orders. Only advice the orders can back up is given; a fee nothing avoids says so.

import { shopOf } from "./summary";
import { normalizeFeeLabel, type Order } from "./types";

export interface LeverOrder {
  date: string;
  /** The restaurant or store, without the app's name. */
  place: string;
  amount: number;
}

export interface Lever {
  /** The fee's normalised name, e.g. "small order fee". */
  kind: string;
  shop: string;
  amount: number;
  times: number;
  /** The sentence after the amount, which is shown as a tappable number in front of it. */
  text: string;
  /** Every order it was charged on, newest first. */
  orders: LeverOrder[];
}

const placeOf = (merchant: string) => merchant.replace(/\s*\([^)]*\)\s*$/, "").trim() || merchant;
const subtotal = (o: Order) => o.total - (o.fees ?? []).reduce((n, f) => n + Math.max(0, f.amount), 0);
const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;

function hourName(h: number): string {
  const x = ((h % 24) + 24) % 24;
  return x === 0 ? "midnight" : x === 12 ? "noon" : x < 12 ? `${x} am` : `${x - 12} pm`;
}

/**
 * Shops whose own memberships still charge the platform fee. Amazon India's ₹5 marketplace fee
 * (from June 2025) applies to Prime members too, Amazon says.
 */
const PLATFORM_FEE_EVEN_WITH_MEMBERSHIP = new Set(["swiggy", "zomato", "amazon"]);

/** Memberships that waive delivery fees, by shop. */
const MEMBERSHIP_OF: Record<string, string> = { swiggy: "Swiggy One", zomato: "Zomato Gold", doordash: "DashPass", "uber eats": "Uber One", instacart: "Instacart+", amazon: "Prime" };

/**
 * When a fee only lands on small baskets: the biggest basket that still paid it, if the person
 * also has bigger orders at that shop without it. Then "none over X had one" is simply true.
 */
function sizeCutoff(g: { shop: string; label: string; hits: { order: Order }[] }, delivered: Order[]): number | undefined {
  const shopOrders = delivered.filter((o) => shopOf(o.merchant) === g.shop);
  const paid = (o: Order) => (o.fees ?? []).some((f) => f.label === g.label && f.amount > 0);
  const biggestWithFee = Math.max(...g.hits.map((h) => subtotal(h.order)));
  const biggerWithout = shopOrders.some((o) => subtotal(o) > biggestWithFee && !paid(o));
  // and the fee really tracks size: most baskets up to that amount paid it (not a fee that
  // came and went at random, where "a bigger basket" would be false advice)
  const upTo = shopOrders.filter((o) => subtotal(o) <= biggestWithFee);
  const mostPaid = upTo.length > 0 && upTo.filter(paid).length / upTo.length >= 0.6;
  return biggerWithout && mostPaid ? Math.ceil(biggestWithFee) : undefined;
}

/** What a member can do about a delivery fee their membership didn't cover. */
const COVER_NOTE: Record<string, string> = {
  amazon: " Prime only covers items with the Prime badge, so it's worth looking for it before you buy.",
};

/**
 * `orders` should already be the period being shown (a month or the year). `money` formats an
 * amount in the person's currency. `memberAt` holds the shops (lower case) whose membership the
 * person has, so a member isn't told to join. Biggest saving first.
 */
export function levers(orders: Order[], money: (n: number) => string, memberAt: Set<string> = new Set()): Lever[] {
  const delivered = orders.filter((o) => o.status === "delivered");
  const groups = new Map<string, { kind: string; label: string; shop: string; amount: number; hits: { order: Order; amount: number }[] }>();
  for (const o of delivered) {
    const shop = shopOf(o.merchant);
    for (const f of o.fees ?? []) {
      if (!(f.amount > 0)) continue;
      const key = `${shop}|${f.label}`;
      const g = groups.get(key) ?? { kind: normalizeFeeLabel(f.label), label: f.label, shop, amount: 0, hits: [] };
      g.amount += f.amount;
      g.hits.push({ order: o, amount: f.amount });
      groups.set(key, g);
    }
  }

  const out: Lever[] = [];
  for (const g of groups.values()) {
    const times = g.hits.length;
    const where = plural(times, `${g.shop} order`);
    // the app's own word for it ("small cart fee"), in the plural
    const names = /s$|protection$|insurance$/.test(g.label) ? g.label : `${g.label}s`;
    let text: string;
    switch (g.kind) {
      case "platform fee":
      case "marketplace fee":
        text = PLATFORM_FEE_EVEN_WITH_MEMBERSHIP.has(g.shop.toLowerCase())
          ? ` in ${names} on ${where}. ${g.shop} charges it on every order, even with ${MEMBERSHIP_OF[g.shop.toLowerCase()] ?? "a membership"}, so fewer, bigger orders is the only way to pay less.`
          : ` in ${names} on ${where}. It's charged on every order, so fewer, bigger orders is the only way to pay less.`;
        break;
      case "delivery fee": {
        const cutoff = sizeCutoff(g, delivered);
        const shopKey = g.shop.toLowerCase();
        const plan = MEMBERSHIP_OF[shopKey];
        text = cutoff
          ? ` in ${names} on ${where}. None of your ${g.shop} orders over ${money(cutoff)} had one, so a slightly bigger basket would have skipped it.`
          : plan && memberAt.has(shopKey)
            ? ` in ${names} on ${where} that ${plan} didn't cover.${COVER_NOTE[shopKey] ?? ""}`
            : plan
              ? ` in ${names} on ${where}. ${plan} waives most of these.`
              : ` in ${names} on ${where}.`;
        break;
      }
      case "small order fee": {
        const cutoff = sizeCutoff(g, delivered);
        text = cutoff
          ? ` in ${names} on ${where}. None of your ${g.shop} orders over ${money(cutoff)} had one, so adding a little to a small basket would have skipped it.`
          : ` in ${names} on ${where}, added when a basket is under ${g.shop}'s minimum.`;
        break;
      }
      case "late night fee": {
        const hours = g.hits.map((h) => h.order.hour).filter((h): h is number => h !== undefined).map((h) => (h < 6 ? h + 24 : h));
        text = hours.length
          ? ` in ${names} on ${where}, all placed between ${hourName(Math.min(...hours))} and ${hourName(Math.max(...hours) + 1)}. Ordering a little earlier would have skipped it.`
          : ` in ${names} on ${where}. Ordering a little earlier would have skipped it.`;
        break;
      }
      case "surge fee":
        text = ` in ${names} on ${where}, charged when it's busy or raining. It comes and goes with demand, so waiting a little often skips it.`;
        break;
      case "packing charges": {
        const byPlace = new Map<string, { amount: number; times: number }>();
        for (const h of g.hits) {
          const p = placeOf(h.order.merchant);
          const v = byPlace.get(p) ?? { amount: 0, times: 0 };
          v.amount += h.amount;
          v.times += 1;
          byPlace.set(p, v);
        }
        const [top, v] = [...byPlace.entries()].sort((a, b) => b[1].amount - a[1].amount)[0];
        text =
          byPlace.size > 1
            ? ` in ${names} on ${where}. Restaurants set these, and ${top} charged you the most: ${money(Math.round(v.amount))} over ${plural(v.times, "order")}.`
            : ` in ${names} on ${where}. Restaurants set these themselves.`;
        break;
      }
      case "convenience fee":
        text = ` in ${names} on ${plural(times, `${g.shop} booking`)}. Buying at the box office avoids it.`;
        break;
      case "handling fee":
        text = ` in ${names} on ${where}. It's charged once per order, so fewer, bigger runs cut it.`;
        break;
      case "service fee":
        text = ` in ${names} on ${where}, a share of each order, so it adds up fastest on big orders.`;
        break;
      case "cancellation fee":
        text = ` in ${names} on ${where}, charged for cancelling after the order was accepted.`;
        break;
      case "fees and taxes":
        text = ` in fees and taxes on ${where}. ${g.shop} printed them as one line, so this includes tax. Each order's own receipt shows the split.`;
        break;
      case "regulatory response fee":
        text = ` in ${names} on ${where}. ${g.shop} adds it to deliveries in some cities, so picking the order up yourself skips it.`;
        break;
      case "long distance fee":
        text = ` in ${names} on ${where}, charged when the place is far from you. Somewhere closer skips it.`;
        break;
      case "order protection":
        text = ` in ${names} on ${where}. It's an add-on that checkouts often tick for you, so unticking it before you pay skips it.`;
        break;
      case "priority delivery fee":
        text = ` in ${names} on ${where}, paid to get the order sooner. Standard delivery skips it.`;
        break;
      default:
        text = ` in ${names} on ${where}.`;
    }
    out.push({
      kind: g.kind,
      shop: g.shop,
      amount: Math.round(g.amount * 100) / 100,
      times,
      text,
      orders: g.hits
        .map((h) => ({ date: h.order.date, place: placeOf(h.order.merchant), amount: h.amount }))
        .sort((a, b) => b.date.localeCompare(a.date)),
    });
  }
  return out.sort((a, b) => b.amount - a.amount);
}
