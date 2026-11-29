// Fuel Log photo estimate: a tiny Cloudflare Worker between the app and the
// Claude API. The app (a public static site) can't hold the API key itself,
// so it POSTs the food photo here; this Worker adds the key (a Worker secret,
// never in the code), asks Claude for ONE overall estimate of the visible
// portion, and returns { name, kcal, protein, carbs, fat }.
//
// Request:  POST { image: <base64 JPEG/PNG/WebP, no data: prefix>, mediaType, hint?, lang? }
// Response: 200 { name, kcal, protein, carbs, fat }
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

const Estimate = z.object({
  is_food: z.boolean(),
  name: z.string(),
  kcal: z.number(),
  protein: z.number(),
  carbs: z.number(),
  fat: z.number(),
});

const SYSTEM = `You estimate the nutrition of a meal from a photo, for a calorie tracking app.
Give ONE estimate for everything edible that is visible, as it would be eaten (the whole plate, bowl or item), not per 100 g.
Assume typical preparation, including the oil, butter, dressing or sauce that is usually used (restaurants often use more than home cooking), since users often can't know what went into their food.
If the user adds a note, it is information about this food (e.g. "half portion", "with cream sauce", "already ate half"); take it into account.
"name" is a short dish name (2-5 words) in the requested language.
kcal and grams of protein, carbs and fat are whole numbers for the whole portion.
If the photo does not show food or drink, set is_food to false, name to "", and all numbers to 0.`;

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
    return json({ name: est.name.trim(), kcal: n(est.kcal), protein: n(est.protein), carbs: n(est.carbs), fat: n(est.fat) }, 200, origin);
  },
};
