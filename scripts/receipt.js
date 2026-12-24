// receipt.js: one page that says what was made, what was tried, and what was not. A single HTML file without script, to keep, print or send.
//   node receipt.js                    how to use it
//   node receipt.js facts.json [--out file.html]
// What Claude says goes in as is. What Colindo saw run in this session is printed apart, from the session log (hooks/day.js): Claude cannot write that part.
const fs = require("fs"), path = require("path"), cfg = require("../hooks/config.js"), day = require("../hooks/day.js");

const HELP = `Write the facts in a JSON file, in the user's language, then: node "${__filename}" <that file> [--out <file.html>]
{ "title": "what was made, in a few words", "result": "one sentence: what the user can do with it now", "lang": "en",
  "tested": [{ "what": "…", "how": "what was done and what came out", "ok": true }],
  "fixed": ["a problem found on the way, and fixed"],
  "notTested": [{ "what": "…", "why": "…" }],
  "try": ["how to try it, step by step"], "images": ["screenshot.png"] }
"notTested" is required, [] when there is really nothing. "ok": false for what still fails. Only what was really done: no "should work", nothing about how hard it was.
"lang": en, fr, es or de for the headings, English for the others. The title is worked out from the facts and from what Colindo saw run: it cannot be chosen.`;

const LABELS = {
  en: { done: "Done, and tried.", claimed: "Done, says Claude.", untested: "Done. Not everything was tried.", failing: "Not finished.", tested: "Tried", notTested: "Not tried", changed: "Changed since the last run Colindo saw", fixed: "Found and fixed on the way", try: "Try it yourself", seen: "What Colindo saw run", none: "Colindo saw nothing run: everything above is Claude’s word.", more: "and earlier:", by: "Receipt by Colindo", failed: "failed" },
  fr: { done: "Fini, et essayé.", claimed: "Fini, d’après Claude.", untested: "Fini. Tout n’a pas été essayé.", failing: "Pas fini.", tested: "Essayé", notTested: "Pas essayé", changed: "Modifié depuis le dernier essai vu par Colindo", fixed: "Trouvé et corrigé en route", try: "À toi d’essayer", seen: "Ce que Colindo a vu tourner", none: "Colindo n’a rien vu tourner : tout ce qui précède est la parole de Claude.", more: "et avant :", by: "Reçu établi par Colindo", failed: "échec" },
  es: { done: "Terminado y probado.", claimed: "Terminado, según Claude.", untested: "Terminado. No todo se ha probado.", failing: "Sin terminar.", tested: "Probado", notTested: "Sin probar", changed: "Modificado desde la última prueba vista por Colindo", fixed: "Encontrado y corregido por el camino", try: "Pruébalo", seen: "Lo que Colindo vio ejecutarse", none: "Colindo no vio ejecutarse nada: todo lo anterior es la palabra de Claude.", more: "y antes:", by: "Recibo de Colindo", failed: "falló" },
  de: { done: "Fertig und ausprobiert.", claimed: "Fertig, sagt Claude.", untested: "Fertig. Nicht alles wurde ausprobiert.", failing: "Nicht fertig.", tested: "Ausprobiert", notTested: "Nicht ausprobiert", changed: "Geändert seit dem letzten Lauf, den Colindo gesehen hat", fixed: "Unterwegs gefunden und behoben", try: "Selbst ausprobieren", seen: "Was Colindo laufen sah", none: "Colindo hat nichts laufen sehen: Alles oben ist Claudes Wort.", more: "und davor:", by: "Beleg von Colindo", failed: "fehlgeschlagen" },
};
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const text = (v) => typeof v === "string" && v.trim();
const TYPES = { ".png": "png", ".jpg": "jpeg", ".jpeg": "jpeg", ".webp": "webp", ".gif": "gif" }, HEAVIEST = 3e6;

