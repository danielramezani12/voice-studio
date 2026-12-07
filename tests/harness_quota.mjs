// "Go on with Gemini when the daily quota is full" (alwaysAudio, default on; 2026-12-07c, styles changed in 07h:
// never offline). Fake Gemini with daily quotas (429 PerDay):
//  1) text model full on both keys -> a backup Gemini text model writes the styles, audio made, no offline styles
//  1b) every text model full -> waits for the quota reset, then styles with Gemini
//  2) main TTS model full on both keys -> the model list is read and a backup TTS model (same voice) makes the audio
//  3) every TTS model full -> waits for the quota reset, then goes on by itself
//  4) Gemini busy (503) for styles -> NOT READY and «تلاش دوباره», never offline
import fs from "node:fs";
import vm from "node:vm";
const [, , htmlPath, srcPath] = process.argv;
const html = fs.readFileSync(htmlPath, "utf8");
const code = html.slice(html.lastIndexOf("<script>") + 8, html.lastIndexOf("</script>"));
const els = {}, shown = [];
const mk = (id) => {
  const o = { id, value: "", checked: false, hidden: false, disabled: false, className: "", dataset: {}, style: {}, children: [], _html: "", _text: "",
    appendChild(c) { this.children.push(c); return c; }, querySelector() { return this._q ??= mk(id + "_q"); }, select() {}, addEventListener() {}, remove() {}, click() {} };
  Object.defineProperty(o, "innerHTML", { get() { return this._html; }, set(v) { this._html = v; this.children = []; this._q = undefined; } });
  Object.defineProperty(o, "textContent", { get() { return this._text; }, set(v) { this._text = v; if (id === "convStatus" || id === "audioStatus") shown.push(v); } });
  return o;
};
const el = (id) => els[id] ??= mk(id);
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? "ok   " : "FAIL ") + msg); if (!cond) fails++; };
const rate = 24000;
function speechPcm(words) {
  const secs = words / 165 * 60, total = Math.round((0.5 + secs + 0.8) * rate), x = new Int16Array(total);
  for (let i = Math.round(0.5 * rate), n = Math.round(secs * rate), e = i + n; i < e; i++) x[i] = Math.round(9000 * Math.sin(i * 0.06));
  return Buffer.from(x.buffer).toString("base64");
}
const daily = (model) => ({ ok: false, status: 429, text: async () => JSON.stringify({ error: { code: 429, message: `Quota exceeded, limit: 10, model: ${model}`, status: "RESOURCE_EXHAUSTED",
  details: [{ "@type": "type.googleapis.com/google.rpc.QuotaFailure", violations: [{ quotaId: "GenerateRequestsPerDayPerProjectPerModel-FreeTier", quotaValue: "10" }] }, { "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "40s" }] } }) });
let full = new Set(), busyText = false, listCalls = 0, waited = false;
const calls = [];
const fakeFetch = async (url, opt = {}) => {
  if (/\/models\?/.test(url)) { listCalls++; return { ok: true, status: 200, text: async () => JSON.stringify({ models: [
    { name: "models/gemini-3.8-flash" }, { name: "models/gemini-3.5-flash-lite" }, { name: "models/gemini-3.5-flash" }, { name: "models/gemini-embedding-002", supportedGenerationMethods: ["embedContent"] }, { name: "models/gemini-3.8-flash-tts" }, { name: "models/gemini-3.5-pro-tts" }, { name: "models/gemini-3.5-flash-tts" }] }) }; }
  const model = (url.match(/models\/([^:?]+):/) || [])[1], key = opt.headers["x-goog-api-key"], body = JSON.parse(opt.body);
  calls.push(`${model}@${key}`);
  if (full.has(model) && !waited) return daily(model);
  if (/tts/.test(model)) {
    const txt = body.contents[0].parts.map(p => p.text).join(" ");
    return { ok: true, status: 200, text: async () => JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { data: speechPcm(ctx.__api.wordsIn(txt)) } }] } }] }) };
  }
  if (busyText) return { ok: false, status: 503, text: async () => "overloaded" };
  const sk = body.contents[0].parts[0].text.split("<<<\n")[1].split("\n>>>")[0];
  const lines = sk.split("\n"), out = [lines[0], "# style: engaged documentary narrator, steady pace, lightly energetic", ...lines.slice(1).filter(l => l.trim())];
  return { ok: true, status: 200, text: async () => JSON.stringify({ candidates: [{ content: { parts: [{ text: out.join("\n") }] } }] }) };
};
const ctx = { console, atob, btoa, Blob, URL, crypto, TextEncoder, Intl, fetch: fakeFetch,
  setTimeout: (f, ms) => { if (ms >= 1000 && ms <= 30000 && full.size > 1) waited = true; f(); return 0; }, setInterval: () => 1, clearInterval() {},
  document: { getElementById: el, createElement: () => mk("t" + Math.random()), body: { appendChild() {} } },
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  navigator: {}, window: {}, location: { protocol: "file:", pathname: "/" } };
vm.createContext(ctx);
vm.runInContext(code + "\n;globalThis.__api = { run, check, wordsIn, audio, audioFail, clearDay: () => dayFull.clear(), resetAlts: () => { modelList = null; } };", ctx);
const api = ctx.__api;
const src = fs.readFileSync(srcPath, "utf8");
const setup = () => {
  el("src").value = src; el("key").value = "K1"; el("key2").value = "K2"; el("kind").value = "auto"; el("partMin").value = "1.5"; el("episode").value = "q";
  el("textModel").value = "gemini-3.8-flash"; el("ttsModel").value = "gemini-3.8-flash-tts";
  el("alwaysAudio").checked = true; el("autoAudio").checked = true; el("fixSpeed").checked = true; el("targetWpm").value = "165"; el("trimPauses").checked = true; el("maxPause").value = "0.8"; el("cleanEdges").checked = true;
  for (const k of Object.keys(api.audio)) delete api.audio[k]; for (const k of Object.keys(api.audioFail)) delete api.audioFail[k];
  calls.length = 0; shown.length = 0; api.clearDay(); waited = false;
};
const parts = () => api.check("", el("out").value).parts;

