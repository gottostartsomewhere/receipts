# Devpost write-up: Receipts

Paste each part into the matching Devpost field. Things in [brackets] need a link from you.

---

## Project name

Receipts

## Elevator pitch (one line, under 200 characters)

A Chrome extension that reads a year of your online orders on your laptop with Gemini Nano and adds up every fee you paid on top.

## Links

- Chrome Web Store: [store link]
- Demo video (3 min): [YouTube link]
- Code: https://github.com/gottostartsomewhere/receipts

---

## Inspiration

Every food or grocery order I place has a few small lines under the food: a platform fee, packing charges, a delivery fee, a late night fee, sometimes a rain fee. Each one is ₹10 or ₹30, so I never added them up. Nobody does, and the apps don't show a yearly total.

India's consumer regulator calls this drip pricing. It listed it as a banned dark pattern in 2023, and this year it fined platforms over it, including Zepto and BookMyShow. A LocalCircles survey found 68% of food delivery users had run into hidden charges. So regulators know it happens, but you still can't see your own total anywhere.

The data to work it out is already in your order history. The catch is that order history is very personal. It shows what you eat at 2am and where you live. I didn't want to build something that asks people to upload that to a server. Gemini Nano running inside Chrome meant I didn't have to.

## What it does

Receipts reads a year of orders from the shops you use, on your laptop, and turns it into a statement you can actually read:

> You spent ₹1,97,353 on 275 orders this year.
> On top of that, you paid ₹10,203 in fees, 5.2% of everything.
> Most of it went to Swiggy, and fees peaked in October.

Every number on that page can be tapped, and a small receipt prints out under it: every fee by kind and by app, fees by month, what a membership like Swiggy One would have had to cost to pay for itself, and so on.

- **Your shops.** Tick the shops you use and Receipts opens each order page in a background tab with your own sign-in. Amazon.in, Swiggy, Flipkart, Blinkit and BookMyShow are checked against real accounts. US shops and more Indian ones are there in beta. You can also open any shop's order page and click the Receipts icon.
- **Fees.** A fee only counts if it is printed inside that order on the page. It adds them up by kind, by app and by month.
- **Ask your receipts.** Type "How much did I spend on biryani in March?" and get an exact number. Gemini Nano reads the question on the laptop, and plain code counts the answer from your orders.
- **Wrapped.** A shareable year in review, written by Gemini in the cloud from 14 rounded facts. You see all 14 before anything is sent, and you can keep everything local instead.
- **Private cards.** Your regular restaurants, priciest day and longest streak are worked out and drawn on your laptop, with real names, and never sent.
- **What left this device.** A log of every cloud request, word for word.

Judges without Indian shop accounts can try it straight away: a made-up demo store page ships with the extension and is selected by default, and there are two full sample years (Chennai in rupees, Seattle in dollars).

## How I built it

It's a Manifest V3 Chrome extension written in TypeScript and built with Vite. Every model call goes through Firebase AI Logic. Where each job runs depends on how private its data is:

| Job | Where | Firebase AI Logic mode |
|---|---|---|
| Read orders off a shop's page | Gemini Nano | `ONLY_ON_DEVICE`, no fallback |
| Turn product names into labels ("Hyderabadi Chicken Dum Biryani" becomes biryani) | Gemini Nano | `ONLY_ON_DEVICE` |
| Turn a typed question into a query | Gemini Nano | `ONLY_ON_DEVICE` |
| Totals, fees, months, break-even prices | Plain code | none |
| Write the Wrapped from 14 approved facts | Gemini in the cloud | `ONLY_IN_CLOUD`, response schema, fallback model |

A few details that mattered:

- **Nothing made up gets counted.** Nano extracts orders from page text, and then each order is checked against that page: the total, at least one item and the date have to be printed there, and a fee has to sit inside that order's own part of the page. Anything that fails is dropped. Questions work the same way: the query Nano writes is checked against the words of the question, so a slip can't change the number.
- **Speed on an ordinary laptop.** My laptop is a 2022 i5 with integrated graphics. At first Nano took about 8 seconds per item. Asking for one short line per answer with a regex `responseConstraint`, streaming the output and keeping one warm session open while the start screen is up brought that down to about 1.3 seconds.
- **The privacy line is tested.** The cloud payload is a fixed list of 14 facts with money rounded. Unit tests check that no dates, order ids, shop names or item names can end up in it.
- **App Check.** Extension pages can't load reCAPTCHA, so the extension uses the App Check debug provider with a registered token.
- **If Nano isn't there,** item labels fall back to local rules rather than the cloud, unless the person opts in. Real order pages are never sent to the cloud. Only the made-up demo page may be, because it isn't anyone's data.

## Challenges I ran into

- **Every shop shows orders differently.** Swiggy has a clean JSON endpoint behind its website. Amazon needs its HTML read page by page. Blinkit lists no item names at all. Zomato's website stopped showing order history, so I dropped it. That's why there are two dedicated readers plus one general reader that Nano drives.
- **A small model can make up an order that looks right.** For a tool about money that's the worst possible bug, so nothing Nano reports counts until the page confirms it.
- **Making it look like something you'd keep.** My first version was a wall of text, and the second looked like every dashboard template. The version shipping now reads like a printed statement, with the receipt you tap printing right under the sentence it belongs to.

## Accomplishments that I'm proud of

- It's live on the Chrome Web Store, and it works on real accounts, not just the demo.
- On the sample year it finds ₹10,203 in fees across 236 orders, and every rupee of that is traceable to a line on an order.
- The cloud sees 14 rounded numbers. You can read exactly what was sent in the app.
- Gemini Nano runs fast enough on a mid-range laptop to read a full year.

## What I learned

On-device models are good at reading messy text when you keep their job small and check what they give you. The constrained one-line outputs did more for speed and reliability than any prompt change. I also stopped asking which model was better for a job and started asking how private its data was. That one question decided the whole hybrid split.

## What's next for Receipts

Right now Receipts is most useful in India, where the shops I could test show fees on their order lists. Next:

- **Read each order's receipt page,** not just the list. DoorDash, Uber Eats and Instacart put their fees there, which matters for US users.
- **Read emailed receipts.** Most apps email an itemised receipt with every fee, including orders placed on a phone. Nano could read those in a background Gmail tab you're already signed in to, which would make Receipts work for any app in any country.
- **Check fees at checkout,** so you see what this order adds to your year before you pay.
- **Get the beta shops checked** against real accounts.

## Built with

chrome-extension, typescript, vite, firebase, firebase-ai-logic, gemini-nano, gemini, firebase-app-check, canvas, vitest
