// Icons (Lucide, ISC licence). Only the ones used are imported, so the bundle stays small.
import {
  ArrowRight, Calendar, ChevronRight, CircleCheck, Cloud, Cpu, createElement, Eye, Laptop, LayoutDashboard, List, Lock,
  Mail, MapPin, MessageCircleQuestionMark, Moon, Receipt, ReceiptText, RefreshCw, Search, Send, ShieldCheck, ShoppingBag,
  Sparkles, Store, Trash, Trophy, Wallet,
} from "lucide";

const ICONS = {
  "arrow-right": ArrowRight, calendar: Calendar, "chevron-right": ChevronRight, "circle-check": CircleCheck, cloud: Cloud,
  cpu: Cpu, eye: Eye, laptop: Laptop, "layout-dashboard": LayoutDashboard, list: List, lock: Lock, mail: Mail, "map-pin": MapPin,
  ask: MessageCircleQuestionMark, moon: Moon, receipt: Receipt, "receipt-text": ReceiptText, "refresh-cw": RefreshCw,
  search: Search, send: Send, "shield-check": ShieldCheck, "shopping-bag": ShoppingBag, sparkles: Sparkles, store: Store,
  trash: Trash, trophy: Trophy, wallet: Wallet,
};
export type IconName = keyof typeof ICONS;

export function icon(name: IconName, size = 18): SVGElement {
  const svg = createElement(ICONS[name]) as SVGElement;
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("ico");
  return svg;
}

/** Swaps every <i data-icon="name"> in the page for its icon. */
export function hydrateIcons(root: ParentNode = document) {
  root.querySelectorAll<HTMLElement>("i[data-icon]").forEach((i) => {
    const name = i.dataset.icon as IconName;
    if (name in ICONS) i.replaceWith(icon(name, Number(i.dataset.size || 18)));
  });
}
