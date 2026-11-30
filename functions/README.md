# The Wrapped function

One small server function, so the published extension carries no key.

Until now the extension called Gemini through Firebase AI Logic with an App Check debug token
built into it. Anyone who unpacks the extension can copy that token and use the project's Gemini
quota for anything they like. This function fixes that:

- The Gemini key lives here, as a secret. The extension never sees it.
- It accepts only the 14 rounded facts, checked by the same code the extension uses
  (`src/lib/wrapspec.ts`): no extra fields, no exact amounts, item labels of plain words only.
  So even someone calling it directly can only ever get a Wrapped back.
- Daily limits: 5 per install, 20 per network address, 3,000 for everyone.
- It stores nothing but those counters. Addresses are kept only as a salted hash for the day.

## Deploying it (about 15 minutes, once)

1. In the Firebase console, open project `receipts-943e9` and upgrade it to the Blaze plan
   (Cloud Functions need it). Set a budget alert straight away, for example ₹500 a month.
2. Firestore: create the database (production mode, region `asia-south1`).
3. Make a Gemini API key at aistudio.google.com/apikey, in the same Google Cloud project.
4. In a terminal:

```powershell
npm install -g firebase-tools
```

```powershell
firebase login
```

5. From the `receipts` folder, store the key as a secret (it asks you to paste it):

```powershell
firebase functions:secrets:set GEMINI_API_KEY
```

6. Deploy the function and the Firestore rules:

```powershell
firebase deploy --only functions,firestore:rules
```

7. It prints the function's URL. Put it in `.env` as `VITE_WRAP_URL=...`, delete the
   `VITE_APPCHECK_DEBUG_TOKEN` line, then `npm run build` and zip `dist` for the store.
8. In the Firebase console, App Check, Manage debug tokens: delete the old token, so the copy
   inside older versions of the extension stops working.

With no debug token, the build also drops the two things that called Gemini directly: the
"let the cloud label item names" option on laptops without Nano, and reading the demo store
without Nano. Sample years still work everywhere.
