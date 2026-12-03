// Fuel Log photo estimate: a tiny Cloudflare Worker between the app and the
// Claude API. The app (a public static site) can't hold the API key itself,
// so it POSTs the food photo here; this Worker adds the key (a Worker secret,
// never in the code), asks Claude for an estimate of the visible portion and
// its main components, and returns the totals plus that component list (the
// app shows it so grams can be corrected; it logs one entry for the dish).
//
// Request:  POST { image: <base64 JPEG/PNG/WebP, no data: prefix>, mediaType, hint?, lang? }
// Response: 200 { name, kcal, protein, carbs, fat, items: [{ name, grams, kcal, protein, carbs, fat }] }
//           (totals = sum of items; items may be empty, then totals stand alone)
//           422 { error: "not_food" } · 400 { error: "bad_request" } · 502 { error: "no_estimate" }
//
// Only the app's own origins may call it (browser CORS). That doesn't stop
// someone calling it from a script, so set a monthly spend limit for the API
// key in the Anthropic Console as the real cost cap.

import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";

const ALLOWED_ORIGINS = [
  "https://f-hanke.github.io",
  "http://localhost:8765", // local testing
];
const MEDIA_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_IMAGE_CHARS = 3_000_000; // ~2.2 MB of image; the app sends ~150 KB
const MAX_HINT_CHARS = 200;

const Item = z.object({
  name: z.string(),
  grams: z.number(),
  kcal: z.number(),
  protein: z.number(),
  carbs: z.number(),
  fat: z.number(),
});
const Estimate = z.object({
  is_food: z.boolean(),
  name: z.string(),
  kcal: z.number(),
  protein: z.number(),
  carbs: z.number(),
  fat: z.number(),
  items: z.array(Item),
});

const SYSTEM = `You estimate the nutrition of a meal from a photo, for a calorie tracking app.
Give ONE estimate for everything edible that is visible, as it would be eaten (the whole plate, bowl or item), not per 100 g.
Assume typical preparation, including the oil, butter, dressing or sauce that is usually used (restaurants often use more than home cooking), since users often can't know what went into their food.
If the user adds a note, it is information about this food (e.g. "half portion", "with cream sauce", "already ate half"); take it into account.
"name" is a short dish name (2-5 words) in the requested language.
kcal and grams of protein, carbs and fat are whole numbers for the whole portion.
Also list the main components in "items" (usually 1-6), each with its estimated weight in grams as eaten and its kcal, protein, carbs and fat for that weight, names in the requested language. Include hidden fat (cooking oil, butter, dressing, sauce) as its own item when it is likely there, so the user can see and correct it. A single item (e.g. a banana or a drink) is one entry. The items should add up to the totals.
If the photo does not show food or drink, set is_food to false, name to "", all numbers to 0 and items to [].`;

function corsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}
function json(body, status, origin) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders(origin) },
  });
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    if (!ALLOWED_ORIGINS.includes(origin)) return new Response("Forbidden", { status: 403 });
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(origin) });
    if (request.method !== "POST") return json({ error: "bad_request" }, 405, origin);

    let body;
    try { body = await request.json(); } catch { return json({ error: "bad_request" }, 400, origin); }
    const { image, mediaType, hint = "", lang = "de" } = body || {};
    if (typeof image !== "string" || !image || image.length > MAX_IMAGE_CHARS
        || !MEDIA_TYPES.includes(mediaType) || typeof hint !== "string") {
      return json({ error: "bad_request" }, 400, origin);
    }

    const note = hint.trim().slice(0, MAX_HINT_CHARS);
    const language = lang === "en" ? "English" : "German";
    const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });

    let response;
    try {
      response = await client.messages.parse({
        model: "claude-opus-5-5",
        max_tokens: 4000,
        system: SYSTEM,
        output_config: { effort: "low", format: zodOutputFormat(Estimate) },
        messages: [{
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: mediaType, data: image } },
            { type: "text", text: `Language for the name: ${language}.` + (note ? `\nUser's note about this food: ${note}` : "") },
          ],
        }],
      });
    } catch (error) {
      // Logged for `wrangler tail`; the app just gets a generic failure
      console.error("Claude API error", error instanceof Anthropic.APIError ? `${error.status} ${error.message}` : error);
      return json({ error: "no_estimate" }, 502, origin);
    }

    const est = response.parsed_output;
    if (response.stop_reason !== "end_turn" || !est) return json({ error: "no_estimate" }, 502, origin);
    if (!est.is_food) return json({ error: "not_food" }, 422, origin);

    const n = (v) => Math.max(0, Math.round(Number(v) || 0));
    const n1 = (v) => Math.max(0, Math.round((Number(v) || 0) * 10) / 10);
    const items = est.items
      .map((it) => ({ name: it.name.trim(), grams: n(it.grams), kcal: n(it.kcal), protein: n1(it.protein), carbs: n1(it.carbs), fat: n1(it.fat) }))
      .filter((it) => it.name && it.grams > 0)
      .slice(0, 10);
    // With components, the totals are their sum, so what the app shows adds up
    const sum = (k) => items.reduce((s, it) => s + it[k], 0);
    const totals = items.length
      ? { kcal: n(sum("kcal")), protein: n(sum("protein")), carbs: n(sum("carbs")), fat: n(sum("fat")) }
      : { kcal: n(est.kcal), protein: n(est.protein), carbs: n(est.carbs), fat: n(est.fat) };
    return json({ name: est.name.trim(), ...totals, items }, 200, origin);
  },
};
