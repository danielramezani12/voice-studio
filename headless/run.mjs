// Voice Studio without a browser: the same page script (index.html), the same Gemini calls, styles,
// speed adjustment and checks, driven from Node. Used by the Blast Radius GitHub Action (voice.yml).
//
//   GEMINI_API_KEY=... node headless/run.mjs --long script.md [--shorts shorts.md] --out voice/ \
//       --episode 05-slug [--target 170] [--style "overall style line"] [--detailed] [--fake]
//
// Writes 1.wav, 2.wav ... for the long video and short1.wav ... for the Shorts into --out, and a
// voice-report.json next to them. Exit code 1 when any part could not be made.
// --fake uses a built-in fake Gemini (tone bursts), for tests without a key or network.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith("--")) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith("--") ? all[i + 1] : true]);
  return acc;
}, []));
const here = path.dirname(fileURLToPath(import.meta.url));
const htmlPath = args.html || path.join(here, "..", "index.html");
const outDir = args.out || "voice";
const target = String(args.target || 170);
const FAKE = !!args.fake;
const ONLY_MISSING = !!args["only-missing"];
// length of an existing 16-bit PCM wav (the files this script writes), for the report
function secondsOf(file) {
  const b = fs.readFileSync(file);
  const rate = b.readUInt32LE(24), channels = b.readUInt16LE(22) || 1;
  let o = 12; while (o + 8 <= b.length) { const id = b.toString("ascii", o, o + 4), size = b.readUInt32LE(o + 4); if (id === "data") return { seconds: Number((size / (rate * 2 * channels)).toFixed(1)) }; o += 8 + size + (size & 1); }
  return { seconds: 0 };
}
const key = process.env.GEMINI_API_KEY || (FAKE ? "FAKE" : "");
if (!key) { console.error("GEMINI_API_KEY is not set"); process.exit(2); }
if (!args.long && !args.shorts) { console.error("give --long and/or --shorts"); process.exit(2); }

const html = fs.readFileSync(htmlPath, "utf8");
const code = html.slice(html.lastIndexOf("<script>") + 8, html.lastIndexOf("</script>"));

