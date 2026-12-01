export const CATEGORIES = [
  "food_delivery",
  "groceries",
  "snacks",
  "electronics",
  "fashion",
  "books",
  "home",
  "beauty",
  "travel",
  "entertainment",
  "stationery",
  "other",
] as const;

export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_NAMES: Record<Category, string> = {
  food_delivery: "Food delivery",
  groceries: "Groceries",
  snacks: "Snacks",
  electronics: "Electronics",
  fashion: "Fashion",
  books: "Books",
  home: "Home",
  beauty: "Beauty",
  travel: "Travel",
  entertainment: "Entertainment",
  stationery: "Stationery",
  other: "Other",
};

export type StoreId = "amazon_in" | "amazon_com" | "amazon_uk" | "amazon_ca" | "amazon_au" | "swiggy" | "zomato" | "gmail" | "web" | "sample";

export type Currency = "INR" | "USD" | "GBP" | "EUR" | "CAD" | "AUD";

/** Where a shop sells: India, the United States, the United Kingdom, Canada, Australia. */
export type Region = "IN" | "US" | "GB" | "CA" | "AU";

export type OrderStatus = "delivered" | "cancelled" | "refunded" | "other";

export interface OrderItem {
  name: string;
  qty: number;
}

/** A charge on top of what was bought: platform, delivery, packing, convenience, handling... */
export interface Fee {
  label: string;
  amount: number;
}

// First match wins, so the specific names come before the general ones ("long distance delivery
// fee" is a long distance fee, not a delivery fee).
const FEE_SYNONYMS: [RegExp, string][] = [
  // US apps often print fees and tax on one line. It can't be split, so it's named for what it is.
  [/fees?\s*(&|and)\s*(estimated\s*)?tax/, "fees and taxes"],
  [/regulatory/, "regulatory response fee"],
  [/platform/, "platform fee"],
  [/convenience|booking fee|internet handling/, "convenience fee"],
  [/priority|express|rush/, "priority delivery fee"],
  [/expanded range|extended (range|distance)|long distance|distance fee/, "long distance fee"],
  [/cash on delivery|pay on delivery|\bcod\b/, "cash on delivery fee"],
  // "Shipping protection" is an add-on, not shipping
  [/protection|package insurance|shipping insurance/, "order protection"],
  [/small (cart|order|basket)|cart fee|minimum order/, "small order fee"],
  [/heavy|oversized?|bulky/, "heavy item fee"],
  [/driver benefit/, "driver benefits fee"],
  [/delivery|shipping/, "delivery fee"],
  [/packing|packaging/, "packing charges"],
  [/\bbags?\b/, "bag fee"],
  [/processing/, "processing fee"],
  [/facility/, "facility charge"],
  [/handling/, "handling fee"],
  [/service/, "service fee"],
  [/late ?night|night fee/, "late night fee"],
  [/surge|rain|busy|peak/, "surge fee"],
  [/cancel/, "cancellation fee"],
];

/** Different apps name the same fee differently; this puts them in one bucket. */
export function normalizeFeeLabel(raw: string): string {
  const s = raw.toLowerCase().trim();
  return FEE_SYNONYMS.find(([re]) => re.test(s))?.[1] ?? s.replace(/\s+/g, " ").slice(0, 30);
}

export interface Order {
  id: string;
  store: StoreId;
  /** Display name of the shop, e.g. "Amazon" or a restaurant name. */
  merchant: string;
  /** ISO date, YYYY-MM-DD. */
  date: string;
  /** Hour of day 0-23 when the store reports it (food apps do, Amazon does not). */
  hour?: number;
  total: number;
  currency: Currency;
  status: OrderStatus;
  items: OrderItem[];
  /** Charges on top of the items, when the shop shows them. Included in `total`. */
  fees?: Fee[];
  /**
   * Charges the bill printed and then took off, like "FREE Shipping -$5.99": what a membership
   * or a big enough basket saved. Not in `fees` or `total`. An amount of 0 means the bill said
   * it was free without printing what it would have cost.
   */
  waived?: Fee[];
  /** Food delivery apps are food by definition; other stores need Nano to label items. */
  knownCategory?: Category;
}

export type LabelSource = "on_device" | "in_cloud" | "rules";

export interface ItemLabel {
  /** Short everyday name, 1-3 lowercase words, e.g. "biryani". */
  label: string;
  category: Category;
  source: LabelSource;
}
