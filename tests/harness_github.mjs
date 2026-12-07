// 2026-12-07i: GitHub connection (section G) with a fake GitHub API and a fake Gemini. Fictional episodes only.
//  1) the list shows only episodes with "script: تأیید شد" and an empty voice line
//  2) choosing one loads script.md into section 1 and sets the episode name
//  3) long job + Shorts job, then «ارسال به GitHub»: one commit with 1.wav ... short1.wav ... and the new voice line
//  4) a Short whose first sentence does not match shorts.md is not sent
//  5) only the long video made: the note says so; the token is never in the code
import fs from "node:fs";
import vm from "node:vm";
const [, , htmlPath, srcPath] = process.argv;
const html = fs.readFileSync(htmlPath, "utf8");
const code = html.slice(html.lastIndexOf("<script>") + 8, html.lastIndexOf("</script>"));
const els = {};
const mk = (id) => {
  const o = { id, value: "", checked: false, hidden: false, disabled: false, className: "", dataset: {}, style: {}, children: [], _html: "", textContent: "",
    appendChild(c) { this.children.push(c); return c; }, querySelector() { return this._q ??= mk(id + "_q"); }, select() {}, addEventListener() {}, remove() {}, click() {}, focus() {} };
  Object.defineProperty(o, "innerHTML", { get() { return this._html; }, set(v) { this._html = v; this.children = []; this._q = undefined; } });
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
// ---- fictional repository
const longMd = "# Script (Stage 5): Northwind\n\n<!-- notes -->\n\n---\n\n" + fs.readFileSync(srcPath, "utf8").replace(/^#.*$/gm, "").replace(/^Title:.*$/m, "").replace(/^¶ (\d+)$/gm, "¶$1\n[VISUAL: a store at night]");
const shortsMd = `# Shorts (Stage 16): Northwind

## Short 1: The kiosk
- **Hook (first line):** "A rival counted the kiosks in one afternoon."

**Script**
[VISUAL: Vertical. A kiosk.]
A rival counted the kiosks in one afternoon. {c1}
The company never looked at them twice.
Two years later, the stores were empty.
The full story is on the channel.

---

## Short 2: Late fees
**Script**
[VISUAL: A receipt.]
Late fees paid for everything, until they didn't. {c2}
Customers hated them, and a rival promised none.
The board kept counting the money anyway.
The full story is on the channel.
`;
const repo = {
  "episodes/03-alpha/status.md": "# 03-alpha\nscript: تأیید شد — 2026-11-01\nvoice: تحویل شد — 2026-11-02\nrender: -\nupload: -\n\n## یادداشت ها\n- old\n",
  "episodes/04-northwind/status.md": "# 04-northwind\nscript: تأیید شد — 2026-12-01\nvoice: -\nrender: -\nupload: -\n\n## یادداشت ها\n- [نویسنده] ready\n",
  "episodes/04-northwind/script/script.md": longMd,
  "episodes/04-northwind/script/shorts.md": shortsMd,
  "episodes/08-beta/status.md": "# 08-beta\nscript: -\nvoice: -\nrender: -\nupload: -\n",
};
const blobs = {}, refUpdates = [], ghCalls = [];
let lastTree = null, lastCommit = null, authSeen = new Set();
const res = (status, body, raw) => ({ ok: status < 300, status, json: async () => body, text: async () => raw ?? JSON.stringify(body) });
const fakeGitHub = async (url, opt = {}) => {
  authSeen.add(opt.headers?.Authorization);
  const u = new URL(url), p = decodeURIComponent(u.pathname).replace(/^\/repos\/me\/scripts/, ""), m = opt.method || "GET";
  ghCalls.push(`${m} ${p}`);
  if (opt.headers?.Authorization !== "Bearer github_pat_FAKE") return res(401, { message: "Bad credentials" });
  if (p === "/contents/episodes") return res(200, [...new Set(Object.keys(repo).map(k => k.split("/")[1]))].concat(["_template"]).map(name => ({ name, type: "dir" })));
  if (p.startsWith("/contents/")) { const f = p.slice(10); return f in repo ? res(200, null, repo[f]) : res(404, { message: "Not Found" }); }
  if (p === "/git/ref/heads/main") return res(200, { object: { sha: "base" } });
  if (p === "/git/commits/base") return res(200, { tree: { sha: "tree0" } });
  if (p === "/git/blobs") { const b = JSON.parse(opt.body), sha = "b" + Object.keys(blobs).length; blobs[sha] = Buffer.from(b.content, "base64"); return res(201, { sha }); }
  if (p === "/git/trees") { lastTree = JSON.parse(opt.body); return res(201, { sha: "tree1" }); }
  if (p === "/git/commits") { lastCommit = JSON.parse(opt.body); return res(201, { sha: "c0ffee1234" }); }
  if (p === "/git/refs/heads/main" && m === "PATCH") { refUpdates.push(JSON.parse(opt.body).sha); return res(200, {}); }
  return res(404, { message: "?" });
};
const fakeGemini = async (url, opt = {}) => {
  const model = (url.match(/models\/([^:?]+):/) || [])[1], body = JSON.parse(opt.body);
  if (/tts/.test(model)) {
    const txt = body.contents[0].parts.map(p => p.text).join(" ");
    return res(200, null, JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { data: speechPcm(ctx.__api.wordsIn(txt)) } }] } }] }));
  }
  const sk = body.contents[0].parts[0].text.split("<<<\n")[1].split("\n>>>")[0], lines = sk.split("\n");
  return res(200, null, JSON.stringify({ candidates: [{ content: { parts: [{ text: [lines[0], "# style: engaged documentary narrator, steady pace, lightly energetic", ...lines.slice(1).filter(l => l.trim())].join("\n") }] } }] }));
};
const mem = {};
const ctx = { console, atob, btoa, Blob, URL, crypto, TextEncoder, TextDecoder, Intl,
  fetch: (url, opt) => (/api\.github\.com/.test(url) ? fakeGitHub(url, opt) : fakeGemini(url, opt)),
  setTimeout: (f) => { f(); return 0; }, setInterval: () => 1, clearInterval() {},
  document: { getElementById: el, createElement: () => mk("t" + Math.random()), body: { appendChild() {} } },
  localStorage: { getItem: (k) => k in mem ? mem[k] : null, setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } },
  sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} }, confirm: () => true, prompt: () => "",
  navigator: {}, window: {}, location: { protocol: "file:", pathname: "/" } };
