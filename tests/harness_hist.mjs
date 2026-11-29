// End-to-end test of Voice Studio history with a fake GitHub (in memory) and a fake Gemini.
import fs from "node:fs";
import vm from "node:vm";
const [, , htmlPath, srcA, srcB] = process.argv;
const html = fs.readFileSync(htmlPath, "utf8");
const code = html.slice(html.lastIndexOf("<script>") + 8, html.lastIndexOf("</script>"));

const els = {};
let auto = 0;
const mk = (id) => {
  const o = { id, value: "", checked: false, hidden: false, disabled: false, className: "", dataset: {}, style: {}, children: [], _html: "", _text: "",
    appendChild(c) { this.children.push(c); return c; }, querySelector() { return this._q ??= mk(id + "_q"); }, select() {}, addEventListener() {}, click() { if (this.onclick) this.onclick(); }, remove() {} };
  // like a real DOM: setting innerHTML / textContent replaces the children
  Object.defineProperty(o, "innerHTML", { get() { return this._html; }, set(v) { this._html = v; this.children = []; this._q = undefined; } });
  Object.defineProperty(o, "textContent", { get() { return this._text; }, set(v) { this._text = v; this.children = []; } });
  return o;
};
const el = (id) => els[id] ??= mk(id);
el("fullStory").checked = true; el("kind").value = "auto"; el("partMin").value = "1.5";
const downloads = [];

// ---- fake GitHub contents API
const repo = new Map();   // path -> {content(base64), sha}
let shaN = 0;
const ghCalls = [];
function ghFetch(url, opt = {}) {
  const u = new URL(url); const method = opt.method || "GET";
  const m = u.pathname.match(/^\/repos\/([^/]+\/[^/]+)(?:\/contents\/(.*))?$/);
  ghCalls.push(`${method} ${m[2] ?? "(repo)"}`);
  const ok = (obj, raw) => ({ ok: true, status: 200, json: async () => obj, blob: async () => raw, text: async () => JSON.stringify(obj) });
  const no = (s) => ({ ok: false, status: s, json: async () => ({}), text: async () => "" });
  if (opt.headers?.Authorization !== "Bearer TOKEN") return no(401);
  if (!m[2] && m[2] !== "") return ok({ full_name: m[1], private: true, permissions: { push: true } });
  const path = decodeURIComponent(m[2]);
  if (method === "PUT") {
    const body = JSON.parse(opt.body);
    const cur = repo.get(path);
    if (cur && body.sha !== cur.sha) return no(409);
    const sha = "sha" + (++shaN); repo.set(path, { content: body.content, sha });
    return ok({ content: { sha, path } });
  }
  if (repo.has(path)) {
    const f = repo.get(path);
    if (opt.headers.Accept.includes("raw")) return ok(null, new Blob([Buffer.from(f.content, "base64")]));
    return ok({ sha: f.sha, path });
  }
  const prefix = path ? path + "/" : "";
  const kids = new Map();
  for (const [p, f] of repo) if (p.startsWith(prefix)) {
    const rest = p.slice(prefix.length); const name = rest.split("/")[0];
    kids.set(name, rest.includes("/") ? { type: "dir", name, path: prefix + name } : { type: "file", name, path: p, size: Buffer.from(f.content, "base64").length });
  }
  return kids.size ? ok([...kids.values()]) : no(404);
}
// ---- fake Gemini: text styling and TTS
function gemFetch(url, opt) {
  const body = JSON.parse(opt.body);
  if (/tts/.test(url)) {
    const pcm = Buffer.alloc(24000 * 2);            // 1 s of silence
    return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ inlineData: { data: pcm.toString("base64") } }] } }] }) };
  }
  const sk = body.contents[0].parts[0].text.split("<<<\n")[1].split("\n>>>")[0];
  const out = [];
  for (const line of sk.split("\n")) {
    if (line.startsWith("===")) { out.push(line, "# style: calm documentary narrator, unhurried"); continue; }
    if (line.trim()) out.push(line.replace(/^\[[^\]]+\]\s*/, "").replace(/\bDVDs\b/, "D-V-Ds").replace(/\bCEO\b/, "C-E-O"));
  }
  return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: out.join("\n") }] } }] }) };
}
const fakeFetch = async (url, opt) => url.startsWith("https://api.github.com") ? ghFetch(url, opt) : gemFetch(url, opt);
const ctx = { console, fetch: fakeFetch, atob, btoa, Blob, TextEncoder, crypto, setTimeout: (f) => { f(); return 0; }, setInterval: () => 1, clearInterval() {},
  URL: { createObjectURL: () => "blob:x" + (++auto), revokeObjectURL() {} },
  document: { getElementById: el, createElement: (t) => { const e = mk("new" + (++auto)); e.tag = t; return e; }, body: { appendChild(e) { if (e.tag === "a") downloads.push(e.download); } } },
  localStorage: (() => { const m = new Map(); return { getItem: (k) => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)) }; })(),
  sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} }, navigator: {}, window: {}, location: { protocol: "file:", pathname: "/" } };
vm.createContext(ctx);
vm.runInContext(code + "\n;globalThis.__api = { run, makeAudio, loadHistory, showProjectFiles, get project() { return project; } };", ctx);
const api = ctx.__api;
el("key").value = "FAKE"; el("textModel").value = "gemini-3.8-flash"; el("ttsModel").value = "gemini-3.8-flash-tts";
el("ghRepo").value = "danielramezani12/voice-studio-history"; el("ghToken").value = "TOKEN";
const settle = () => new Promise(r => setImmediate(r));

// Project A: prepare + audio for short1
el("episode").value = "test-short1"; el("src").value = fs.readFileSync(srcA, "utf8");
await api.run(true); for (let i = 0; i < 20; i++) await settle();
const idA = api.project.id;
await api.makeAudio(null, false); for (let i = 0; i < 20; i++) await settle();
console.log("A:", idA, "| status:", els.histStatus.textContent);
// Project B
await new Promise(r => setTimeout(r, 0));
el("episode").value = "test-short2"; el("src").value = fs.readFileSync(srcB, "utf8");
await new Promise(r => globalThis.setTimeout(r, 1100));        // different timestamp for the new project
await api.run(true); for (let i = 0; i < 20; i++) await settle();
const idB = api.project.id;
console.log("B:", idB, "| main page parts now:", els.parts.children.length, "| audio of B yet:", (els.parts.children[0]?._q?.children || []).length);
console.log("repo files:\n  " + [...repo.keys()].sort().join("\n  "));
// History
await api.loadHistory(); for (let i = 0; i < 10; i++) await settle();
const rows = els.history.children;
console.log("history rows:", rows.length, rows.map(r => r.innerHTML.match(/class="nm">([^<]*)/)?.[1]));
const row = rows[0]; const btn = row._q.children[0];
await api.showProjectFiles(idA, row, btn); for (let i = 0; i < 10; i++) await settle();
const fileBtns = row._q.children;
console.log("files in history project:", fileBtns.map(b => b.textContent));
for (const b of fileBtns) { await b.onclick(); for (let i = 0; i < 5; i++) await settle(); }
console.log("downloaded:", downloads);
console.log("current project shown in history?", rows.some(r => r.innerHTML.includes("test-short2")));
