// Receipts' one server function: writes a Wrapped from the 14 rounded facts the person approved.
//
// It exists so the published extension carries no key. The Gemini key lives here as a secret,
// and the function accepts nothing but the facts (checked by the same code the extension uses),
// so the key can't be borrowed for any other prompt. Each install, each network address and the
// whole service get a daily limit. Nothing is stored except those counters, and addresses are
// kept only as a salted hash for the day.

import { createHash } from "node:crypto";
import { initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { defineSecret } from "firebase-functions/params";
import { onRequest } from "firebase-functions/v2/https";
import { BadFacts, checkFacts, WRAP_RESPONSE_SCHEMA, WRAP_SYSTEM_PROMPT, wrapPrompt } from "./wrapspec.js";

initializeApp();
const GEMINI_API_KEY = defineSecret("GEMINI_API_KEY");

const MODELS = ["gemini-3.5-flash-lite", "gemini-3.8-flash"];
const LIMITS = { install: 5, address: 20, everyone: 3000 };

/** Counts one request against today's limits; false if any limit is already reached. */
async function withinLimits(install: string, address: string): Promise<boolean> {
  const db = getFirestore();
  const day = new Date().toISOString().slice(0, 10);
  const hashed = createHash("sha256").update(`${day}:${address}`).digest("hex").slice(0, 32);
  const docs = {
    everyone: db.doc(`limits/${day}`),
    install: db.doc(`limits/${day}/installs/${install}`),
    address: db.doc(`limits/${day}/addresses/${hashed}`),
  };
  return db.runTransaction(async (tx) => {
    const [all, one, addr] = await Promise.all([tx.get(docs.everyone), tx.get(docs.install), tx.get(docs.address)]);
    const n = (s: FirebaseFirestore.DocumentSnapshot) => (s.get("n") as number | undefined) ?? 0;
    if (n(all) >= LIMITS.everyone || n(one) >= LIMITS.install || n(addr) >= LIMITS.address) return false;
    for (const d of Object.values(docs)) tx.set(d, { n: FieldValue.increment(1) }, { merge: true });
    return true;
  });
}

async function askGemini(key: string, prompt: string): Promise<{ data: unknown; model: string }> {
  let last = "";
  for (const model of MODELS) {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: WRAP_SYSTEM_PROMPT }] },
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: "application/json", responseSchema: WRAP_RESPONSE_SCHEMA, temperature: 1, maxOutputTokens: 1200 },
      }),
      signal: AbortSignal.timeout(35_000),
    }).catch((e: unknown) => ({ ok: false, status: 504, text: async () => String(e) }) as Response);
    if (res.ok) {
      const body = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
      const text = body.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
      return { data: JSON.parse(text), model };
    }
    last = `${model}: ${res.status}`;
    if (![429, 500, 503, 504].includes(res.status)) break; // only overload is worth trying the next model for
  }
  throw new Error(last);
}

export const wrapped = onRequest(
  { secrets: [GEMINI_API_KEY], region: "asia-south1", maxInstances: 5, timeoutSeconds: 90, memory: "256MiB" },
  async (req, res) => {
    // Only Receipts itself, running as an extension, is let in by the browser.
    const origin = String(req.headers.origin ?? "");
    if (origin.startsWith("chrome-extension://")) {
      res.set("Access-Control-Allow-Origin", origin);
      res.set("Vary", "Origin");
    }
    if (req.method === "OPTIONS") {
      res.set("Access-Control-Allow-Methods", "POST");
      res.set("Access-Control-Allow-Headers", "content-type");
      res.status(204).send("");
      return;
    }
    if (req.method !== "POST") {
      res.status(405).send("POST only");
      return;
    }

    let facts;
    try {
      facts = checkFacts(req.body?.facts);
    } catch (e) {
      res.status(400).send(e instanceof BadFacts ? `Not a set of Wrapped facts: ${e.message}` : "Bad request");
      return;
    }
    const install = String(req.body?.install ?? "");
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(install)) {
      res.status(400).send("Bad install id");
      return;
    }
    if (!(await withinLimits(install, req.ip ?? "unknown"))) {
      res.status(429).send("Daily limit reached");
      return;
    }

    try {
      const { data, model } = await askGemini(GEMINI_API_KEY.value(), wrapPrompt(facts));
      res.json({ ...(data as object), model });
    } catch (e) {
      console.error("wrapped failed", e);
      res.status(503).send("Gemini is busy. Try again in a minute, or keep it local.");
    }
  },
);