vm.createContext(ctx);
vm.runInContext(code + "\n;globalThis.__api = { run, wordsIn, audio, gh, ghList, ghChoose, ghSend, check };", ctx);
const api = ctx.__api;
el("ghToken").value = "github_pat_FAKE"; el("ghRepo").value = "me/scripts";
el("key").value = "K1"; el("kind").value = "auto"; el("partMin").value = "1.5"; el("textModel").value = "gemini-3.8-flash"; el("ttsModel").value = "gemini-3.8-flash-tts";
el("alwaysAudio").checked = true; el("autoAudio").checked = true; el("fullStory").checked = true; el("fixSpeed").checked = true; el("targetWpm").value = "165";
el("trimPauses").checked = true; el("maxPause").value = "0.8"; el("cleanEdges").checked = true; el("subFolder").checked = true;

// 1) list
await api.ghList();
ok(/data-ep="04-northwind"/.test(el("ghList").innerHTML) && !/data-ep="03-alpha"/.test(el("ghList").innerHTML) && !/data-ep="08-beta"/.test(el("ghList").innerHTML) && !/_template/.test(el("ghList").innerHTML),
  "list: only 04-northwind (script approved, voice empty); 03 has a voice, 08 no approved script, _template skipped");

// 2) choose
await api.ghChoose("04-northwind");
ok(el("src").value === longMd && el("episode").value === "04-northwind" && mem["br-vs:ghEp"] === '"04-northwind"', "choosing loads script.md into section 1 and sets the episode name");
ok(api.gh.shorts === shortsMd, "shorts.md loaded too");

