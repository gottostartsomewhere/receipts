# Receipts

**Every fee you paid on top, found on your laptop.**

Receipts is a Chrome extension that reads a year of your online orders and adds up every platform, delivery, packing, late night and handling fee you paid on top of what you bought. **Gemini Nano reads everything private on your laptop**, through Firebase AI Logic's on-device mode. The cloud only ever gets 14 rounded facts you approve, to write your year in review.

> In the sample year: ₹10,203 in fees across 275 orders, 5.2% of everything spent.

- **Install:** [Receipts on the Chrome Web Store](https://chromewebstore.google.com/detail/receipts-spending-calcula/hjdjokpenomjadikmdegkjhemcbmdmja)
- **Try it without any accounts:** pick a sample year (Chennai ₹ or Seattle $) or the bundled demo store on the start screen.
- Built for #BuildHybridAI with Gemini Nano and Firebase AI Logic. Apache 2.0.

**How the work is split**

| On this laptop (Gemini Nano, `ONLY_ON_DEVICE`) | In the cloud (Gemini, `ONLY_IN_CLOUD`) |
|---|---|
| Reading order pages, every order checked against the page | Writing the Wrapped |
| Labelling what you bought | From 14 rounded facts you see first |
| Understanding your questions (the answer is counted by code) | Through Firebase AI Logic with App Check |
| Constrained, streamed output: about 1.3 s an item on a 2022 laptop | A fallback model when one is busy |

## Why it matters: the fees you never see added up

Platform fees, delivery fees, packing charges, convenience fees, handling fees, small-order fees. Each one is small and shown late; together they are real money. India's consumer regulator named this "drip pricing" a banned dark pattern in 2023 and in 2026 fined nine platforms, including Zepto and BookMyShow. A LocalCircles survey found 68% of food-delivery app users have hit hidden charges. The US FTC now requires the full price up front for tickets and hotels.

Regulators are acting, but nobody can see their own total. Receipts adds it up: every fee, per kind and per app, read from your own order history on your own laptop. It would rather miss a fee than invent one: a fee only counts if it is printed inside that order's part of the page.

## What it does

- **Reads your shops.** Amazon.in, Amazon.com and Swiggy have dedicated readers. Flipkart, Myntra, Ajio, Tata CLiQ, Blinkit, JioMart, BookMyShow and Uber in India, and Walmart, Target, DoorDash, Uber Eats, Instacart, eBay and Etsy in the US are read by one generic reader: the order page opens in a background tab with your existing sign-in, the year is loaded, and Gemini Nano reads it on your laptop. Shops nobody has checked against a real account yet are marked beta.
- **Reads any other shop.** Open any order-history page, like Flipkart, Myntra, DoorDash or Walmart, and click the Receipts icon. Gemini Nano pulls the orders off that page on your laptop, and every order it reports is checked against the page text, so it cannot invent a purchase.
- **Understands what you bought.** Nano turns "Dindigul Chicken Dum Biryani" and "Lazeez Bhuna Murgh Biryani" into *biryani*, so the year adds up the way you think about it.
- **Writes your Wrapped.** Gemini in the cloud gets the rounded facts and writes the persona, roast and card lines.
- **Private cards.** Your regulars, priciest day, longest streak, late-night favourite and repeat buys are worked out and drawn on your laptop, with real names, and stamped "never left my laptop".
- **Ask your receipts.** "How much did I spend on biryani in March?" Nano turns the question into a small query on your laptop, the answer is counted from your orders, and the query is checked against your words so a slip cannot change the number.

## Why hybrid

Your order history says what you eat at 2am and where you live. Nobody should paste that into a chatbot to get a fun summary. So Receipts decides where each job runs by **how private its data is**:

| Job | Where it runs | Firebase AI Logic mode | Why |
|---|---|---|---|
| Understand every item ("Hyderabadi Chicken Dum Biryani" becomes *biryani, food delivery*) | Gemini Nano, on device | `ONLY_ON_DEVICE` | Item names are private, there are hundreds of them, and on-device inference is free. If Nano is missing, Receipts falls back to local rules instead of the cloud, unless you explicitly opt in. |
| Read orders off any shop's page | Gemini Nano, on device | `ONLY_ON_DEVICE`, no fallback | A whole order page is about as private as data gets. Every extracted order is checked against the page before it counts. |
| Answer your questions | Gemini Nano turns words into a query; code counts the answer | `ONLY_ON_DEVICE` | The question is personal and the answer must be exact, so the model never does the maths. |
| Add it all up: totals, favourites, late-night orders, busiest month | Plain code, on device | none | Arithmetic, no model needed. |
| Decide what may leave | On device | none | A fixed list of 14 facts. Money is rounded. No item list, dates, merchants or addresses. You review it first. |
| Write the Wrapped: persona, roast, card lines | Gemini in the cloud | `ONLY_IN_CLOUD` | Funny writing needs a bigger model, and a short anonymous summary is safe to send. |
| Draw the share cards | Canvas, on device | none | Images are made on your laptop. |

Every request that leaves the device is logged, with its exact contents, in the **What left this device** panel.

## How it uses Firebase

- **Firebase AI Logic** (`firebase/ai`) for every model call: three `ONLY_ON_DEVICE` Gemini Nano jobs (item labels, any-page order extraction, question parsing), each with a regex `responseConstraint` so Nano writes one short line per answer and streams it, and an `ONLY_IN_CLOUD` Gemini call with a response schema for the Wrapped, with a second model as fallback. See [`src/lib/firebase.ts`](src/lib/firebase.ts).
- **Speed on ordinary laptops.** Short constrained lines, streaming and a warm-up session took labelling on a 2022 i5 from about 8 seconds an item to about 1.3.
- **App Check** protects the Gemini API. MV3 extension pages cannot load reCAPTCHA, so the extension uses the App Check debug provider with a registered token.

## Run it

Requirements: Chrome 139+ on desktop with Gemini Nano available (check `chrome://on-device-internals`), Node 20+.

```bash
npm install
cp .env.example .env   # fill in your Firebase web config and App Check debug token
npm run build
```

Then open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and choose the `dist` folder. Click the Receipts icon.

### Trying it without your own accounts

- **Demo store** (selected by default): a made-up shop page bundled with the extension, with fees, a cancelled order, a returned order, an order from last year and a promo banner. Press **Read the demo store** and watch Gemini Nano read it, check every order and fee against the page, and leave out what does not belong. If your Chrome has no Nano, the cloud reads this page instead, because nothing on it is anyone's data; real order pages are never sent.
- **Sample years**: Chennai (₹) or Seattle ($), a full year of orders with realistic platform, delivery, packing and service fees.
- Then try **Ask your receipts**: "How much did I pay in fees?"

## Tests

```bash
npm test
```

The tests pin the privacy boundary: the cloud payload is a fixed list of facts, money is rounded, and no dates, order ids, merchants or item names can appear in it.

## License

Apache 2.0. See [LICENSE](LICENSE).
