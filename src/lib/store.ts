// Where a finished year is kept: the extension's own local storage (or localStorage on the
// web demo). It never leaves this browser, and "Forget this year" deletes it.

import type { ShopRead } from "./coverage";
import type { MembershipChoice } from "./memberships";
import type { ItemLabel, Order } from "./types";
import type { Wrapped } from "./wrapped";

export interface RunSource {
  kind: "shops" | "demo" | "sample";
  /** Store and catalog ids, for "Read again". */
  shops?: string[];
  /** URLs of pages added with the toolbar icon. */
  pages?: string[];
  persona?: "chennai" | "seattle";
  /** Human description, e.g. "Amazon.in, Swiggy" or "Demo store". */
  label: string;
}

export interface SavedYear {
  year: number;
  savedAt: string;
  source: RunSource;
  orders: Order[];
  /** Nano's item labels, so reopening needs no model at all. */
  labels: [string, ItemLabel][];
  wrapped?: Wrapped;
  /** Whether the Wrapped was written by the cloud (so the facts were sent). */
  sentToCloud?: boolean;
  /** What was read from each shop, and what couldn't be. */
  reads?: ShopRead[];
}

const KEY = "year:v1";
const SHOPS_KEY = "shops:v1";

const chromeLocal = () => (globalThis as { chrome?: { storage?: { local?: chrome.storage.StorageArea } } }).chrome?.storage?.local;

async function get<T>(key: string): Promise<T | undefined> {
  try {
    const area = chromeLocal();
    if (area) return (await area.get(key))[key] as T | undefined;
    const raw = localStorage.getItem(`receipts:${key}`);
    return raw ? (JSON.parse(raw) as T) : undefined;
  } catch {
    return undefined;
  }
}

async function set(key: string, value: unknown): Promise<void> {
  try {
    const area = chromeLocal();
    if (area) await area.set({ [key]: value });
    else localStorage.setItem(`receipts:${key}`, JSON.stringify(value));
  } catch {
    /* storage can be unavailable (private windows); the app still works for this session */
  }
}

async function remove(key: string): Promise<void> {
  try {
    const area = chromeLocal();
    if (area) await area.remove(key);
    else localStorage.removeItem(`receipts:${key}`);
  } catch {
    /* nothing to remove */
  }
}

export const loadYear = () => get<SavedYear>(KEY);
export const saveYear = (y: SavedYear) => set(KEY, y);
export const forgetYear = async () => {
  await remove(KEY);
  await remove(MEMBERS_KEY);
};

// ---------- sites where the checkout slip runs on its own (the person chose each one) ----------

export const CHECKOUT_SITES_KEY = "checkoutSites:v1";
export const loadCheckoutSites = async () => (await get<string[]>(CHECKOUT_SITES_KEY)) ?? [];
export const saveCheckoutSites = (origins: string[]) => set(CHECKOUT_SITES_KEY, [...new Set(origins)]);

// ---------- memberships: what the person said, or what the shop's own page said ----------

const MEMBERS_KEY = "memberships:v1";

export const loadMemberships = async () => (await get<Record<string, MembershipChoice>>(MEMBERS_KEY)) ?? {};

/** The person's answer always wins over what a page said. */
export async function saveMembership(key: string, change: MembershipChoice): Promise<Record<string, MembershipChoice>> {
  const all = await loadMemberships();
  const was = all[key] ?? {};
  const next: MembershipChoice = { ...was };
  if (change.has !== undefined && (change.hasFrom === "typed" || was.hasFrom !== "typed")) {
    next.has = change.has;
    next.hasFrom = change.hasFrom;
  }
  if (change.price !== undefined && (change.priceFrom === "typed" || was.priceFrom !== "typed")) {
    next.price = change.price;
    next.per = change.per;
    next.priceFrom = change.priceFrom;
  }
  if (change.renews !== undefined) next.renews = change.renews;
  all[key] = next;
  await set(MEMBERS_KEY, all);
  return all;
}

export const loadTickedShops = async () => (await get<string[]>(SHOPS_KEY)) ?? [];
export const saveTickedShops = (ids: string[]) => set(SHOPS_KEY, ids);
