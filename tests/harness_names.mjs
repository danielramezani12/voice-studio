// File names and history: a Short pasted as plain text (no "## Short" heading) is a Short; Shorts get the
// next free number in the folder (never replacing earlier files), long parts are long-1, long-2 ...;
// every job is kept in the history with date and time until the user deletes it.
import fs from "node:fs";
import vm from "node:vm";
const [, , htmlPath] = process.argv;
const html = fs.readFileSync(htmlPath, "utf8");
const code = html.slice(html.lastIndexOf("<script>") + 8, html.lastIndexOf("</script>"));
const els = {};
const mk = (id) => {
  const o = { id, value: "", checked: false, hidden: false, disabled: false, className: "", dataset: {}, style: {}, children: [], innerHTML: "", textContent: "",
    appendChild(c) { this.children.push(c); return c; }, querySelector() { return this._q ??= mk(id + "_q"); }, select() {}, addEventListener() {}, remove() {}, click() {} };
  return o;
};
const el = (id) => els[id] ??= mk(id);
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? "ok   " : "FAIL ") + msg); if (!cond) fails++; };
const rate = 24000;
function speechPcm(words) {           // ~200 wpm of tone bursts, short silences at the edges
  const n = Math.round((0.5 + words / 200 * 60 + 0.8) * rate), x = new Int16Array(n);
  for (let i = Math.round(0.5 * rate); i < n - Math.round(0.8 * rate); i++) x[i] = Math.round(9000 * Math.sin(i * 0.06) * (0.6 + 0.4 * Math.sin(i * 0.0011)));
  return Buffer.from(x.buffer).toString("base64");
}
const keysSeen = [];
const fakeFetch = async (url, opt = {}) => {
  keysSeen.push(opt.headers?.["x-goog-api-key"]);
  if (opt.headers?.["x-goog-api-key"] === "FULL") return { ok: false, status: 429, text: async () => '{"error":{"code":429,"message":"Quota exceeded.","status":"RESOURCE_EXHAUSTED"}}' };
  const body = JSON.parse(opt.body), model = (url.match(/models\/([^:?]+):/) || [])[1];
  let obj;
  if (/tts/.test(model)) obj = { candidates: [{ content: { parts: [{ inlineData: { data: speechPcm(ctx.__api.wordsIn(body.contents[0].parts.map(p => p.text).join(" "))) } }] } }] };
  else {
    const sk = body.contents[0].parts[0].text.split("<<<\n")[1].split("\n>>>")[0], lines = sk.split("\n");
    obj = { candidates: [{ content: { parts: [{ text: [lines[0], "# style: engaged documentary narrator, steady pace, lightly energetic", ...lines.slice(1).filter(l => l.trim())].join("\n") }] } }] };
  }
  return { ok: true, status: 200, text: async () => JSON.stringify(obj) };
};
// a folder that already holds part 1 of an earlier long video, and two Shorts in its "shorts" folder
// (2026-12-07g: Shorts go into a "shorts" folder inside the episode folder, or inside the chosen folder without one)
const folder = { "long-1.wav": "old" }, shortsF = { "short-1.wav": "old", "short-2.wav": "old" };
const mkDir = (name, files, subs = {}) => ({ name, files, subs, queryPermission: async () => "granted", requestPermission: async () => "granted",
  async getDirectoryHandle(n, o) { if (!subs[n] && o?.create) subs[n] = mkDir(n, {}); return subs[n]; },
  async *keys() { for (const k of Object.keys(files)) yield k; },
  async getFileHandle(n) { return { createWritable: async () => ({ write: async (b) => { files[n] = b; }, close: async () => {} }) }; } });