function check(f) {
  const bad = (why) => { throw new Error(`${why}\n${HELP}`); }, list = (k) => (f[k] === undefined ? [] : Array.isArray(f[k]) ? f[k] : bad(`"${k}" is a list`));
  if (!f || typeof f !== "object" || Array.isArray(f)) bad("the file holds one JSON object");
  if (!text(f.title) || !text(f.result)) bad('"title" and "result" are both needed');
  if (!Array.isArray(f.notTested)) bad('"notTested" is needed: say what was not tried, [] when there is really nothing');
  if (!list("tested").length && !f.notTested.length) bad('nothing tried and nothing left out: one of "tested" and "notTested" has to say something');
  for (const t of list("tested")) if (!text(t?.what) || !text(t?.how) || typeof t.ok !== "boolean") bad('each "tested" has "what", "how" (what was done and what came out) and "ok" (true or false)');
  for (const t of f.notTested) if (!text(t?.what) || !text(t?.why)) bad('each "notTested" has "what" and "why"');
  for (const k of ["fixed", "try", "images"]) if (list(k).some((x) => !text(x))) bad(`"${k}" is a list of texts`);
  return f;
}

// log: { ran: [{ at, what }], edits } from the session; nothing recorded: the page says so.
function page(f, log = {}, now = new Date()) {
  const L = LABELS[String(f.lang || "en").slice(0, 2).toLowerCase()] || LABELS.en, seen = log.ran || [], changed = [...(log.edits || [])].map((x) => path.basename(x)), tested = f.tested || [];
  const last = new Map(seen.map((s) => [s.what, s])), BUILT = /\b(?:build|compile|tsc|gcc|g\+\+|clang|make|cmake|javac)\b/;
  const tried = [...last.values()].some((s) => !BUILT.test(s.what)) && ![...last.values()].some((s) => s.failed); // a build is not a try, and a last run that failed is no success
  const failing = tested.some((t) => !t.ok), state = failing ? "failing" : f.notTested.length || !tested.length || changed.length ? "untested" : tried ? "done" : "claimed";
  const part = (title, body) => (body ? `<section><h2>${esc(title)}</h2>${body}</section>` : "");
  const rows = (l, a, b, cls = () => "") => l.length && `<dl>${l.map((x) => `<div${cls(x)}><dt>${esc(x[a])}</dt><dd>${esc(x[b])}</dd></div>`).join("")}</dl>`;
  const lines = (l, tag) => l && l.length && `<${tag}>${l.map((x) => `<li>${esc(x)}</li>`).join("")}</${tag}>`;
  const images = (f.images || []).slice(0, 4).map((p) => {
    const type = TYPES[path.extname(p).toLowerCase()];
    if (!type) throw new Error(`${p}: an image is a png, jpg, webp or gif`);
    const b = fs.readFileSync(p);
    if (!b.length) throw new Error(`${p}: empty file`);
    if (b.length > HEAVIEST) throw new Error(`${p}: ${cfg.size(b.length)}, 3 MB at most`);
    return `<img alt="" src="data:image/${type};base64,${b.toString("base64")}">`;
  }).join("");
  const runs = new Map(); // the same command twenty times is one line, at its last time
  for (const s of seen) { const n = (runs.get(s.what)?.n || 0) + 1; runs.delete(s.what); runs.set(s.what, { ...s, n }); }
  const same = [...runs.values()], before = same.slice(0, -14);
  const saw = same.length ? `<ol class="seen">${same.slice(-14).map((s) => `<li><time>${new Date(s.at).toLocaleTimeString("sv").slice(0, 5)}</time> ${esc(s.what)}${s.n > 1 ? ` <i>× ${s.n}</i>` : ""}${s.failed ? ` <b>${esc(L.failed)}</b>` : ""}</li>`).join("")}</ol>${before.length ? `<p class="seen">${esc(L.more)} ${before.map((s) => esc(s.what)).join(", ")}</p>` : ""}` : `<p>${esc(L.none)}</p>`;
  const left = (f.notTested.length ? `<section class="left"><h2>${esc(L.notTested)}</h2>${rows(f.notTested, "what", "why")}</section>` : "") + part(L.changed, lines(changed, "ul"));
  const didTry = part(L.tested, rows([...tested].sort((a, b) => a.ok - b.ok), "what", "how", (t) => (t.ok ? "" : ' class="no"')));
  let ring = "";
  try { ring = `<img class="ring" alt="" src="data:image/webp;base64,${fs.readFileSync(path.join(__dirname, "..", "assets", "ring.webp")).toString("base64")}">`; } catch (_) { /* a receipt without its ring is still a receipt */ }
  return `<!doctype html>
<html lang="${esc(f.lang || "en")}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<title>${esc(f.title)}</title><style>
:root{color-scheme:dark;--bg:#0b0807;--ink:#efe6da;--dim:#a99c8e;--line:#2c2420;--gold:#e0a84a;--bad:#ff7a4d}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:17px/1.55 "Helvetica Neue",Helvetica,Arial,sans-serif;overflow-wrap:break-word}
main{max-width:46rem;margin:0 auto;padding:clamp(2rem,7vw,5rem) clamp(1.25rem,5vw,2.5rem) 3rem}
h1{font-size:clamp(2.6rem,10.5vw,5.4rem);line-height:.98;letter-spacing:-.045em;font-weight:800;margin:0 0 2.2rem;color:var(--gold);text-wrap:balance}
.failing h1{color:var(--bad)}
.title{font-size:1.45rem;line-height:1.3;font-weight:700;margin:0}.result{margin:.5rem 0 0;color:var(--dim);max-width:38rem}
section{margin-top:2.8rem}h2{font-size:1.45rem;line-height:1.3;letter-spacing:-.015em;margin:0 0 .6rem}
dl,ul,ol,p{margin:0}dl div{padding:.85rem 0;border-top:1px solid var(--line)}
dt{font-weight:600}dd{margin:.1rem 0 0;color:var(--dim)}.no dt{color:var(--bad)}.left h2{color:var(--gold)}
ul,ol{padding-left:1.2rem}li{margin:.35rem 0}
.seen{list-style:none;padding:0;color:var(--dim);font:14px/1.6 ui-monospace,Consolas,Menlo,monospace}.seen li{margin:0}.seen time{color:var(--ink);margin-right:.6rem}.seen i{font-style:normal}.seen b{color:var(--bad)}
section img{display:block;max-width:100%;height:auto;margin-top:1rem;border:1px solid var(--line)}
footer{display:flex;align-items:center;gap:.8rem;margin-top:4rem;padding-top:1.2rem;border-top:1px solid var(--line);color:var(--dim);font-size:.95rem}
.ring{width:44px;height:44px}footer a{color:var(--ink)}a:focus-visible{outline:2px solid var(--gold);outline-offset:3px}footer time{margin-left:auto}
@media print{:root{color-scheme:light;--bg:#fff;--ink:#000;--dim:#444;--line:#ccc;--gold:#000;--bad:#b32400}main{padding:0}dl div,li,img{break-inside:avoid}.ring{display:none}}
</style></head><body class="${state}"><main>
<h1>${esc(L[state])}</h1>
<p class="title">${esc(f.title)}</p><p class="result">${esc(f.result)}</p>
${failing ? didTry + left : left + didTry}
${images ? `<section>${images}</section>` : ""}
${part(L.fixed, lines(f.fixed, "ul"))}
${part(L.try, lines(f.try, "ol"))}
${part(L.seen, saw)}
<footer>${ring}<a href="https://colindo.arc421.fr">${esc(L.by)}</a><time>${now.toLocaleDateString("sv")}</time></footer>
</main></body></html>
`;
}

