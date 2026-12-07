// End-to-end test of the main job: a whole long episode in one go, with a fake Gemini (text + TTS).
// Checks: natural part split, one request per part, per-part retry (styles and audio), no automatic
// offline version, auto audio after styles, suspicious audio regenerated once, clean edges, summary.
import fs from "node:fs";
import vm from "node:vm";
const [, , htmlPath, srcPath] = process.argv;
const html = fs.readFileSync(htmlPath, "utf8");
const code = html.slice(html.lastIndexOf("<script>") + 8, html.lastIndexOf("</script>"));
const els = {};
const mk = (id) => {
  const o = { id, value: "", checked: false, hidden: false, disabled: false, className: "", dataset: {}, style: {}, children: [], _html: "", _text: "",
    appendChild(c) { this.children.push(c); return c; }, querySelector() { return this._q ??= mk(id + "_q"); }, select() {}, addEventListener() {}, remove() {}, click() {} };
  Object.defineProperty(o, "innerHTML", { get() { return this._html; }, set(v) { this._html = v; this.children = []; this._q = undefined; } });
  Object.defineProperty(o, "textContent", { get() { return this._text; }, set(v) { this._text = v; if (id === "convStatus" || id === "audioStatus") shown.push(v); } });
  return o;
};
const shown = [];
const el = (id) => els[id] ??= mk(id);
let fails = 0;
const fa = (x) => String(x).replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[d]);
const ok = (cond, msg) => { console.log((cond ? "ok   " : "FAIL ") + msg); if (!cond) fails++; };

// ---- fake Gemini
const textCalls = [], ttsCalls = [];
let phase = 1;
const rate = 24000;
function speechPcm(words, { truncated, seed = 0 } = {}) {
  // 200 wpm of "speech" (tone bursts), a 0.6 s pause every 12 words, 0.7 s silence before and 1.2 s after
  const secs = truncated ? 2 : words / 200 * 60, pauses = truncated ? 0 : Math.floor(words / 12);
  const total = Math.round((0.7 + secs + pauses * 0.6 + 1.2) * rate), x = new Int16Array(total);
  let o = Math.round(0.7 * rate); const chunk = secs / (pauses + 1);
  for (let k = 0; k <= pauses; k++) {
    const n = Math.round(chunk * rate);
    for (let i = 0; i < n; i++) x[o + i] = Math.round((9000 + seed * 13) * Math.sin(i * 0.06) * (0.6 + 0.4 * Math.sin(i * 0.0011)));
    o += n + Math.round(0.6 * rate);
  }
  return Buffer.from(x.buffer).toString("base64");
}
const partOfAudio = (txt) => {
  const parts = ctx.__api.check("", el("out").value).parts;
  return parts.find(p => p.blocks.map(b => b.text.join(" ")).join(" ") === txt)?.name;
};
const answered = {}, seq = [], lastBodies = {};
const fakeFetch = async (url, opt = {}) => {
  const model = (url.match(/models\/([^:?]+):/) || [])[1];
  const body = JSON.parse(opt.body);
  if (/tts/.test(model)) {
    const txt = body.contents[0].parts.map(p => p.text).join(" ");
    const name = partOfAudio(txt); ttsCalls.push(`${phase}:${name}`); seq.push("a:" + name);
    if (phase === 1 && name === "6") return { ok: false, status: 503, text: async () => "overloaded" };
    const n = ttsCalls.filter(c => c === `${phase}:${name}`).length;
    const truncated = phase === 1 && name === "4" && n === 1;
    return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ inlineData: { data: speechPcm(ctx.__api.wordsIn(txt), { truncated, seed: Number(name) || 0 }) } }] } }] }) };
  }
  const prompt = body.contents[0].parts[0].text;
  const sk = prompt.split("<<<\n")[1].split("\n>>>")[0];
  const name = sk.split("\n")[0].slice(3).trim();
  seq.push("t:" + name); lastBodies.text = body;
  textCalls.push({ phase, name, parts: (sk.match(/^===/gm) || []).length, context: prompt.split("CONTEXT\n")[1]?.split("\n")[0] || "" });
  if (phase === 1 && name === "3") return { ok: false, status: 503, text: async () => "overloaded" };
  answered[name] = (answered[name] || 0) + 1;
  const lines = sk.split("\n"), out = [lines[0], "# style: engaged documentary narrator, steady pace, lightly energetic"];
  for (const l of lines.slice(1)) if (l.trim()) out.push(l);
  if (name === "5" && answered[name] === 1) out[2] = out[2].replace(/\bthe\b/, "a");     // breaks the "no word changes" rule once
  if (name === "2") out.splice(4, 0, "# style: engaged narrator, steady pace, quietly tense");
  return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: out.join("\n") }] } }] }) };
};
const withText = (f) => async (...a) => { const r = await f(...a); return r.text ? r : { ...r, text: async () => JSON.stringify(await r.json()) }; };
const ctx = { console, atob, btoa, Blob, URL, crypto, TextEncoder, fetch: withText(fakeFetch), setTimeout: (f) => { f(); return 0; }, setInterval: () => 1, clearInterval() {},
  document: { getElementById: el, createElement: () => mk("t" + Math.random()), body: { appendChild() {} } },
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  navigator: {}, window: {}, location: { protocol: "file:", pathname: "/" } };
vm.createContext(ctx);
vm.runInContext(code + "\n;globalThis.__api = { run, retryStyles, makeAudio, check, wordsIn, structure, readWav, silentRuns, audio, audioFail };", ctx);
const api = ctx.__api;
el("src").value = fs.readFileSync(srcPath, "utf8"); el("key").value = "FAKE"; el("kind").value = "auto"; el("partMin").value = "1.5";
el("textModel").value = "gemini-3.8-flash"; el("ttsModel").value = "gemini-3.8-flash-tts"; el("episode").value = "northwind";
el("alwaysAudio").checked = false; el("autoAudio").checked = true; el("fixSpeed").checked = true; el("targetWpm").value = "165"; el("trimPauses").checked = true; el("maxPause").value = "0.8"; el("cleanEdges").checked = true;