const subs = { shorts: mkDir("shorts", shortsF) };
const dir = mkDir("03", folder, subs);
const mem = {}; const asked = []; let answer = true;
const ctx = { console, atob, btoa, Blob, URL, crypto, TextEncoder, fetch: fakeFetch, setTimeout: (f) => { f(); return 0; }, setInterval: () => 1, clearInterval() {},
  document: { getElementById: el, createElement: () => mk("t" + Math.random()), body: { appendChild() {} } },
  localStorage: { getItem: (k) => k in mem ? mem[k] : null, setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } },
  sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} }, confirm: (m) => { asked.push(m); return answer; },
  navigator: {}, window: { showDirectoryPicker: async () => dir }, location: { protocol: "file:", pathname: "/" } };
ctx.window.showDirectoryPicker = async () => dir; ctx.showDirectoryPicker = ctx.window.showDirectoryPicker;
vm.createContext(ctx);
vm.runInContext(code + "\n;globalThis.__api = { run, wordsIn, fileOf, histList, confirmNameAndFolder, getKeyIdx: () => keyIdx, setDir: (h) => { dirHandle = h; } };", ctx);
const api = ctx.__api; api.setDir(dir);
const set = (src, ep = "") => { el("src").value = src; el("episode").value = ep; };
el("subFolder").checked = false; el("key").value = "FAKE"; el("kind").value = "auto"; el("partMin").value = "1.5"; el("fullStory").checked = true; el("autoAudio").checked = true;
el("textModel").value = "gemini-3.8-flash"; el("ttsModel").value = "gemini-3.8-flash-tts";
el("fixSpeed").checked = true; el("targetWpm").value = "150"; el("trimPauses").checked = true; el("maxPause").value = "0.8"; el("cleanEdges").checked = true;
const short = "Everyone saw the price go up. Nobody saw the plan behind it. By spring, the stores were half empty, and the people who stayed home never came back.";
const saved = () => [...Object.keys(folder).filter(k => folder[k] !== "old"), ...Object.keys(shortsF).filter(k => shortsF[k] !== "old").map(k => "shorts/" + k)].sort();

set(short); await api.run(true);
ok(/^=== short1$/m.test(el("out").value), "plain text of one short part is a Short (=== short1), not part 1 of a long video");
ok(shortsF["short-3.wav"] && shortsF["short-3.wav"] !== "old" && shortsF["short-1.wav"] === "old" && shortsF["short-2.wav"] === "old" && folder["long-1.wav"] === "old" && !Object.keys(folder).some(k => /short/.test(k)),
  `first Short saved as shorts/short-3.wav; earlier short-1, short-2 and long-1 untouched, no Short in the main folder (saved: ${saved().join(" ")})`);
