// config.js: Colindo's settings and per-session counters, shared by the hooks, the skills and the band.
//   <claude config dir>/colindo/config.json          { level, language, welcomed, browserTests, brain: { kind, name, how } }
//   <claude config dir>/colindo/taste/<profile>.md    visual taste, one file per profile (skill colindo:taste)
//   <claude config dir>/colindo/nights/<id>.json     night mode, one file per session (hooks/night.js); limits.json: the usage the band last saw
//   <claude config dir>/colindo/sessions/<id>.log    one line per event: "a" = sub-agent started, "s N" = N tokens kept out, "l X" = level announced, "h" = advice given on a heavy agent; the other letters belong to night.js (n, and w "text" = a message Claude scheduled) and day.js (p x q e k b)
// CLI: node config.js show | level <off|low|medium|full|strict> | language <name|auto> | browser-tests <on|off> | brain (JSON on stdin) | no-brain | create-brain <folder> | taste | uninstall [--yes] [plugin data folder]
const fs = require("fs"), path = require("path"), os = require("os");

const LEVELS = ["off", "low", "medium", "full", "strict"];
const DAYS = 30, HOW_MAX = 700;

const dir = () => path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude"), "colindo");
const file = () => path.join(dir(), "config.json");

// The mark that some Windows editors add is removed. Unreadable: say which text, the parser's words mean nothing to a user.
const json = (text, name) => { try { return JSON.parse(text.replace(/^\uFEFF/, "")); } catch (_) { throw new Error(`${name} is ${text.trim() ? "damaged (not valid JSON)" : "empty"}. Fix it or move it away, then try again`); } };
const parse = () => { const c = json(fs.readFileSync(file(), "utf8"), file()); if (!c || typeof c !== "object" || Array.isArray(c)) throw new Error(`${file()} does not hold settings. Fix it or move it away, then try again`); return c; };
const damaged = () => { try { if (fs.existsSync(file())) parse(); return false; } catch (_) { return true; } };

function read() {
  try { return parse(); } catch (_) { return {}; }
}

