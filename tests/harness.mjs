// Runs the Voice Studio page script in Node with a minimal DOM stand-in.
import fs from "node:fs";
import vm from "node:vm";

const [, , htmlPath, dataPath, mode] = process.argv;
const html = fs.readFileSync(htmlPath, "utf8");
const code = html.slice(html.lastIndexOf("<script>") + 8, html.lastIndexOf("</script>"));
const data = JSON.parse(fs.readFileSync(dataPath, "utf8"));

const els = {};
const el = (id) => els[id] ??= { id, value: "", checked: false, textContent: "", innerHTML: "", hidden: false, disabled: false, className: "", dataset: {}, style: {},
  appendChild() {}, querySelector() { return el(id + "_q"); }, select() {}, addEventListener() {} };
el("fullStory").checked = true;
el("kind").value = "auto";
el("partMin").value = "1.5";
el("episode").value = "test-episode";
const ctx = {
  console, fetch, atob, Blob, URL, crypto, setTimeout, TextEncoder, setInterval: () => 1, clearInterval() {},
  document: { getElementById: el, createElement: () => el("tmp" + Math.random()), body: { appendChild() {} } },
  localStorage: { getItem: () => null, setItem() {} },
  sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} }, navigator: {}, window: {}, location: { protocol: "file:", pathname: "/" },
};
vm.createContext(ctx);
vm.runInContext(code + "\n;globalThis.__api = { structure, offlineStyles, check, gemini, PROMPT, wordsIn };", ctx);
const api = ctx.__api;

function report(label, skeleton, out) {
  const r = api.check(skeleton, out);
  const est = r.parts.map(p => `${p.name}:${p.blocks.length}b/${api.wordsIn(p.blocks.map(b => b.text.join(" ")).join(" "))}w`).join(" ");
  console.log(`\n=== ${label}: parts=${r.parts.length} errors=${r.errors.length} warns=${r.warns.length}`);
  console.log("   " + est);
  r.errors.forEach(e => console.log("   ERROR " + e));
  r.warns.forEach(e => console.log("   warn  " + e));
  return r;
}

for (const [name, text] of [["LONG (fixture script)", data.script], ["SHORTS (fixture shorts)", data.shorts]]) {
  const s = api.structure(text);
  console.log(`\n##### ${name}: kind=${s.kind}, parts=${s.parts.map(p => p.name).join(",")}`);
  const leftovers = s.skeleton.match(/\{c\d+\}|\[VISUAL|¶|\*\*|analysis\)/g);
  console.log("   cleanup leftovers:", leftovers ? leftovers.join(" ") : "none");
  if (name.startsWith("SHORTS")) console.log("   full-story line added:", (s.skeleton.match(/The full story is on the channel\./g) || []).length);
  report("offline", s.skeleton, api.offlineStyles(s.skeleton));
  const tag = name.startsWith("LONG") ? "long" : "shorts";
  if (mode === "export") {
    fs.writeFileSync(dataPath.replace(".json", `_${tag}_prompt.txt`), api.PROMPT.replace("{script}", s.skeleton));
    fs.writeFileSync(dataPath.replace(".json", `_${tag}_skeleton.txt`), s.skeleton);
  }
  if (mode === "check") {
    const out = fs.readFileSync(dataPath.replace(".json", `_${tag}_out.txt`), "utf8");
    const rep = report("gemini", s.skeleton, out);
    const styles = rep.parts.flatMap(p => p.blocks.map(b => b.style));
    console.log("   styles sample:", styles.slice(0, 7).join(" | "));
    console.log("   style words min/max:", Math.min(...styles.map(x => x.split(/\s+/).length)), Math.max(...styles.map(x => x.split(/\s+/).length)));
    console.log("   CAPS words:", (out.match(/[A-Z]{3,}/g) || []).length, "· tags:", JSON.stringify((out.match(/<[^>]+>/g) || []).reduce((a, x) => (a[x] = (a[x] || 0) + 1, a), {})));
  }
}