set(short.replace("spring", "summer")); await api.run(true);
ok(shortsF["short-4.wav"] && shortsF["short-3.wav"] !== "old", `next Short saved as short-4.wav (saved: ${saved().join(" ")})`);
set(short, "ep3"); await api.run(true);
ok(shortsF["ep3-short-1.wav"], "with an episode name: ep3-short-1.wav");
const long = fs.readFileSync(new URL("./fixtures/long_episode.txt", import.meta.url), "utf8");
set(long); await api.run(true);
const longs = saved().filter(k => /^long2-\d+\.wav$/.test(k));
ok(longs.length >= 7 && folder["long-1.wav"] === "old" && shortsF["short-3.wav"] !== "old" && shortsF["short-4.wav"], `long parts saved as long2-1 .. long2-${longs.length} in the main folder (the folder already had long-1.wav, kept); the Shorts are still in shorts/`);
const h = api.histList();
ok(h.length === 4 && h[0].kind === "long" && h[3].kind === "shorts", `history keeps every job, newest first (${h.length} entries)`);
ok(h[3].files.join() === "short-3.wav" && h[2].files.join() === "short-4.wav" && h[0].files.length === longs.length && h[0].folder === "03" && h[3].folder === "03 / shorts", "history lists the saved file names and the folder (Shorts: «03 / shorts»)");
ok(h.every(e => e.at && e.src && e.out.includes("# style:") && e.sec >= 0), "each entry has date/time, the pasted text and the finished script");
ok(/آخرین/.test(el("history").innerHTML) && (el("history").innerHTML.match(/class="hist/g) || []).length === 4, "history list on the page, the newest marked «آخرین»");
// delete one entry: only that one goes
el("history").onclick({ target: { dataset: { del: String(h[1].id) } } });
ok(api.histList().length === 3 && !api.histList().some(e => e.id === h[1].id), "«حذف» removes only that entry");
// open an earlier job: its text and script come back
el("history").onclick({ target: { dataset: { open: String(h[3].id) } } });
ok(el("src").value === short && /=== short1/.test(el("out").value), "«باز کردن» brings back an earlier job's text and script");
// 2026-12-06b: one subfolder per episode inside the chosen main folder
el("subFolder").checked = true;
set("Somewhere in the world, a phone rings. It is two thousand seven, and nobody wants to say the sentence.", "04-nokia"); await api.run(true);
const nokiaShorts = () => subs["04-nokia"]?.subs.shorts?.files || {};
ok(subs["04-nokia"] && Object.keys(nokiaShorts()).join() === "04-nokia-short-1.wav" && !Object.keys(subs["04-nokia"].files).length && !Object.keys(folder).some(k => /nokia/.test(k)), `Short in «03 / 04-nokia / shorts», not next to the long files or in the main folder (${Object.keys(nokiaShorts()).join()})`);
ok(api.histList()[0].folder === "03 / 04-nokia / shorts", "history shows main folder / episode / shorts");
// 2026-12-06b: two keys; a 429 on the first moves to the second at once, and later requests stay on it
keysSeen.length = 0; el("key").value = "FULL"; el("key2").value = "SECOND";
set("Another short story about a company that waited too long. The reports said everything was fine.", "04-nokia"); await api.run(true);
ok(keysSeen[0] === "FULL" && keysSeen[1] === "SECOND" && keysSeen.slice(1).every(k => k === "SECOND") && Object.keys(nokiaShorts()).length === 2, `429 on key 1 -> key 2 at once, the job finished (keys: ${[...new Set(keysSeen)].join(" -> ")}, ${keysSeen.length} requests)`);
keysSeen.length = 0; el("key2").value = "";
set("A third short, with only the full key left. It cannot finish.", "04-nokia"); await api.run(true);
ok(keysSeen.length >= 5 && keysSeen.every(k => k === "FULL"), `one key only: 429 is retried on the same key as before (${keysSeen.length} requests)`);
el("key").value = "FAKE"; el("subFolder").checked = false;
// 2026-12-06a: a new text with the name and folder of the last job asks first; Cancel stops; the same text never asks again
asked.length = 0; el("src").value = "Somewhere in the world, a new story begins."; el("episode").value = "crowdstrike-03"; answer = false;
ok(api.confirmNameAndFolder() === false && asked.length === 1 && /crowdstrike-03/.test(asked[0]) && /03/.test(asked[0]), "new text: name and folder confirmed first; Cancel stops the job");
answer = true;
ok(api.confirmNameAndFolder() === true && asked.length === 2, "OK: the job starts");
ok(api.confirmNameAndFolder() === true && asked.length === 2, "same text again (e.g. «تلاش دوباره»): not asked again");
// 2026-12-07b: with two keys, every new text starts on the other key (other Google account); the same text keeps its key
el("key").value = "K1"; el("key2").value = "K2"; mem.keyIdx = "0";
el("src").value = "Text number one, a new episode."; api.confirmNameAndFolder(); const k1 = api.getKeyIdx();
api.confirmNameAndFolder(); const k1b = api.getKeyIdx();
el("src").value = "Text number two, another episode."; api.confirmNameAndFolder(); const k2 = api.getKeyIdx();
ok(k1 === 1 && k1b === 1 && k2 === 0 && mem.keyIdx === "0", `new text alternates keys, same text keeps it (${k1},${k1b},${k2})`);
el("key2").value = ""; el("src").value = "Text number three."; mem.keyIdx = "0"; api.confirmNameAndFolder();
ok(mem.keyIdx === "0", "one key only: nothing to alternate");
console.log(fails ? `${fails} FAILED` : "all passed");
process.exitCode = fails ? 1 : 0;
