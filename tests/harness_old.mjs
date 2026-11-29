// Runs Voice Studio logic on an old-style script (offline path, and exports the Gemini prompt).
import fs from "node:fs";
import vm from "node:vm";
const [, , htmlPath, srcPath, outPrefix] = process.argv;
const html = fs.readFileSync(htmlPath, "utf8");
const code = html.slice(html.lastIndexOf("<script>") + 8, html.lastIndexOf("</script>"));
const els = {};
const el = (id) => els[id] ??= { id, value: "", checked: false, textContent: "", innerHTML: "", hidden: false, disabled: false, className: "", dataset: {}, style: {}, appendChild() {}, querySelector() { return el(id + "_q"); }, select() {}, addEventListener() {} };
el("fullStory").checked = true; el("kind").value = "auto"; el("partMin").value = "1.5";
const ctx = { console, fetch, atob, Blob, URL, crypto, setTimeout, setInterval: () => 1, clearInterval() {}, document: { getElementById: el, createElement: () => el("t" + Math.random()), body: { appendChild() {} } }, localStorage: { getItem: () => null, setItem() {} }, sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} }, navigator: {}, window: {}, location: { protocol: "file:", pathname: "/" } };
vm.createContext(ctx);
vm.runInContext(code + "\n;globalThis.__api = { structure, offlineStyles, check, PROMPT, wordsIn };", ctx);
const api = ctx.__api;
const s = api.structure(fs.readFileSync(srcPath, "utf8"));
console.log(`kind=${s.kind} oldStyle=${s.oldStyle} parts=${s.parts.map(p => p.name)} removed=${s.removed.length}`);
console.log("--- skeleton\n" + s.skeleton);
const off = api.offlineStyles(s.skeleton);
console.log("--- offline\n" + off);
const r = api.check(s.skeleton, off);
console.log(`--- check: errors=${r.errors.length} warns=${r.warns.length}`); r.errors.forEach(e => console.log("ERR " + e)); r.warns.forEach(e => console.log("warn " + e));
fs.writeFileSync(outPrefix + "_prompt.txt", api.PROMPT.replace("{script}", s.skeleton));
fs.writeFileSync(outPrefix + "_skeleton.txt", s.skeleton);
if (fs.existsSync(outPrefix + "_gemini.txt")) {
  const g = fs.readFileSync(outPrefix + "_gemini.txt", "utf8");
  const rg = api.check(s.skeleton, g);
  console.log(`--- gemini check: errors=${rg.errors.length} warns=${rg.warns.length}`); rg.errors.forEach(e => console.log("ERR " + e)); rg.warns.forEach(e => console.log("warn " + e));
}
