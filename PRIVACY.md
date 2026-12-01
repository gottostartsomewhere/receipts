# Receipts privacy policy

Last updated: 26 November 2026

Receipts is built so that your order history stays on your computer. This page says exactly what it reads, where that data goes, and how to delete it.

## What Receipts reads

- **Order history from shops you choose.** When you tick a shop (for example Amazon.in or Swiggy) and press Read, Receipts opens that shop's order-history page in a background tab using your existing sign-in, reads the orders, and closes the tab. It reads order dates, totals, item names, order status and the fees listed on each order. It never reads delivery addresses. Amazon's order list doesn't show fees, so for Amazon, Receipts also opens each order's own page in that background tab and keeps only the money lines of its order summary (subtotal, shipping, fees, tax and total). It never keeps the payment method, the billing name or either address on that page. It also opens Amazon's Prime page and keeps only the lines about your plan: whether you're a member, its price and when it renews.
- **Receipt emails, if you tick Gmail receipts.** Receipts opens Gmail in a background tab with your own sign-in, straight on a search for this year's emails that Gmail files under Purchases. It skips shipping notices, refunds and statements by their subject without opening them. For each receipt, it reads that email's text on your computer and keeps only the order: the shop, date, total, fees and item names. It reads no other email, and nothing from your email leaves your computer. If you also read a shop directly (Amazon, say), that shop's emails are dropped so no order counts twice.
- **A checkout page's bill, when you ask.** On any page, clicking the Receipts icon and then "Check this page's fees" reads that page's bill (the lines with prices) and shows what the order adds in fees, in a small slip in the corner. Nothing from it is saved or sent. If you choose "Always check fees on this site", Chrome asks you first, and from then on the slip reads that site's checkout bills by itself. "Stop checking fees" turns it off and gives the access back. It also runs by itself on the checkouts of Swiggy, Blinkit, DoorDash, Uber Eats and Instacart if you've let Receipts read your orders there.
- **Your answers about memberships.** If you tell Receipts which memberships you pay for and what they cost, that's saved in this browser only, and "Forget this year" deletes it.
- **A page you choose.** When you click the Receipts icon on a shop's order page, Receipts reads the text of that one page.
- **Your questions.** Text you type into "Ask your receipts".

Receipts only asks Chrome for access to a shop's website when you tick that shop.

## Where it is processed

Everything above is processed **on your computer** by Gemini Nano, the on-device model built into Chrome, through Firebase AI Logic. Totals, fees and your answers are calculated by code on your computer.

## What leaves your computer

Only these, and only when the stated condition holds:

1. **Your Wrapped facts, when you press "Send these facts to Gemini".** About a dozen rounded numbers and short labels (for example total spent rounded to the nearest ₹100, your most-ordered item, your busiest month, fees on top rounded). You see the exact list before sending. No item list, dates, addresses, order numbers or exact amounts are sent. If you choose "Keep everything on this laptop", nothing is sent.
2. **Item names, only if you opt in** on a computer without Gemini Nano. Never prices, dates or addresses.
3. **The made-up demo store page**, only on a computer without Gemini Nano. It contains no personal data.

These requests go to Google's Gemini models through Firebase AI Logic and are subject to Google's terms. Every request that leaves your computer is listed, with its exact contents, under "What left this device" inside Receipts.

## What is stored, and where

- Your finished year (orders, item labels and your Wrapped) is saved in Chrome's storage for this extension, on your computer only, so Receipts can reopen it.
- Pages you add with the icon are kept in session storage and are cleared when Chrome closes.
- "Forget this year" deletes your saved year. Uninstalling Receipts deletes everything it stored.

## Feedback pages

- **When you remove Receipts,** Chrome opens a one-question page (gottostartsomewhere.github.io/receipts/bye/) asking why. Picking a reason sends only that reason to a Google Form. If you also type a comment and press Send, the comment is sent too. Nothing else is sent: nothing about your orders, no identifier, no cookies from Receipts.
- **"Suggest something"** opens a page (gottostartsomewhere.github.io/receipts/suggest/) where you can suggest a shop or an idea. Only what you type there is sent, to the same Google Form. An email address is asked for only if you want a reply, and is optional.
- Both pages are ordinary web pages. The extension sends nothing to them.

## What Receipts does not do

- No accounts, no analytics, no ads, no tracking.
- Your data is not sold, shared with third parties, or used for anything other than showing you your own year.
- Your data is not used to determine creditworthiness or for lending.

## Contact

Questions or problems: open an issue on the project's GitHub repository.
