// Simulates Gemini overload (503): retries with a live status, then stop with a "Try again" button (never an automatic offline version).
// Scenarios: ok | all-busy (every call 503) | busy-then-ok (two 503s, then an answer)
//   | hang-then-ok (first request never answers: cancelled after the time limit and tried again)
//   | no-thinking (the model refuses thinkingConfig with 400: sent again without it, not counted as an attempt)
//   | daily-both (two keys, both 429 with the daily quota: stops after one request per key, says when it resets)
//   | daily-key1 (two keys, the first 429 daily, the second answers) | minute-then-ok (one key, 429 per minute with retryDelay 20s, then ok)
import fs from "node:fs";
import vm from "node:vm";
const [, , htmlPath, srcPath, scenario] = process.argv;
const html = fs.readFileSync(htmlPath, "utf8");
const code = html.slice(html.lastIndexOf("<script>") + 8, html.lastIndexOf("</script>"));
const els = {};
const el = (id) => els[id] ??= { id, value: "", checked: false, textContent: "", innerHTML: "", hidden: false, disabled: false, className: "", dataset: {}, style: {}, appendChild() {}, querySelector() { return el(id + "_q"); }, select() {}, addEventListener() {} };
el("fullStory").checked = true; el("kind").value = "auto"; el("partMin").value = "1.5";
el("key").value = "FAKE"; el("textModel").value = "gemini-3.8-flash"; el("ttsModel").value = "gemini-3.8-flash-tts";
el("src").value = fs.readFileSync(srcPath, "utf8");
const calls = [], keysSeen = [], waits = [];
const goodText = (body) => {
  // return the skeleton with every block given the base style (valid output)
  const sk = body.contents[0].parts[0].text.split("<<<\n")[1].split("\n>>>")[0];
  const out = [];
  for (const line of sk.split("\n")) {
    if (line.startsWith("===")) { out.push(line, "# style: engaged documentary narrator, steady pace, lightly energetic"); continue; }
    if (line.trim()) out.push(line.replace(/^\[[^\]]+\]\s*/, "").replace(/\bDVDs\b/, "D-V-Ds"));
  }
  return out.join("\n");
};
const fakeFetch = async (url, opt = {}) => {
  const model = (url.match(/models\/([^:?]+):/) || [])[1];
  if (/\/models\?/.test(url)) {
    calls.push("LIST");
    return { ok: true, status: 200, json: async () => ({ models: [
      { name: "models/gemini-3.8-flash", supportedGenerationMethods: ["generateContent"] },
      { name: "models/gemini-3.8-flash-tts", supportedGenerationMethods: ["generateContent"] },
      { name: "models/gemini-3.5-flash", supportedGenerationMethods: ["generateContent"] },
      { name: "models/gemini-4-argon", supportedGenerationMethods: ["generateContent"] },
      { name: "models/text-embedding-005", supportedGenerationMethods: ["embedContent"] },
    ] }) };
  }
  calls.push(model);
  const n = calls.filter(c => c !== "LIST").length;
  const busy = scenario === "all-busy" || (scenario === "busy-then-ok" && n <= 2);
  const body0 = JSON.parse(opt.body);
  if (scenario === "hang-then-ok" && n === 1) return new Promise((_, rej) => { opt.signal.addEventListener("abort", () => rej(Object.assign(new Error("aborted"), { name: "AbortError" }))); setImmediate(() => timers.pop()()); });
  if (scenario === "no-thinking" && body0.generationConfig?.thinkingConfig) return { ok: false, status: 400, text: async () => '{"error":{"code":400,"message":"Thinking level is not supported for this model.","status":"INVALID_ARGUMENT"}}' };
  const keyUsed = opt.headers?.["x-goog-api-key"]; keysSeen.push(keyUsed);
  const q429 = (id, delay) => ({ ok: false, status: 429, text: async () => JSON.stringify({ error: { code: 429, message: `Quota exceeded for metric: generate_content_free_tier_requests, limit: 20, model: ${model}\nPlease retry in ${delay}s.`, status: "RESOURCE_EXHAUSTED", details: [
    { "@type": "type.googleapis.com/google.rpc.QuotaFailure", violations: [{ quotaId: id, quotaValue: "20" }] }, { "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: delay + "s" }] } }) });
  if (scenario === "daily-both" || (scenario === "daily-key1" && keyUsed === "FAKE")) return q429("GenerateRequestsPerDayPerProjectPerModel-FreeTier", 31);
  if (scenario === "minute-then-ok" && n === 1) return q429("GenerateRequestsPerMinutePerProjectPerModel-FreeTier", 20);
  if (busy) return { ok: false, status: 503, text: async () => '{"error":{"code":503,"message":"The model is overloaded.","status":"UNAVAILABLE"}}' };
  const body = JSON.parse(opt.body);
  return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: goodText(body) }] } }] }) };
};
const withText = (f) => async (...a) => { const r = await f(...a); return r.text ? r : { ...r, text: async () => JSON.stringify(await r.json()) }; };
// the request time limit (a long timer) only fires when the fake request "hangs"; short waits run at once
const timers = [];
const ctx = { console, fetch: withText(fakeFetch), atob, Blob, URL, crypto, AbortController, clearTimeout() {}, setTimeout: (f, ms) => { if (ms >= 100000) timers.push(f); else { if (ms >= 1000) waits.push(ms / 1000); f(); } return 0; }, setInterval: () => 1, clearInterval() {},
  document: { getElementById: el, createElement: () => el("t" + Math.random()), body: { appendChild() {} } },
  localStorage: { getItem: () => null, setItem() {} }, navigator: {}, window: {} };