// 3) long, then Shorts, then send
await api.run(true);
const nLong = api.check("", el("out").value).parts.length;
ok(nLong >= 5 && Object.keys(api.audio).length === nLong, `long job made ${nLong} files`);
el("btnGhShorts").onclick && await el("btnGhShorts").onclick();
ok(el("src").value === shortsMd, "«متن Shortها را بگذار» puts shorts.md in section 1");
await api.run(true);
ok(Object.keys(api.audio).join() === "short1,short2", `Shorts job made short1, short2 (${Object.keys(api.audio).join()})`);
await api.ghSend();
const paths = (lastTree?.tree || []).map(t => t.path);
const wantWav = [...Array(nLong)].map((_, i) => `episodes/04-northwind/voice/${i + 1}.wav`).concat(["episodes/04-northwind/voice/short1.wav", "episodes/04-northwind/voice/short2.wav"]);
ok(wantWav.every(w => paths.includes(w)) && paths.includes("episodes/04-northwind/status.md") && paths.length === wantWav.length + 1, `one tree with ${wantWav.length} wavs (1.wav … short2.wav) and status.md (${paths.length} paths)`);
ok(refUpdates.length === 1 && lastCommit.parents[0] === "base" && /04-northwind/.test(lastCommit.message), "one commit, one ref update on main");
const stSha = lastTree.tree.find(t => t.path.endsWith("status.md")).sha, st = blobs[stSha].toString("utf8");
const today = new Date().toLocaleDateString("en-CA");
ok(new RegExp(`^voice: تحویل شد — ${today} — سرعت ۱۶۵$`, "m").test(st) && /^script: تأیید شد — 2026-12-01$/m.test(st) && /\[نویسنده\] ready/.test(st), `status.md: «voice: تحویل شد — ${today} — سرعت ۱۶۵», other lines kept`);
ok(/لانگ/.test(st) && /short1\.wav، short2\.wav/.test(st) && !/فقط/.test(st), "the note lists the long files and both Shorts (no «فقط»)");
const w1 = blobs[lastTree.tree.find(t => t.path.endsWith("/1.wav")).sha];
ok(w1.slice(0, 4).toString() === "RIFF" && w1.length > 10000, "1.wav is the real wav file");
ok(/ارسال شد/.test(el("ghStatus").textContent), "status says sent");

// 4) a Short that does not match shorts.md is not sent
refUpdates.length = 0; lastTree = null;
api.gh.shorts = shortsMd.replace("A rival counted the kiosks in one afternoon. {c1}", "Somebody else counted the kiosks. {c1}");
await api.ghSend();
ok(!refUpdates.length && !lastTree && /نمی خواند/.test(el("ghStatus").textContent) && /short1/.test(el("ghStatus").textContent) && !/short2\.wav: /.test(el("ghStatus").textContent), "first sentence of short1 differs from shorts.md: nothing sent, warning names short1 only");
api.gh.shorts = shortsMd;

// 5) only the long video: note says so
for (const k of [...api.gh.bag.keys()]) if (/short/.test(k)) api.gh.bag.delete(k);
for (const k of Object.keys(api.audio)) delete api.audio[k];
await api.ghSend();
const st2 = blobs[lastTree.tree.find(t => t.path.endsWith("status.md")).sha].toString("utf8");
ok(/فقط لانگ ساخته شد، Shortها \(۲ تا در shorts\.md\) هنوز ساخته نشده اند/.test(st2), "only long: the note says the 2 Shorts of shorts.md are not made yet");
ok(!/github_pat_[A-Za-z0-9_]{8}|ghp_[A-Za-z0-9]{8}/.test(html) && Object.keys(mem).filter(k => (mem[k] || "").includes("github_pat_FAKE")).every(k => k === "br-vs:ghToken"), "no token in the code; in the browser only under br-vs:ghToken");
ok([...authSeen].every(a => a === "Bearer github_pat_FAKE" || a === undefined), "the token goes only to api.github.com");

console.log(fails ? `${fails} FAILED` : "all passed");
process.exitCode = fails ? 1 : 0;
