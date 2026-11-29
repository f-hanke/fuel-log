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

fakeReply = reply({ is_food: true, name: "Hähnchen mit Reis", kcal: 693.4, protein: 55, carbs: 64, fat: 21 });
let r = await call({ image: "AAAA", mediaType: "image/jpeg", hint: "mit Sahnesoße", lang: "de" });
let j = await r.json();
check("200 with rounded estimate", r.status === 200 && j.kcal === 693 && j.name === "Hähnchen mit Reis");
check("CORS header", r.headers.get("Access-Control-Allow-Origin") === "https://f-hanke.github.io");
check("model + effort + schema sent", lastApiBody.model === "claude-opus-5-5" && lastApiBody.output_config.effort === "low" && lastApiBody.output_config.format.type === "json_schema");
check("image + hint sent", lastApiBody.messages[0].content[0].source.data === "AAAA" && lastApiBody.messages[0].content[1].text.includes("Sahnesoße"));

fakeReply = reply({ is_food: false, name: "", kcal: 0, protein: 0, carbs: 0, fat: 0 });
r = await call({ image: "AAAA", mediaType: "image/jpeg" });
check("not food -> 422", r.status === 422 && (await r.json()).error === "not_food");

fakeReply = reply({ is_food: true, name: "x", kcal: 1, protein: 1, carbs: 1, fat: 1 }, "max_tokens");
r = await call({ image: "AAAA", mediaType: "image/jpeg" });
check("cut off -> 502", r.status === 502);

r = await call({ image: "AAAA", mediaType: "image/jpeg" }, "https://evil.example");
check("foreign origin -> 403", r.status === 403);
r = await call(null, "https://f-hanke.github.io", "OPTIONS");
check("preflight -> 204", r.status === 204);
r = await call({ image: "", mediaType: "image/gif" });
check("bad input -> 400", r.status === 400);

process.exit(fails ? 1 : 0);