// ---- 1) whole episode in one go
await api.run(true);
const names = [...el("out").value.matchAll(/^=== (.*)$/gm)].map(m => m[1]);
console.log("parts:", names.join(" "));
ok(names.length >= 7 && names.join(",") === names.map((_, i) => String(i + 1)).join(","), `parts named 1..${names.length}`);
const words = api.check("", el("out").value).parts.map(p => api.wordsIn(p.blocks.map(b => b.text.join(" ")).join(" ")));
// finished files run at about 128 wpm overall (165 wpm without pauses x 0.775): parts of 45 s .. 2 min
const overall = 165 * 0.775;
ok(words.every(w => w <= 2 * overall && w >= 0.75 * overall), `every part 45 s .. 2 min at ~128 wpm overall (words: ${words.join(" ")})`);
ok(api.check("", el("out").value).parts.every(p => /[.!?…"”]$/.test(p.blocks.at(-1).text.at(-1))), "every part ends at a sentence end");
ok(textCalls.every(c => c.parts === 1), `one part per style request (${textCalls.length} requests)`);
ok(/previous part ended with the style "engaged narrator, steady pace, quietly tense"/.test(textCalls.find(c => c.name === "3").context), "part 3 is told the style part 2 ended with");
ok(textCalls.filter(c => c.name === "5").length === 2 && textCalls.filter(c => c.name === "4").length === 1, "a rule break re-asks only that part");
ok(textCalls.filter(c => c.name === "3").length === 5, "part 3: 5 attempts, then marked not ready");
const r1 = api.check("", el("out").value);
ok(r1.pending.join() === "3" && r1.errors.length === 0, `only part 3 is NOT READY, no errors (pending: ${r1.pending})`);
ok(!/بدون اینترنت\)/.test(el("convStatus").textContent), "no automatic offline version");
ok(shown.some(t => t.startsWith(`بخش ۳ از ${fa(names.length)} (3): در حال نوشتن style\nتلاش ۲ از ۵`)), `progress: «بخش ۳ از ${fa(names.length)} (3): در حال نوشتن style» + attempt line`);
ok(shown.some(t => t.startsWith(`بخش ۱ از ${fa(names.length)} (northwind-long-1.wav): در حال ساخت صدا\n`)), `progress: «بخش ۱ از ${fa(names.length)} (northwind-long-1.wav): در حال ساخت صدا»`);
ok(/northwind-long-1\.wav<\/td>/.test(el("summary").innerHTML), "long files are named <episode>-long-1.wav ...");
// speed: audio of part 1 is made while later parts are still being styled (the two steps overlap)
const firstTts = seq.indexOf("a:1"), lastText = seq.lastIndexOf(`t:${names.at(-1)}`);
ok(firstTts >= 0 && firstTts < lastText, `audio starts before the styles are finished (1.wav request #${firstTts}, last style request #${lastText})`);
ok(/زمان ساخت/.test(el("summary").innerHTML) && /کل کار \d+:\d\d/.test(el("summary").innerHTML), "summary shows the time per part and the whole job");
ok(textCalls.length && lastBodies.text.generationConfig.thinkingConfig?.thinkingLevel === "low", "style requests ask for low thinking");
// audio started automatically, part 3 skipped, part 6 failed (503) but the rest went on
ok(!ttsCalls.includes("1:3"), "no audio for the part without styles");
ok(ttsCalls.filter(c => c === "1:6").length === 5 && ttsCalls.includes("1:7"), "audio: part 6 failed after 5 attempts and the next parts were still made");
ok(ttsCalls.filter(c => c === "1:4").length === 2 && api.audio["4"].regenerated, "suspicious audio (part 4) regenerated once automatically");
const made = Object.keys(api.audio).sort((a, b) => a - b);
ok(made.length === names.length - 2, `files made: ${made.join(" ")}`);
const a1 = api.audio["1"];
ok(Math.abs(a1.info.wpmAfter - 165) < 4, `speed of 1.wav after adjustment: ${a1.info.wpmAfter.toFixed(1)} wpm (raw ${a1.info.wpmBefore.toFixed(0)})`);
const pcm = api.readWav(new Uint8Array(await a1.blob.arrayBuffer())), { F, runs } = api.silentRuns(pcm.samples, pcm.rate);
const lead = runs[0][0] === 0 ? runs[0][1] * F / rate : 0, tail = (pcm.samples.length - runs.at(-1)[0] * F) / rate;
ok(Math.abs(lead - 0.15) < 0.03 && Math.abs(tail - 0.5) < 0.03, `clean edges: ${lead.toFixed(2)} s before, ${tail.toFixed(2)} s after`);
const sum = el("summary").innerHTML;
ok(/<table class="sum">/.test(sum) && /3\.wav<\/td>.*style آماده نیست/.test(sum) && /6\.wav<\/td>.*ناموفق/.test(sum) && /یک بار خودکار دوباره ساخته شد/.test(sum), "summary table: seconds, speed, not-ready part 3, failed part 6, regenerated part 4");
ok(el("btnRetry").hidden === false && el("btnAudioRetry").hidden === false, "both «تلاش دوباره» buttons shown");

// ---- 2) retry styles: only part 3, then its audio automatically
phase = 2; const before = textCalls.length;
await api.retryStyles();
ok(textCalls.slice(before).map(c => c.name).join() === "3", "style retry sends only part 3");
ok(api.check("", el("out").value).pending.length === 0, "part 3 now has styles");
ok(ttsCalls.filter(c => c.startsWith("2:")).join() === "2:3" && api.audio["3"], "and only its audio is made automatically");
// ---- 3) retry audio: only the failed part 6
const t2 = ttsCalls.length;
await api.makeAudio(["6"], true);
ok(ttsCalls.slice(t2).join() === "2:6" && api.audio["6"] && !api.audioFail["6"], "audio retry makes only part 6");
ok(el("summary").innerHTML.includes(`${fa(names.length)} سالم`) && !/<tr class="fail">/.test(el("summary").innerHTML), `summary after retries: ${names.length} healthy, no failures left`);
const est = Object.entries(api.audio).map(([n, a]) => a.seconds / (a.words / overall * 60));
ok(Object.values(api.audio).every(a => a.seconds <= 125), `every finished file is at most ~2 minutes (longest ${Math.max(...Object.values(api.audio).map(a => a.seconds)).toFixed(0)} s)`);
ok(Object.values(api.audio).every(a => a.info.pauses === 0), "edge silences are not counted as shortened pauses");
if (fails) console.log(el("summary").innerHTML.replace(/<tr/g, "\n<tr").replace(/<[^>]+>/g, " ").slice(0, 2000));
console.log(fails ? `${fails} FAILED` : "all passed");
process.exitCode = fails ? 1 : 0;
