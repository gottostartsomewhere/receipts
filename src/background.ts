// The toolbar button opens a popup (popup.html). The only background job: put the checkout
// slip (checkout.js) on the checkout pages of shops the person has already let Receipts open.
// No new access is asked for here; when a shop's access is removed, its slip goes too.

const CHECKOUT_SHOPS = [
  { id: "swiggy", origin: "https://www.swiggy.com/*" },
  { id: "blinkit", origin: "https://blinkit.com/*" },
  { id: "doordash", origin: "https://www.doordash.com/*" },
  { id: "ubereats", origin: "https://www.ubereats.com/*" },
  { id: "instacart", origin: "https://www.instacart.com/*" },
];

async function syncCheckoutSlips() {
  const granted = new Set((await chrome.permissions.getAll()).origins ?? []);
  const want = CHECKOUT_SHOPS.filter((s) => granted.has(s.origin));
  const existing = await chrome.scripting.getRegisteredContentScripts();
  if (existing.length) await chrome.scripting.unregisterContentScripts({ ids: existing.map((s) => s.id) });
  if (!want.length) return;
  await chrome.scripting.registerContentScripts(
    want.map((s) => ({ id: `checkout-${s.id}`, matches: [s.origin], js: ["checkout.js"], runAt: "document_idle" as const, persistAcrossSessions: true })),
  );
}

// When Receipts is removed, Chrome opens a one-question page asking why (site/bye). It sends
// only the reason picked, and a comment if one is typed.
chrome.runtime.setUninstallURL("https://gottostartsomewhere.github.io/receipts/bye/");

chrome.runtime.onInstalled.addListener(() => void syncCheckoutSlips());
chrome.runtime.onStartup.addListener(() => void syncCheckoutSlips());
chrome.permissions.onAdded.addListener(() => void syncCheckoutSlips());
chrome.permissions.onRemoved.addListener(() => void syncCheckoutSlips());