// 1) text model daily-full on both keys
setup(); full = new Set(["gemini-3.8-flash"]);
await api.run(true);
const n1 = parts().length;
ok(parts().every(p => !p.offline && !p.pending && p.styleModel === "gemini-3.5-flash") && Object.keys(api.audio).length === n1, `text quota full: all ${n1} parts styled by the backup Gemini model gemini-3.5-flash (not lite, not embedding), all audio made`);
ok(calls.filter(c => c.startsWith("gemini-3.8-flash@")).length === 2 && !calls.some(c => /lite|embedding/.test(c)), `main text model tried once per key, then only the backup (${calls.filter(c => c.startsWith("gemini-3.8-flash@")).length})`);
ok(!/بدون اینترنت/.test(el("convStatus").textContent) && /style با مدل پشتیبان/.test(el("summary").innerHTML), "never offline; the summary names the backup style model");

// 1b) every text model full -> wait for the reset, then Gemini styles
setup(); full = new Set(["gemini-3.8-flash", "gemini-3.5-flash", "gemini-3.5-flash-lite"]);
await api.run(true);
ok(waited && parts().every(p => !p.offline && !p.pending) && Object.keys(api.audio).length === parts().length, "all text models full: waited for the reset, then styled with Gemini and made every file");
ok(shown.some(t => /مدل های متنی/.test(t) && /به وقت ایران/.test(t)), "the wait says it is the text models and shows the reset time in Iran");