function receipt(args, id = process.env.CLAUDE_CODE_SESSION_ID) {
  const at = args.indexOf("--out"), out = at >= 0 ? args.splice(at, 2)[1] : "", from = args.join(" ");
  if (!from) return HELP;
  const f = check(JSON.parse(fs.readFileSync(from, "utf8").replace(/^\uFEFF/, "")));
  const seen = id && cfg.atLeast({ cwd: process.cwd() }, "full") ? day.state(id) : undefined, html = page(f, seen);
  const slug = f.title.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase().slice(0, 40) || "work";
  let file = out && path.resolve(out);
  if (!file) for (let n = 1; !file || fs.existsSync(file); n++) file = path.join(cfg.dir(), "receipts", `${new Date().toLocaleDateString("sv")}-${slug}${n > 1 ? `-${n}` : ""}.html`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, html);
  return `Receipt written: ${file}\nIts last list covers the whole conversation: if it also held work for somebody else, tell the user before they send it.\nGive the user this path, in one line. In a cloud chat, send them the file.`;
}

module.exports = { page, check };

function test() { // node receipt.js --test
  const assert = require("assert"), t = fs.mkdtempSync(path.join(require("os").tmpdir(), "rec-"));
  delete process.env.COLINDO; process.env.CLAUDE_CONFIG_DIR = t;
  const ok = { title: "A <b>shop</b>", result: "It takes orders.", tested: [{ what: "Pay", how: "a test card, 12 €", ok: true }], notTested: [] }, run = { ran: [{ at: Date.now(), what: "npm test" }], edits: new Set() };
  for (const bad of [null, [], {}, { ...ok, notTested: undefined }, { ...ok, tested: [], notTested: [] }, { ...ok, tested: [{ what: "x", ok: true }] }, { ...ok, notTested: ["x"] }, { ...ok, fixed: "x" }]) assert.throws(() => check(bad), JSON.stringify(bad));
  const h1 = (f, seen) => /<h1>(.*?)<\/h1>/.exec(page(check(f), seen))[1];
  assert.strictEqual(h1(ok, run), "Done, and tried."); assert.strictEqual(h1(ok, undefined), "Done, says Claude."); assert.strictEqual(h1(ok, { ran: [] }), "Done, says Claude.");
  assert.strictEqual(h1(ok, { ...run, edits: new Set(["/x/a.js"]) }), "Done. Not everything was tried.", "changed after the last run"); assert.strictEqual(h1({ ...ok, notTested: [{ what: "Mail", why: "no account" }] }, run), "Done. Not everything was tried.");
  assert.strictEqual(h1(ok, { ran: [...run.ran, { at: 2, what: "npm test", failed: true }] }), "Done, says Claude.", "the last run failed"); assert.strictEqual(h1(ok, { ran: [{ at: 2, what: "npm test", failed: true }, ...run.ran] }), "Done, and tried.", "failed, then fixed"); assert.strictEqual(h1(ok, { ran: [{ at: 1, what: "npm run build" }] }), "Done, says Claude.", "only built");
  assert.strictEqual(h1({ ...ok, tested: [...ok.tested, { what: "x", how: "crash", ok: false }] }, run), "Not finished."); assert.strictEqual(h1({ ...ok, lang: "fr" }, run), "Fini, et essayé."); assert.strictEqual(h1({ ...ok, tested: [{ ...ok.tested[0], ok: false }], labels: { failing: "Done" } }, run), "Not finished.", "the title cannot be chosen");
  const both = (o) => page(check({ ...ok, notTested: [{ what: "Mail", why: "no account" }], tested: [{ ...ok.tested[0], ok: o }] }), run); assert(both(false).indexOf("a test card") < both(false).indexOf("no account") && both(true).indexOf("a test card") > both(true).indexOf("no account"), "what fails comes first");
  for (const l of Object.values(LABELS)) assert.deepStrictEqual(Object.keys(l), Object.keys(LABELS.en));
  const h = page(ok, { ran: [...run.ran, ...Array.from({ length: 16 }, (_, i) => ({ at: 1, what: "node " + i })), ...run.ran, { at: 0, what: "node <a>" }] }); assert(h.includes("and earlier: node 0") && h.indexOf("npm test") > h.indexOf("node 15")); assert(!h.includes("<b>") && !h.includes("<a>") && h.includes("× 2") && !/<script/i.test(h));
  const facts = path.join(t, "my facts.json"); fs.writeFileSync(facts, JSON.stringify(ok));
  assert(receipt([], "s").includes("notTested")); const a = receipt([facts], "s"), b = receipt([facts], "s"); assert(a.includes("a-b-shop-b.html") && b.includes("a-b-shop-b-2.html"), a + b);
  receipt([facts, "--out", path.join(t, "r.html")], "s"); assert(fs.readFileSync(path.join(t, "r.html"), "utf8").includes("saw nothing run"));
  fs.writeFileSync(path.join(t, "p.svg"), "x"); assert.throws(() => page({ ...ok, images: [path.join(t, "p.svg")] }), /png/);
  fs.rmSync(t, { recursive: true }); console.log("OK receipt");
}

if (require.main === module) {
  if (process.argv[2] === "--test") test();
  else try { console.log(receipt(process.argv.slice(2))); } catch (err) { console.error("Colindo: " + err.message); process.exitCode = 1; }
}
