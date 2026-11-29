// Tests the in-browser audio post-processing (pause shortening) with a synthetic WAV and a fake TTS answer.
import fs from "node:fs";
import vm from "node:vm";
const [, , htmlPath] = process.argv;
const html = fs.readFileSync(htmlPath, "utf8");
const code = html.slice(html.lastIndexOf("<script>") + 8, html.lastIndexOf("</script>"));
const els = {};
const el = (id) => els[id] ??= { id, value: "", checked: false, textContent: "", innerHTML: "", hidden: false, disabled: false, className: "", dataset: {}, style: {}, appendChild() {}, querySelector() { return el(id + "_q"); }, select() {}, addEventListener() {} };
const fetched = [];
const ctx = { console, atob, btoa, Blob, URL, crypto, setTimeout: (f) => { f(); return 0; }, setInterval: () => 1, clearInterval() {},
  fetch: async (url) => { fetched.push(url); throw new Error("no network in tests"); },
  document: { getElementById: el, createElement: () => el("t" + Math.random()), body: { appendChild() {} } },
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  navigator: {}, window: {}, location: { protocol: "file:", pathname: "/" } };
vm.createContext(ctx);
vm.runInContext(code + "\n;globalThis.__api = { trimPauses, postProcess, readWav, writeWav, wavSeconds, toWav };", ctx);
const api = ctx.__api;
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? "ok   " : "FAIL ") + msg); if (!cond) fails++; };

// 24 kHz: 1 s speech-like tone, 0.5 s silence, 1 s tone, 2.0 s silence, 1 s tone, 1.2 s quiet noise (-60 dB), 1 s tone
const rate = 24000, seg = [["t", 1], ["s", 0.5], ["t", 1], ["s", 2.0], ["t", 1], ["n", 1.2], ["t", 1]];
const parts = seg.map(([k, d]) => { const a = new Float32Array(Math.round(d * rate)); for (let i = 0; i < a.length; i++) a[i] = k === "t" ? 0.3 * Math.sin(i * 0.07) : k === "n" ? (Math.random() - 0.5) * 0.002 : 0; return a; });
const x = new Float32Array(parts.reduce((n, a) => n + a.length, 0)); let o = 0; for (const a of parts) { x.set(a, o); o += a.length; }
const r = api.trimPauses(x, rate, 0.8);
ok(r.pauses === 2, `2 long pauses shortened (got ${r.pauses})`);
ok(Math.abs(r.removed - (1.2 + 0.4)) < 0.03, `removed ~1.6 s (got ${r.removed.toFixed(3)})`);
// tone samples are all still there: count loud samples before/after
const loud = (a) => a.reduce((n, v) => n + (Math.abs(v) > 0.05 ? 1 : 0), 0);
ok(Math.abs(loud(r.samples) - loud(x)) < 50, `speech untouched (loud samples ${loud(x)} -> ${loud(r.samples)})`);
const r2 = api.trimPauses(x, rate, 3);
ok(r2.pauses === 0 && r2.samples.length === x.length, "no change when every pause is under the limit");

// full path: fake Gemini TTS answer (raw PCM base64) -> toWav -> postProcess
const pcm = new Int16Array(x.length); for (let i = 0; i < x.length; i++) pcm[i] = x[i] * 32767;
const b64 = Buffer.from(pcm.buffer).toString("base64");
const raw = api.toWav({ candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/L16;rate=24000", data: b64 } }] } }] });
el("trimPauses").checked = true; el("maxPause").value = "0.8";
const p1 = await api.postProcess(raw);
const s0 = await api.wavSeconds(raw), s1 = await api.wavSeconds(p1.blob);
ok(Math.abs((s0 - s1) - 1.6) < 0.03, `postProcess: ${s0.toFixed(2)} s -> ${s1.toFixed(2)} s`);
el("trimPauses").checked = false;
const p2 = await api.postProcess(raw);
ok(Math.abs(await api.wavSeconds(p2.blob) - s0) < 0.001, "option off: length unchanged");
ok(!/api\.github\.com|id="gh|\bloadHistory\b/.test(html), "no GitHub History code left in the page");
ok(fetched.length === 0, "no network calls");
console.log(fails ? `${fails} FAILED` : "all passed");
process.exitCode = fails ? 1 : 0;
