// Offline test of the Worker: the Claude API is replaced by a fake fetch, so
// no key or network is needed. Checks the request we send and each response path.
import worker from "./src/index.js";

let lastApiBody = null;
let fakeReply = null;
globalThis.fetch = async (url, init) => {
  lastApiBody = JSON.parse(init.body);
  return new Response(JSON.stringify(fakeReply), { status: 200, headers: { "content-type": "application/json", "request-id": "req_test" } });
};
const reply = (obj, stop = "end_turn") => ({
  id: "msg_1", type: "message", role: "assistant", model: "claude-opus-5-5",
  content: [{ type: "text", text: JSON.stringify(obj) }], stop_reason: stop, stop_sequence: null,
  usage: { input_tokens: 1, output_tokens: 1 },
});
const env = { ANTHROPIC_API_KEY: "sk-test" };
const call = (body, origin = "https://f-hanke.github.io", method = "POST") =>
  worker.fetch(new Request("https://w.example/", { method, headers: { Origin: origin, "Content-Type": "application/json" }, body: method === "POST" ? JSON.stringify(body) : undefined }), env);

let fails = 0;
const check = (label, cond) => { console.log((cond ? "ok   " : "FAIL ") + label); if (!cond) fails++; };

fakeReply = reply({ is_food: true, name: "Hähnchen mit Reis", kcal: 693.4, protein: 55, carbs: 64, fat: 21, items: [] });
let r = await call({ image: "AAAA", mediaType: "image/jpeg", hint: "mit Sahnesoße", lang: "de" });
let j = await r.json();
check("200 with rounded estimate", r.status === 200 && j.kcal === 693 && j.name === "Hähnchen mit Reis");
const firstBody = lastApiBody;
check("no items -> empty list, model totals", Array.isArray(j.items) && j.items.length === 0);

fakeReply = reply({ is_food: true, name: "Hähnchen mit Reis", kcal: 700, protein: 55, carbs: 64, fat: 21, items: [
  { name: "Hähnchenbrust", grams: 150, kcal: 248, protein: 46.2, carbs: 0, fat: 5.4 },
  { name: "Reis", grams: 200.4, kcal: 260, protein: 5, carbs: 56, fat: 0.6 },
  { name: "Öl", grams: 10, kcal: 88, protein: 0, carbs: 0, fat: 10 },
  { name: "", grams: 5, kcal: 1, protein: 0, carbs: 0, fat: 0 },
] });
r = await call({ image: "AAAA", mediaType: "image/jpeg" });
j = await r.json();
check("items cleaned, totals = sum", j.items.length === 3 && j.items[1].grams === 200 && j.kcal === 596 && j.fat === 16);
check("CORS header", r.headers.get("Access-Control-Allow-Origin") === "https://f-hanke.github.io");
check("model + effort + schema sent", firstBody.model === "claude-opus-5-5" && firstBody.output_config.effort === "low" && firstBody.output_config.format.type === "json_schema");
check("image + hint sent", firstBody.messages[0].content[0].source.data === "AAAA" && firstBody.messages[0].content[1].text.includes("Sahnesoße"));
check("schema asks for items", JSON.stringify(firstBody.output_config.format.schema).includes('"items"'));

fakeReply = reply({ is_food: false, name: "", kcal: 0, protein: 0, carbs: 0, fat: 0, items: [] });
r = await call({ image: "AAAA", mediaType: "image/jpeg" });
check("not food -> 422", r.status === 422 && (await r.json()).error === "not_food");

fakeReply = reply({ is_food: true, name: "x", kcal: 1, protein: 1, carbs: 1, fat: 1, items: [] }, "max_tokens");
r = await call({ image: "AAAA", mediaType: "image/jpeg" });
check("cut off -> 502", r.status === 502);

r = await call({ image: "AAAA", mediaType: "image/jpeg" }, "https://evil.example");
check("foreign origin -> 403", r.status === 403);
r = await call(null, "https://f-hanke.github.io", "OPTIONS");
check("preflight -> 204", r.status === 204);
r = await call({ image: "", mediaType: "image/gif" });
check("bad input -> 400", r.status === 400);

process.exit(fails ? 1 : 0);
