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
vm.runInContext(code + "\n;globalThis.__api = { trimPauses, postProcess, readWav, writeWav, wavSeconds, toWav, timeStretch, speechSeconds, check, upgradeStyles, STYLE_PALETTE, LIVELY, CALM, PROMPT, SPEED_BAND };", ctx);
const api = ctx.__api;
el("cleanEdges").checked = false;   // edges are tested in harness_long.mjs; here lengths must match exactly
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
el("trimPauses").checked = false; el("fixSpeed").checked = false;
const p2 = await api.postProcess(raw);
ok(Math.abs(await api.wavSeconds(p2.blob) - s0) < 0.001, "option off: length unchanged");
// speed: speech is 4 s of tone (pauses do not count)
const zc = (a) => { let n = 0; for (let i = 1; i < a.length; i++) if ((a[i - 1] < 0) !== (a[i] < 0)) n++; return n; };
ok(Math.abs(api.speechSeconds(x, rate) - 4) < 0.05, `speech time without pauses ~4 s (got ${api.speechSeconds(x, rate).toFixed(3)})`);
const tone = parts[0], st = api.timeStretch(tone, rate, 1.3);
ok(Math.abs(st.length / tone.length - 1.3) < 0.01, `time-stretch length x1.30 (got x${(st.length / tone.length).toFixed(3)})`);
const f0 = zc(tone) / (tone.length / rate), f1 = zc(st.subarray(720, st.length - 1500)) / ((st.length - 2220) / rate);
ok(Math.abs(f1 / f0 - 1) < 0.02, `pitch unchanged (${f0.toFixed(0)} -> ${f1.toFixed(0)} zero crossings/s)`);
el("fixSpeed").checked = true; el("targetWpm").value = "150"; el("trimPauses").checked = false;
let q = await api.postProcess(raw, 12);                       // 12 words / 4 s = 180 wpm -> x1.2
ok(Math.abs(q.info.stretch - 1.2) < 0.01 && Math.abs(q.info.wpmAfter - 150) < 3, `180 wpm -> x${q.info.stretch.toFixed(2)}, measured after ${q.info.wpmAfter.toFixed(1)} wpm`);
q = await api.postProcess(raw, 16);                           // 240 wpm -> needs x1.6, capped at x1.35
ok(q.info.capped && Math.abs(q.info.stretch - 1.35) < 0.001, `240 wpm -> capped at x${q.info.stretch.toFixed(2)} (after ${q.info.wpmAfter.toFixed(0)} wpm)`);
q = await api.postProcess(raw, 9);                            // 135 wpm: slower than target, never sped up
ok(q.info.stretch === 1 && Math.abs(await api.wavSeconds(q.blob) - s0) < 0.001, "slower than target: untouched");
q = await api.postProcess(raw, 10.2);                         // 153 wpm: inside the band (target ±5), untouched
ok(api.SPEED_BAND === 5 && q.info.stretch === 1, `153 wpm with target 150: inside the band, untouched`);
q = await api.postProcess(raw, 10.5);                         // 157.5 wpm: above the band -> slowed to the target itself
ok(q.info.stretch > 1 && Math.abs(q.info.wpmAfter - 150) < 3, `157.5 wpm: above the band, slowed to ${q.info.wpmAfter.toFixed(1)} wpm`);
el("trimPauses").checked = true;
q = await api.postProcess(raw, 12);
ok(q.info.pauses === 2 && Math.abs(q.info.wpmAfter - 150) < 3, `stretch then pause trim: ${q.info.pauses} pauses, ${q.info.wpmAfter.toFixed(1)} wpm, ${(await api.wavSeconds(q.blob)).toFixed(2)} s`);
// speed of a 2-minute file
const big = new Float32Array(rate * 120); for (let i = 0; i < big.length; i++) big[i] = 0.3 * Math.sin(i * 0.05 + Math.sin(i * 0.0007) * 20) * (Math.sin(i / 3000) > -0.3 ? 1 : 0);
const t0 = Date.now(); api.timeStretch(big, rate, 1.35); const ms = Date.now() - t0;
ok(ms < 5000, `2-minute file stretched in ${ms} ms`);
// palette: every style passes the checks (rotating livelier/calmer); old saved styles are upgraded
const P = api.STYLE_PALETTE, part = (n, idx) => `=== ${n}\n` + idx.map((i, k) => `# style: ${P[i]}\nLine ${n} ${k}.`).join("\n");
const scr = part(1, [0, 2, 3, 5]) + "\n" + part(2, [1, 4, 0]);
const rc = api.check("", scr);
ok(rc.errors.length === 0 && rc.warns.length === 0, `new style palette passes checks (errors ${rc.errors.length}, warns ${rc.warns.length})`);
ok(api.LIVELY.length === 3 && api.CALM.length === 3 && new Set([...api.LIVELY, ...api.CALM]).size === 6 && [...api.LIVELY, ...api.CALM].every(st => P.includes(st)), "energy groups: the same 6 palette styles, 3 livelier + 3 calmer");
const flat = api.check("", part(1, [0, 1, 0]));
ok(flat.warns.some(w => /دو بلوک پشت سر هم/.test(w)) && flat.warns.some(w => /فقط 2 style/.test(w)), "check warns: two livelier blocks in a row, and fewer than 3 styles in a long part");
ok(/rise and fall/.test(api.PROMPT) && /Alternate/.test(api.PROMPT) && P.every(st => api.PROMPT.includes(st)) && !/for most of the text/.test(api.PROMPT), "prompt: rotate between the 6 styles so the energy rises and falls");
ok(api.upgradeStyles("# style: calm narrator, quietly tense\nText.") === "# style: engaged narrator, steady pace, quietly tense\nText.", "old palette styles upgraded");
ok(api.upgradeStyles("# style: calm documentary narrator, slow unhurried pace\nText.") === "# style: engaged documentary narrator, steady pace, lightly energetic\nText.", "calm/slow palette (before 2026-12-02) upgraded to the more energetic one");
ok(api.STYLE_PALETTE.every(st => /steady pace/.test(st) && !/slow/.test(st)) && /lightly energetic/.test(api.STYLE_PALETTE[0]), "palette: steady pace (not slow), a little energy");
ok(!/\bloadHistory\b|id="ghHist/.test(html), "no old GitHub History code left in the page (the 2026-12-07i GitHub section is for blast-radius-scripts)");
ok(fetched.length === 0, "no network calls");
console.log(fails ? `${fails} FAILED` : "all passed");
process.exitCode = fails ? 1 : 0;
// regression: a saved script in the browser must not break the start of the page
{
  const saved = { "br-vs:out": JSON.stringify("// x\n\n=== 1\n# style: calm narrator, quietly tense\nHello there.\n"), "br-vs:targetWpm": "150" };
  const els2 = {}; const el2 = (id) => els2[id] ??= { id, value: "", checked: false, textContent: "", innerHTML: "", hidden: false, disabled: false, className: "", dataset: {}, style: {}, appendChild() {}, querySelector() { return el2(id + "_q"); }, select() {}, addEventListener() {} };
  const ctx2 = { ...ctx, document: { getElementById: el2, createElement: () => el2("t" + Math.random()), body: { appendChild() {} } }, localStorage: { getItem: (k) => saved[k] ?? null, setItem() {}, removeItem() {} } };
  vm.createContext(ctx2);
  let err = null; try { vm.runInContext(code, ctx2); } catch (e) { err = e; }
  console.log((err ? "FAIL " : "ok   ") + "page starts with a saved script" + (err ? ": " + err.message : ""));
  console.log((/steady pace, quietly tense/.test(el2("out").value) ? "ok   " : "FAIL ") + "saved old style upgraded on start");
  if (err || !/steady pace, quietly tense/.test(el2("out").value)) process.exitCode = 1;
  // old default targets (150, 165 or 175 saved by earlier versions) move to 170 once (2026-12-10)
  const tw = Number(el2("targetWpm").value);
  console.log((tw === 170 ? "ok   " : "FAIL ") + `default speed target 170 wpm (saved old default moved to 175; got ${tw})`); if (tw !== 170) process.exitCode = 1;
}