vm.createContext(ctx);
vm.runInContext(code + "\n;globalThis.__run = run;", ctx);
// record every status line shown to the user
const shown = [];
let convText = ""; Object.defineProperty(el("convStatus"), "textContent", { get: () => convText, set: (v) => { convText = v; shown.push(v); } });
// the page restores saved values on start; set the test inputs afterwards
el("src").value = fs.readFileSync(srcPath, "utf8"); el("key").value = "FAKE"; el("autoAudio").checked = false;
el("key2").value = /^daily/.test(scenario) ? "FAKE2" : "";
el("alwaysAudio").checked = false;   // these scenarios test the retries themselves; harness_quota.mjs tests "audio no matter what"
el("textModel").value = "gemini-3.8-flash"; el("ttsModel").value = "gemini-3.8-flash-tts";
await ctx.__run(true);
console.log(`scenario=${scenario}`);
console.log("calls:", calls.join(" "));
console.log("status:", els.convStatus.className, "|", els.convStatus.textContent.replace(/\n/g, " / "));
console.log("retry button shown:", el("btnRetry").hidden === false);
console.log("offline used:", /بدون اینترنت\)/.test(els.convStatus.textContent) || false);
const live = shown.filter(t => /تلاش .* از ۵/.test(t));
console.log("live status samples:"); [...new Set(live.map(t => t.split("\n").pop().replace(/کل زمان: .*/, "")))].slice(0, 6).forEach(t => console.log("   " + t));
console.log("output parts:", (els.out.value.match(/^=== .*/gm) || []).join(", "), "| blocks:", (els.out.value.match(/^# style:/gm) || []).length);
if (scenario === "hang-then-ok") console.log("hang:", calls.length === 2 && shown.some(t => /بدون جواب بعد از ۱۵۰ ثانیه/.test(t)) ? "cancelled after 150 s and answered on attempt 2" : "FAILED");
if (scenario === "no-thinking") console.log("no-thinking:", calls.length === 2 && (els.out.value.match(/^# style:/gm) || []).length > 0 && !shown.some(t => /تلاش ۲ از ۵/.test(t)) ? "sent again without thinkingConfig, not counted as an attempt" : "FAILED");
if (scenario === "daily-both") console.log("daily-both:", calls.length === 2 && keysSeen.join() === "FAKE,FAKE2" && /سقف روزانه/.test(els.convStatus.textContent) && /به وقت ایران/.test(els.convStatus.textContent) && el("btnRetry").hidden === false && !waits.length ? "stopped after one request per key, reset time shown" : "FAILED");
if (scenario === "daily-key1") console.log("daily-key1:", keysSeen[0] === "FAKE" && keysSeen.slice(1).every(k => k === "FAKE2") && (els.out.value.match(/^# style:/gm) || []).length > 0 && !waits.length ? "moved to key 2 at once and stayed there" : "FAILED");
if (scenario === "minute-then-ok") console.log("minute-then-ok:", calls.length === 2 && waits[0] >= 22 && shown.some(t => /سقف در دقیقه/.test(t)) ? `waited ${waits[0]} s (server retryDelay), answered on attempt 2` : "FAILED");