// ---- a small fake DOM: every element the page asks for exists and keeps its value
const els = {};
const log = (id, v) => { if (v && (id === "convStatus" || id === "audioStatus" || id === "ghStatus")) console.log(`[${id}] ${String(v).replace(/\n/g, " | ")}`); };
const mk = (id) => {
  const o = { id, value: "", checked: false, hidden: false, disabled: false, className: "", dataset: {}, style: {}, children: [], _html: "", _text: "",
    appendChild(c) { this.children.push(c); return c; }, querySelector() { return this._q ??= mk(id + "_q"); }, querySelectorAll() { return []; },
    select() {}, addEventListener() {}, removeEventListener() {}, remove() {}, click() {}, focus() {}, setAttribute() {}, scrollIntoView() {} };
  Object.defineProperty(o, "innerHTML", { get() { return this._html; }, set(v) { this._html = v; this.children = []; this._q = undefined; } });
  Object.defineProperty(o, "textContent", { get() { return this._text; }, set(v) { if (v !== this._text) log(id, v); this._text = v; } });
  return o;
};
const el = (id) => els[id] ??= mk(id);
const memory = () => { const m = new Map(); return { getItem: (k) => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };

// ---- optional fake Gemini
function tonePcm(words) {
  const rate = 24000, secs = words / 200 * 60, pauses = Math.floor(words / 12);
  const total = Math.round((0.7 + secs + pauses * 0.6 + 1.2) * rate), x = new Int16Array(total);
  let o = Math.round(0.7 * rate); const chunk = secs / (pauses + 1);
  for (let k = 0; k <= pauses; k++) {
    const n = Math.round(chunk * rate);
    for (let i = 0; i < n; i++) x[o + i] = Math.round(9000 * Math.sin(i * 0.06) * (0.6 + 0.4 * Math.sin(i * 0.0011)));
    o += n + Math.round(0.6 * rate);
  }
  return Buffer.from(x.buffer).toString("base64");
}
const json = (obj) => ({ ok: true, status: 200, json: async () => obj, text: async () => JSON.stringify(obj) });
async function fakeFetch(url, opt = {}) {
  const model = (url.match(/models\/([^:?]+):/) || [])[1] || "";
  if (!opt.body) return json({ models: [{ name: "models/gemini-3.8-flash" }, { name: "models/gemini-3.8-flash-tts" }] });
  const body = JSON.parse(opt.body);
  if (/tts/.test(model)) {
    const txt = body.contents[0].parts.map(p => p.text).join(" ");
    return json({ candidates: [{ content: { parts: [{ inlineData: { data: tonePcm(ctx.__api.wordsIn(txt)) } }] } }] });
  }
  const prompt = body.contents[0].parts[0].text;
  const sk = prompt.split("<<<\n")[1].split("\n>>>")[0];
  const lines = sk.split("\n"), out = [lines[0], "# style: engaged documentary narrator, steady pace, lightly energetic"];
  for (const l of lines.slice(1)) if (l.trim()) out.push(l);
  return json({ candidates: [{ content: { parts: [{ text: out.join("\n") }] } }] });
}

const ctx = {
  console, atob, btoa, Blob, URL, crypto, TextEncoder, TextDecoder, AbortController, AbortSignal, Headers, Request, Response, FormData,
  performance, structuredClone, queueMicrotask, setTimeout, clearTimeout, setInterval, clearInterval,
  fetch: FAKE ? fakeFetch : (...a) => fetch(...a),
  document: { getElementById: el, createElement: () => mk("t" + Math.random()), body: { appendChild() {} }, addEventListener() {}, visibilityState: "visible" },
  localStorage: memory(), sessionStorage: memory(),
  navigator: { onLine: true }, window: { addEventListener() {} }, location: { protocol: "https:", pathname: "/", reload() {} },
  addEventListener() {}, alert() {}, confirm: () => true,
};
vm.createContext(ctx);
vm.runInContext(code + "\n;globalThis.__api = { run, retryStyles, makeAudio, check, wordsIn, audio, audioFail };", ctx);
const api = ctx.__api;
// One voice model for the whole episode: never fall back to another TTS model when the chosen one is out of
// quota (a different model sounds different); wait for the quota reset instead. Text models may still fall back.
vm.runInContext(`{ const orig = altModels; altModels = async (main, kind) => kind === "tts" ? [] : orig(main, kind); }`, ctx);
// In CI there is no point sleeping until the daily reset (up to a day; the job times out first and the log says nothing):
// when every model's daily quota is full, stop at once with the clear "daily quota full, opens again at ..." error.
vm.runInContext(`waitForReset = async (ui, kind = "tts") => { throw dailyError(kind === "tts" ? $("ttsModel").value.trim() : "متنی (style)", apiKeys().length, ""); };`, ctx);
el("key").value = key; el("key2").value = process.env.GEMINI_API_KEY_2 || "";
el("textModel").value = args.textModel || "gemini-3.8-flash"; el("ttsModel").value = args.ttsModel || "gemini-3.8-flash-tts";
if (args["list-models"]) {
  const all = await vm.runInContext("listModels()", ctx);
  console.log("TTS models on this key:", all.filter(m => /tts/i.test(m)).join(", ") || "none");
  process.exit(0);
}

el("episode").value = args.episode || "episode"; el("partMin").value = "1.5";
el("fixSpeed").checked = true; el("targetWpm").value = target; el("trimPauses").checked = true; el("maxPause").value = "0.8";
el("cleanEdges").checked = true; el("autoAudio").checked = true; el("alwaysAudio").checked = true; el("fullStory").checked = true;
// Simple mode is the channel default (one overall style per part, no text model); --detailed brings back a style per block.
// --style sets the episode's overall style line (3 to 8 English words).
el("simpleStyle").checked = !args.detailed; el("simpleStyleText").value = typeof args.style === "string" ? args.style : "";

const fileFor = (name) => (/^short/i.test(name) ? name.toLowerCase() : name) + ".wav";
const report = { target: Number(target), mode: args.detailed ? "detailed" : "simple", style: args.detailed ? null : (typeof args.style === "string" && args.style.trim()) || "default", parts: [], failed: [] };
function writeReport() {
  const longSecs = report.parts.filter(p => !/^short/.test(p.file)).reduce((s, p) => s + (p.seconds || 0), 0);
  report.longSeconds = Number(longSecs.toFixed(1));
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "voice-report.json"), JSON.stringify(report, null, 2));
  return longSecs;
}
const written = new Map();   // part name -> the audio object written to disk (a remade part is written again)
// Write every part whose audio is ready and not written yet (called after each step, and on SIGINT/SIGTERM).
function saveReady() {
  fs.mkdirSync(outDir, { recursive: true });
  for (const n of Object.keys(api.audio)) {
    const a = api.audio[n];
    if (!a || api.audioFail[n] || written.get(n) === a || !a.bytes) continue;
    fs.writeFileSync(path.join(outDir, fileFor(n)), a.bytes);
    written.set(n, a);
    report.parts = report.parts.filter(p => p.file !== fileFor(n));
    report.parts.push({ file: fileFor(n), seconds: Number(a.seconds.toFixed(1)), words: a.words,
      wpm: a.info?.wpmAfter ? Math.round(a.info.wpmAfter) : null, regenerated: !!a.regenerated });
    console.log(`wrote ${path.join(outDir, fileFor(n))} (${a.seconds.toFixed(1)} s)`);
  }
}
// The blob is read asynchronously; keep its bytes ready so a signal handler can write them synchronously.
async function fillBytes() {
  for (const n of Object.keys(api.audio)) { const a = api.audio[n]; if (a && !a.bytes && a.blob) a.bytes = Buffer.from(await a.blob.arrayBuffer()); }
}
// The styled script (Gemini tags per part) goes next to the wavs, so a part can be remade by hand with the same tags.
const saveScript = () => { const t = el("out").value || ""; if (t.trim()) { fs.mkdirSync(outDir, { recursive: true }); fs.writeFileSync(path.join(outDir, "voice_script.txt"), t); } };
const checkpoint = async () => { await fillBytes(); saveReady(); saveScript(); writeReport(); };
let stopping = false;
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => {
  if (stopping) return; stopping = true;
  console.log(`\n${sig}: saving the parts that are ready`);
  try { saveReady(); report.error = report.error || `stopped (${sig})`; writeReport(); } catch (e) { console.error(e); }
  process.exit(1);
});