// 2) main TTS model full on both keys -> backup TTS model
setup(); full = new Set(["gemini-3.8-flash-tts"]);
await api.run(true);
const models = new Set(Object.values(api.audio).map(a => a.model));
ok(Object.keys(api.audio).length === parts().length && models.size === 1 && models.has("gemini-3.5-flash-tts"), `TTS quota full: every file made with the backup model (${[...models].join(",")})`);
ok(listCalls === 1 && calls.filter(c => c.startsWith("gemini-3.8-flash-tts@")).length === 2, `model list read once; main TTS tried once per key (${calls.filter(c => c.startsWith("gemini-3.8-flash-tts@")).length})`);
ok(/مدل پشتیبان/.test(el("summary").innerHTML) && parts().every(p => !p.offline), "summary warns about the backup model; styles from Gemini");

// 3) every TTS model full -> wait for the reset, then go on
setup(); api.resetAlts(); full = new Set(["gemini-3.8-flash-tts", "gemini-3.5-flash-tts", "gemini-3.5-pro-tts"]);
await api.run(true);
ok(waited && Object.keys(api.audio).length === parts().length, `all TTS full: waited for the reset and then made all ${Object.keys(api.audio).length} files`);
ok(shown.some(t => /ادامه می دهد/.test(t) && /به وقت ایران/.test(t)), "the wait shows the reset time in Iran");

// 4) Gemini busy for styles (503 x5) -> NOT READY and «تلاش دوباره», never offline
setup(); full = new Set(); busyText = true;
await api.run(true);
ok(parts().every(p => p.pending && !p.offline) && !Object.keys(api.audio).length && el("btnRetry").hidden === false, "503 on styles: NOT READY with «تلاش دوباره», no offline styles");
busyText = false;

// 5) option off: old behaviour (NOT READY, stop on daily quota)
setup(); el("alwaysAudio").checked = false; full = new Set(["gemini-3.8-flash"]);
await api.run(true);
ok(/سقف روزانه/.test(el("convStatus").textContent) && !Object.keys(api.audio).length, "option off: daily quota stops the job, nothing made");

// 6) 2026-12-07e: the "daily quota full" marks survive a reload, stored by the key's last 6 characters only
{
  const mem = {}, mkctx = () => { const e = {}; const g = (id) => e[id] ??= { id, value: "", checked: false, dataset: {}, style: {}, appendChild() {}, querySelector() { return g(id + "q"); }, addEventListener() {}, select() {} };
    return { console, Intl, setTimeout: () => 0, setInterval: () => 1, clearInterval() {}, fetch: async () => ({ ok: false, status: 500, text: async () => "" }), document: { getElementById: g, createElement: () => g("x" + Math.random()), body: { appendChild() {} } },
      localStorage: { getItem: (k) => k in mem ? mem[k] : null, setItem: (k, v) => { mem[k] = String(v); }, removeItem() {} }, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} }, navigator: {}, window: {}, location: { protocol: "file:", pathname: "/" } }; };
  mem["br-vs:key"] = JSON.stringify("AAAAAAAAAAAAkey111111"); mem["br-vs:key2"] = JSON.stringify("BBBBBBBBBBBBkey222222");
  let c = mkctx(); vm.createContext(c); vm.runInContext(code + ";globalThis.t={dayFull,dayFullSave,isDayFull};", c);
  c.t.dayFull.set("AAAAAAAAAAAAkey111111|gemini-3.8-flash", Date.now()); c.t.dayFullSave();
  const stored = mem["br-vs:dayFull"];
  c = mkctx(); vm.createContext(c); vm.runInContext(code + ";globalThis.t={dayFull,dayFullSave,isDayFull};", c);
  ok(!stored.includes("AAAAAAAAAAAA") && c.t.isDayFull("AAAAAAAAAAAAkey111111", "gemini-3.8-flash") && !c.t.isDayFull("BBBBBBBBBBBBkey222222", "gemini-3.8-flash"), "daily-full mark kept after a reload (key tail only, other key untouched)");
}
console.log(fails ? `${fails} FAILED` : "all passed");
process.exitCode = fails ? 1 : 0;