function save(changes) {
  if (fs.existsSync(file())) parse(); // unreadable settings: stop rather than overwrite them
  const c = { ...read(), ...changes };
  fs.mkdirSync(dir(), { recursive: true });
  const tmp = `${file()}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(c, null, 2) + "\n");
  fs.renameSync(tmp, file()); // two sessions may write at once: never leave half a file
  return c;
}

// The file counts for the folder and everything below it: the session may move into a subfolder.
function noColindo(cwd) {
  for (let d = cwd; d; d = path.dirname(d)) {
    const f = path.join(d, ".no-colindo");
    if (fs.existsSync(f)) return f;
    if (d === path.dirname(d)) break;
  }
  return "";
}
const switchedOff = (e) => /^off$/i.test(process.env.COLINDO || "") || !!noColindo(e && e.cwd);

function level(e) {
  if (switchedOff(e)) return "off";
  const c = read();
  return LEVELS.includes(c.level) ? c.level : c.setup === "later" ? "medium" : "full"; // "later": the answer given to the card of the versions before 1.7, which said medium
}
const atLeast = (e, min) => LEVELS.indexOf(level(e)) >= LEVELS.indexOf(min);

// Appending one short line is safe when several agents start at the same time; rewriting a counter is not.
const log = (session) => path.join(dir(), "sessions", String(session || "session").replace(/[^\w-]/g, "_") + ".log");
function note(session, line) {
  try { fs.mkdirSync(path.dirname(log(session)), { recursive: true }); fs.appendFileSync(log(session), line + "\n"); } catch (_) { /* a counter never blocks work */ }
}
function stats(session) {
  const s = { agents: 0, outputs: 0, saved: 0, announced: undefined, advised: false };
  let t = "";
  try { t = fs.readFileSync(log(session), "utf8"); } catch (_) { return s; }
  for (const l of t.split("\n")) {
    if (l === "a") s.agents++;
    else if (l === "h") s.advised = true;
    else if (l.startsWith("s ")) { s.outputs++; s.saved += +l.slice(2) || 0; }
    else if (l.startsWith("l ")) s.announced = l.slice(2);
  }
  return s;
}
function purge() {
  for (const d of ["sessions", "nights"].map((s) => path.join(dir(), s)).filter((d) => fs.existsSync(d)))
    for (const f of fs.readdirSync(d)) if (fs.statSync(path.join(d, f)).mtimeMs < Date.now() - DAYS * 864e5) fs.rmSync(path.join(d, f), { force: true, recursive: true });
}

function linkBrain(b) {
  if (!b || !["mcp", "plugin", "folder"].includes(b.kind) || typeof b.name !== "string" || !b.name.trim() || typeof b.how !== "string" || !b.how.trim())
    throw new Error('expected {"kind":"mcp|plugin|folder","name":"…","how":"how to read and write it"}');
  if (b.how.length > HOW_MAX) throw new Error(`"how" is ${b.how.length} characters, ${HOW_MAX} at most: it is read at every session start`);
  const where = typeof b.path === "string" && b.path.trim();
  if (where && b.kind === "folder" && !fs.existsSync(where.replace(/^~(?=$|[\\/])/, os.homedir()))) throw new Error(`${where} does not exist`);
  return save({ brain: { kind: b.kind, name: b.name.trim(), how: b.how.trim(), ...(where && { path: where }) } });
}

function createBrain(folder) {
  const d = path.resolve(String(folder || path.join(os.homedir(), "colindo-brain")).replace(/^~(?=$|[\\/])/, os.homedir()));
  if (fs.existsSync(d) && !fs.statSync(d).isDirectory()) throw new Error(`${d} is a file, not a folder: pick another place`);
  if (fs.existsSync(d) && fs.readdirSync(d).length) throw new Error(`${d} is not empty: link it instead (colindo:brain skill), or pick another folder`);
  for (const s of ["projects", "people"]) fs.mkdirSync(path.join(d, s), { recursive: true });
  const day = new Date().toLocaleDateString("sv"); // local date, YYYY-MM-DD
  fs.writeFileSync(path.join(d, "index.md"), `# Brain

What is here, one line per note. Read this first, then only the notes you need.

- [preferences](preferences.md): how the user likes things done
- [decisions](decisions.md): what was decided, and why
- [lessons](lessons.md): what to do differently next time
- \`projects/\`: one note per project
- \`people/\`: one note per person

## Rules

- One fact per line, with its date: \`- ${day}: the fact, and why it matters\`.
- Keep what cannot be found again elsewhere. When a fact changes, replace the line.
- Never a password, key, bank detail or ID number.
- New note: add its line above.
`);
  for (const [f, t] of [["preferences", "Preferences"], ["decisions", "Decisions"], ["lessons", "Lessons"]]) fs.writeFileSync(path.join(d, f + ".md"), `# ${t}\n`);
  linkBrain({ kind: "folder", name: path.basename(d), path: d, how: `Markdown notes in ${d}. Read index.md first, then only the notes you need. Write with the file tools and follow the rules in index.md.` });
  return d;
}

// The profiles with their "for:" line, so that only the right file is read.
function taste() {
  const d = path.join(dir(), "taste");
  fs.mkdirSync(d, { recursive: true });
  const profiles = fs.readdirSync(d).filter((f) => f.endsWith(".md")).sort().map((f) => {
    const m = /^for:[ \t]*(.+)$/m.exec(fs.readFileSync(path.join(d, f), "utf8").slice(0, 2000));
    return { file: f, for: m ? m[1].trim() : "" };
  });
  return { folder: d, profiles };
}