async function job(label, file) {
  const text = fs.readFileSync(file, "utf8");
  console.log(`\n=== ${label}: ${file}`);
  el("src").value = text; el("kind").value = "auto";
  // --only-missing: make styles for every part (same split as before), but audio only for the files
  // that are not in --out yet, so a second run spends no quota on parts that already exist.
  el("autoAudio").checked = !ONLY_MISSING;
  await api.run(true);
  await checkpoint();
  for (let round = 1; round <= 3; round++) {
    const pending = api.check("", el("out").value).pending;
    if (!pending.length) break;
    console.log(`styles not ready for ${pending.join(", ")}; retry ${round}`);
    await api.retryStyles();
    await checkpoint();
  }
  const names = api.check("", el("out").value).parts.map(p => p.name);
  const exists = (n) => fs.existsSync(path.join(outDir, fileFor(n)));
  if (ONLY_MISSING) {
    const todo = names.filter(n => !exists(n));
    console.log(`only missing: ${todo.join(", ") || "none"} (kept: ${names.filter(exists).join(", ") || "none"})`);
    if (todo.length) await api.makeAudio(todo, true);
    await checkpoint();
  }
  for (let round = 1; round <= 3; round++) {
    // --only-missing: a part whose file is already in --out is never remade (it may be the take the producer heard)
    const missing = names.filter(n => (!api.audio[n] || api.audioFail[n]) && !(ONLY_MISSING && exists(n) && !written.has(n)));
    if (!missing.length) break;
    console.log(`audio missing for ${missing.join(", ")}; retry ${round}; last message: ${el("audioStatus").textContent.replace(/\n/g, " | ").slice(0, 300)}`);
    await new Promise(r => setTimeout(r, FAKE ? 0 : 30000 * round));
    await api.makeAudio(missing, true);
    await checkpoint();
  }
  await fillBytes(); saveReady();
  for (const n of names) {
    if (written.has(n)) continue;
    const a = api.audio[n];
    if (ONLY_MISSING && !a && exists(n)) { report.parts.push({ file: fileFor(n), kept: true, ...secondsOf(path.join(outDir, fileFor(n))) }); continue; }
    report.failed.push(fileFor(n));
  }
}

try {
  if (args.long) await job("long", args.long);
  if (args.shorts) await job("shorts", args.shorts);
} catch (e) {
  console.error("job failed:", e?.message || e);
  report.error = String(e?.message || e);
}
const longSecs = writeReport();
console.log(`\nlong video: ${Math.floor(longSecs / 60)}:${String(Math.round(longSecs % 60)).padStart(2, "0")}; files: ${report.parts.length}; failed: ${report.failed.join(", ") || "none"}`);
process.exit(report.failed.length || report.error ? 1 : 0);