// Where the plugin keeps its data. Skills pass ${CLAUDE_PLUGIN_DATA} as an argument; only hooks have it in their environment.
function dataDirs(arg) {
  const given = [arg, process.env.CLAUDE_PLUGIN_DATA].find((d) => d && !d.includes("${"));
  if (given) return [path.resolve(given)];
  const root = path.join(path.dirname(dir()), "plugins", "data");
  try { return fs.readdirSync(root).filter((n) => /^colindo(-|$)/.test(n)).map((n) => path.join(root, n)); } catch (_) { return []; }
}

// The folders of the linked brain: its "path", or else the existing folders its "how" names (brains linked by hand).
function brainFolders(b) {
  if (!b) return [];
  const expand = (p) => p.replace(/^~(?=$|[\\/])/, os.homedir());
  const isDir = (p) => { try { return path.isAbsolute(p) && p !== path.parse(p).root && fs.statSync(p).isDirectory(); } catch (_) { return false; } };
  if (typeof b.path === "string" && b.path) return [path.resolve(expand(b.path))];
  const how = String(b.how || ""), found = [];
  for (const m of how.matchAll(/(?<=^|[\s"'`(])(?:~(?=[\\/])|[A-Za-z]:[\\/]|[\\/])/g))
    for (let end = how.length; end > m.index; end--) { // longest first, spaces allowed, cut only where a word ends
      if (end < how.length && !/[\s.,;:"'`)]/.test(how[end])) continue;
      const p = expand(how.slice(m.index, end).replace(/[\s.,;:"'`)]+$/, ""));
      if (isDir(p)) { found.push(path.resolve(p)); break; }
    }
  return found;
}

const size = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);

// Deletes only what Colindo wrote: never a symbolic link or what is behind it, never anything inside the brain.
function uninstall(data, yes, backups) {
  let brain, broken = false;
  try { if (fs.existsSync(file())) brain = parse().brain; } catch (_) { broken = true; }
  const real = (p) => { try { return fs.realpathSync.native(p); } catch (_) { return path.resolve(p); } };
  const inside = (p, root) => { const r = path.relative(root, p); return !path.isAbsolute(r) && r.split(path.sep)[0] !== ".."; };
  const brains = brainFolders(brain).map(real), doomed = [], folders = [], kept = [];
  const look = (p) => {
    let s;
    try { s = fs.lstatSync(p); } catch (_) { return null; }
    if (s.isSymbolicLink()) kept.push(`${p} (symbolic link: left alone, not followed)`);
    else if (brains.some((b) => inside(real(p), b))) kept.push(`${p} (inside your brain folder)`);
    else return s;
    return null;
  };
  const add = (what, p, s) => s && s.isFile() && doomed.push({ what, p, size: s.size });
  const list = (p) => (look(p)?.isDirectory() ? (folders.unshift(p), fs.readdirSync(p)) : []);
  const tree = (what, p) => { const s = look(p); if (s?.isDirectory()) for (const n of list(p)) tree(what, path.join(p, n)); else add(what, p, s); };

  const mine = list(dir());
  for (const f of mine) if ((f === "models-seen.json" || f === "limits.json" || (/^config\.json(\.\d+\.tmp)?$/.test(f) && !broken))) add("settings", path.join(dir(), f), look(path.join(dir(), f)));
  for (const [sub, what, match] of [["sessions", "session counters", /\.log$/], ["nights", "nights", /\.json(\.awake|\.\d+\.tmp)?$/], ["receipts", "receipts", /\.html$/], ["taste", "taste profiles", /\.md$/]]) {
    if (!mine.includes(sub) || (broken && sub === "taste")) continue;
    for (const f of list(path.join(dir(), sub))) if (match.test(f)) add(what, path.join(dir(), sub, f), look(path.join(dir(), sub, f)));
  }
  for (const d of dataDirs(data)) {
    let s;
    try { s = fs.lstatSync(d); } catch (_) { continue; }
    if (s.isSymbolicLink()) { kept.push(`${d} (symbolic link: left alone, not followed)`); continue; }
    tree("kept outputs", path.join(d, "outputs"));
    add("list of audited models", path.join(d, "models-audited.txt"), look(path.join(d, "models-audited.txt")));
  }

  // Audit backups are the way back from an audit, and can hold secrets: named one by one, deleted only on request.
  const root = path.join(path.dirname(dir()), "backups"), saved = [];
  try { for (const n of fs.readdirSync(root)) if (n.startsWith("colindo-audit-")) backups ? tree("audit backups", path.join(root, n)) : saved.push(path.join(root, n)); } catch (_) { /* none */ }

  const out = [yes ? "Deleted:" : "Would be deleted:"], failed = [];
  if (yes) for (const x of doomed) try { fs.unlinkSync(x.p); } catch (e) { failed.push(`${x.p} (${e.code})`); }
  if (yes) for (const f of folders.sort((a, b) => b.length - a.length)) try { fs.rmdirSync(f); } catch (_) { /* not empty: it holds something that is kept */ }
  const groups = new Map();
  for (const x of doomed) { const k = `${x.what} in ${path.dirname(x.p)}`; groups.set(k, [...(groups.get(k) || []), x]); }
  for (const [k, l] of groups) out.push(`- ${k}: ${l.length > 8 ? `${l.length} files` : l.map((x) => path.basename(x.p)).join(", ")} (${size(l.reduce((a, x) => a + x.size, 0))})`);
  if (!doomed.length) out.push("- nothing");
  if (failed.length) out.push("Could not delete:", ...failed.map((f) => "- " + f));
  out.push("Kept:", ...(broken ? [`- ${file()} and the taste profiles: the settings file is damaged, so the brain cannot be located for sure`] : []),
    ...(brains.length ? brains.map((b) => `- your brain folder and its notes: ${b}`) : [`- your brain and notes${brain ? ` (${brain.kind}: ${brain.name})` : ""}`]),
    "- playwright-cli and every other program", "- audit reports, removed with the plugin itself", ...saved.map((p) => `- audit backup, which can contain secrets: ${p} (add --backups to delete it too)`), ...kept.map((k) => "- " + k));
  if (!yes) out.push("Nothing has been deleted. Run it again with --yes to delete.");
  return out.join("\n");
}

module.exports = { LEVELS, DAYS, dir, file, json, read, save, level, atLeast, damaged, noColindo, note, stats, purge, linkBrain, createBrain, log, dataDirs, brainFolders, size, uninstall };

function test() { // node config.js --test
  const assert = require("assert"), t = fs.mkdtempSync(path.join(os.tmpdir(), "cfg-"));
  delete process.env.COLINDO; delete process.env.CLAUDE_CODE_REMOTE; process.env.CLAUDE_CONFIG_DIR = t;
  assert.strictEqual(level(), "full", "nothing chosen yet"); save({ setup: "later" }); assert.strictEqual(level(), "medium"); save({ setup: undefined });
  save({ level: "strict" }); assert(atLeast({}, "full")); save({ level: "low" }); assert.strictEqual(level(), "low");
  assert(atLeast({}, "low") && !atLeast({}, "medium"));
  save({ language: "French" }); assert.deepStrictEqual(read(), { level: "low", language: "French" }, "other settings kept");
  save({ level: "nonsense" }); assert.strictEqual(level(), "full");
  process.env.COLINDO = "OFF"; assert.strictEqual(level(), "off"); delete process.env.COLINDO;
  for (const f of [".no-colindo"]) { fs.writeFileSync(path.join(t, f), ""); assert.strictEqual(level({ cwd: t }), "off"); assert.strictEqual(level({ cwd: path.join(t, "a", "b") }), "off", "subfolders too"); fs.rmSync(path.join(t, f)); }
  for (const l of ["a", "s 1200", "a", "l low", "s 300", "l full"]) note("../x", l);
  assert.deepStrictEqual(stats("../x"), { agents: 2, outputs: 2, saved: 1500, announced: "full", advised: false }); assert(log("../x").startsWith(path.join(t, "colindo", "sessions") + path.sep));
  assert.strictEqual(stats("none").agents, 0);
  fs.utimesSync(log("../x"), 1, 1); purge(); assert(!fs.existsSync(log("../x")), "old logs removed");
  assert.throws(() => linkBrain({ kind: "mcp", name: "n" })); assert.throws(() => linkBrain({ kind: "mcp", name: "n", how: "x".repeat(HOW_MAX + 1) }));
  const b = createBrain(path.join(t, "brain"));
  assert(fs.existsSync(path.join(b, "lessons.md")) && read().brain.how.includes(b)); assert.throws(() => createBrain(b), /not empty/);
  assert.deepStrictEqual(taste().profiles, []);
  fs.writeFileSync(path.join(taste().folder, "night.md"), "---\nname: night\nfor: DJ site, posters\n---\n## Likes\n"); fs.writeFileSync(path.join(taste().folder, "notes.txt"), "x");
  assert.deepStrictEqual(taste().profiles, [{ file: "night.md", for: "DJ site, posters" }]);
  // uninstall: only Colindo's files, never the brain (even inside the config folder), never through a link
  const u = path.join(t, "u"), data = path.join(u, "data dir"), outside = path.join(u, "outside");
  process.env.CLAUDE_CONFIG_DIR = u; delete process.env.CLAUDE_PLUGIN_DATA;
  const put = (p, c = "x") => (fs.mkdirSync(path.dirname(p), { recursive: true }), fs.writeFileSync(p, c), p);
  const mine = createBrain(path.join(dir(), "taste", "my brain")), note1 = put(path.join(mine, "note.md"));
  const gone = [put(path.join(dir(), "nights", "s.json")), put(path.join(dir(), "limits.json")), put(path.join(dir(), "receipts", "r.html")), put(path.join(dir(), "taste", "a.md")), put(log("s")), put(path.join(data, "outputs", "s", "o.txt")), put(path.join(data, "models-audited.txt"))];
  const stays = [note1, put(path.join(outside, "precious.txt")), put(path.join(data, "runs", "report.md"))];
  fs.symlinkSync(outside, path.join(data, "outputs", "link"), "junction"); // a junction needs no rights on Windows
  assert.deepStrictEqual(brainFolders({ how: `Notes in ${mine}. Read index.md first.` }), [mine], "brain linked by hand");
  assert.deepStrictEqual(brainFolders({ how: `Notes in ${mine}-deleted. Read and/or write.` }), []);
  const old = put(path.join(u, "backups", "colindo-audit-1", "CLAUDE.md")), other = put(path.join(u, "backups", "theirs", "x")); gone.push(put(path.join(dir(), "models-seen.json")));
  const dry = uninstall(data, false); assert(dry.includes("colindo-audit-1") && !dry.includes("theirs"), dry); assert(dry.includes("Nothing has been deleted") && dry.includes("a.md") && !dry.includes("note.md") && gone.every((f) => fs.existsSync(f)), dry);
  uninstall(data, true);
  assert(!gone.some((f) => fs.existsSync(f)) && !fs.existsSync(file()), "deleted"); assert([...stays, old, other].every((f) => fs.existsSync(f)), "kept");
  uninstall(data, true, true); assert(!fs.existsSync(old) && fs.existsSync(other), "backups only when asked");
  save({ brain: { kind: "folder", name: "n", how: `in ${mine}` } }); uninstall(data, true); assert(fs.existsSync(note1), "brain found from how");
  fs.writeFileSync(file(), "{broken"); put(path.join(dir(), "taste", "b.md")); uninstall(data, true); assert(fs.existsSync(file()) && fs.existsSync(path.join(dir(), "taste", "b.md")), "damaged settings: kept");
  put(path.join(u, "plugins", "data", "colindo-x", "models-audited.txt")); assert.strictEqual(dataDirs("${CLAUDE_PLUGIN_DATA}").length, 1, "found without the variable");
  process.env.CLAUDE_CONFIG_DIR = t;
  fs.writeFileSync(file(), "{broken"); assert.throws(() => save({ level: "low" }), (e) => e.message.includes(file()) && /damaged/.test(e.message)); assert.strictEqual(fs.readFileSync(file(), "utf8"), "{broken"); assert.throws(() => json(" ", "x"), /x is empty/); fs.writeFileSync(file(), "[]"); assert.throws(() => save({ level: "low" }), /does not hold settings/); assert.strictEqual(fs.readFileSync(file(), "utf8"), "[]"); fs.writeFileSync(file(), "{broken"); assert.strictEqual(level(), "full");
  // what the skills read: one line for a change, the level really in force for "show"
  const run = (args, env) => require("child_process").execFileSync(process.execPath, [__filename, ...args], { encoding: "utf8", cwd: t, env: { ...process.env, CLAUDE_CONFIG_DIR: path.join(t, "cli"), CLAUDE_CODE_REMOTE: "", ...env } }).trim();
  let shown = JSON.parse(run(["show"])); assert(shown.level === "full" && !shown.levelChosen && shown.language.startsWith("auto"));
  assert.strictEqual(run(["level", "strict"]), "Saved: level strict."); assert.strictEqual(run(["language", "French"]), "Saved: language French.");
  shown = JSON.parse(run(["show"])); assert(shown.level === "strict" && shown.levelChosen && shown.language === "French");
  assert.strictEqual(JSON.parse(run(["show"], { COLINDO: "off" })).level, "off"); assert(run(["level", "full"], { COLINDO: "off" }).includes("stays off"));
  fs.rmSync(t, { recursive: true }); console.log("OK config");
}

function cli([cmd, ...rest]) {
  const v = rest.join(" ").trim();
  if (cmd === "level") { const l = v.toLowerCase(); if (!LEVELS.includes(l)) throw new Error("level: " + LEVELS.join(", ")); save({ level: l }); }
  else if (cmd === "language") { if (!v) throw new Error("language: a name, or auto"); save({ language: v.toLowerCase() === "auto" ? undefined : v.slice(0, 40) }); }
  else if (cmd === "browser-tests" && /^(on|off)$/.test(v)) save({ browserTests: v });
  else if (cmd === "brain") linkBrain(json(fs.readFileSync(0, "utf8"), "the text given for the brain"));
  else if (cmd === "no-brain") save({ brain: undefined });
  else if (cmd === "uninstall") return console.log(uninstall(rest.filter((a) => !/^--(yes|backups)$/.test(a)).join(" "), rest.includes("--yes"), rest.includes("--backups")));
  else if (cmd === "taste") return console.log(JSON.stringify(taste(), null, 2));
  else if (cmd === "create-brain") console.log("created " + createBrain(v));
  else if (cmd !== "show") throw new Error("show | level | language | browser-tests on|off | brain | no-brain | create-brain | taste | uninstall [--yes] [--backups]");
  const c = read(), now = level({ cwd: process.cwd() });
  if (cmd !== "show") return console.log(`Saved: ${cmd}${v && cmd !== "create-brain" ? " " + v : ""}.` + (cmd === "level" && now !== c.level ? ` Colindo stays ${now} here: COLINDO=off or a .no-colindo file.` : ""));
  console.log(JSON.stringify({ file: file(), language: "auto (the user's)", ...c, level: now, levelChosen: LEVELS.includes(c.level) }, null, 2));
}

if (require.main === module) {
  if (process.argv[2] === "--test") test();
  else try { cli(process.argv.slice(2)); } catch (err) { console.error("Colindo: " + err.message); process.exitCode = 1; }
}
