// outputs.js: a large command or connector output goes to a file; Claude gets the beginning, the end and the error lines (level medium and above).
//   PostToolUse (Bash, PowerShell, mcp__*). Never refuses or reruns anything. When in doubt, the output goes through untouched.
//   Beyond 30,000 characters (commands) or 50,000 (connectors), Claude Code already stores the output and only shows its beginning.
//   For a command, the extract is then taken from that full file, with the real end.
// Files: ${CLAUDE_PLUGIN_DATA}/outputs/<session>/, removed after 7 days. Report (colindo:stats skill): node outputs.js --report <data folder>.
const fs = require("fs"), path = require("path"), cfg = require("./config.js");

const LIMIT = 16000, HEAD = 2500, TAIL = 3500, MIDDLE = 2500, DAYS = 7;
const ERROR = /error|erreur|fail|échec|échou|exception|traceback|fatal|panic|not ok|not found|introuvable|denied|refusé|[✖✗✘❌]/iu;
const WARNING = /warn|attention|deprecat/i, NONE = /\b(?:0|no|zero|aucune?) (?:errors?|erreurs?|fail\w*|échecs?)/iu;
const severity = (l) => (ERROR.test(l.replace(NONE, "")) ? 2 : WARNING.test(l) ? 1 : 0);

function extract(t, file) {
  let a = t.lastIndexOf("\n", HEAD) + 1, b = t.indexOf("\n", t.length - TAIL) + 1;
  if (a < HEAD / 2) a = HEAD; // very long lines: cut inside the line
  if (!b || t.length - b < TAIL / 2) b = t.length - TAIL;
  const before = t.slice(0, a), after = t.slice(b), n0 = before.split("\n").length;
  const found = t.slice(a, b).split("\n").map((l, i) => [n0 + i, l, severity(l)]).filter((x) => x[2]).sort((x, y) => y[2] - x[2] || x[0] - y[0]);
  let left = MIDDLE;
  const kept = [];
  for (const [n, l] of found) {
    const x = `${n}: ${l.length > 300 ? l.slice(0, 300) + "…" : l}`;
    if ((left -= x.length + 1) < 0) break;
    kept.push(x);
  }
  return `[Colindo: output of ${t.length} characters, ${t.split("\n").length} lines. Here are the beginning, the middle lines that look like an error (spotted by words, some may be missing) and the end. ` +
    `Everything is in ${file}: search it with Grep, or read a passage with Read (offset, limit), if your answer depends on the cut part.]\n` +
    `${before}\n[… cut …]\n` +
    (kept.length ? `[lines spotted: ${kept.length} of ${found.length}]\n${kept.join("\n")}\n[… cut …]\n` : "") + after;
}

function purge(root) {
  const limit = Date.now() - DAYS * 864e5;
  for (const d of fs.readdirSync(root, { withFileTypes: true }))
    if (d.isDirectory() && fs.statSync(path.join(root, d.name)).mtimeMs < limit) fs.rmSync(path.join(root, d.name), { recursive: true, force: true });
}

const saved = (e, before, after) => cfg.note(e.session_id, "s " + Math.max(0, Math.round((before - after) / 4))); // about 4 characters per token

function reduce(text, e, data, suffix) {
  const root = path.join(data, "outputs"), folder = path.join(root, String(e.session_id || "session").replace(/[^\w-]/g, "_"));
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  purge(root);
  const file = path.join(folder, String(e.tool_use_id || Date.now()).replace(/[^\w-]/g, "_") + suffix + ".txt");
  fs.writeFileSync(file, text, { mode: 0o600 });
  const short = extract(text, file);
  fs.appendFileSync(path.join(root, "report.tsv"), `${new Date().toISOString().slice(0, 10)}\t${text.length}\t${short.length}\n`);
  saved(e, text.length, short.length);
  return short;
}

// Claude Code has already cut the output (only the beginning is left) and gives the path of the full file: the extract is made from that file.
// The path comes from text the command could have written itself: only this session's results folder is accepted.
function alreadyCut(stdout, e) {
  if (!/^\(output truncated:/.test(stdout)) return undefined;
  const m = /whole output is in the file (.+?\.txt)\. /.exec(stdout.slice(0, 2000));
  try {
    const f = fs.realpathSync(m[1]), base = fs.realpathSync(path.dirname(e.transcript_path)) + path.sep;
    if (!f.startsWith(base) || path.basename(path.dirname(f)) !== "tool-results" || fs.statSync(f).size > 20e6) return null;
    const short = extract(fs.readFileSync(f, "utf8"), f);
    saved(e, stdout.length, short.length); // counted against what Claude would have received, not against the full file
    return short;
  } catch (_) { return null; }
}

function handle(e, data) {
  if (!data) return null;
  if (e.hook_event_name === "SessionStart") { // housekeeping runs at every level: stored outputs must not outlive their 7 days
    const root = path.join(data, "outputs");
    if (fs.existsSync(root)) purge(root);
    return null;
  }
  if (!cfg.atLeast(e, "medium")) return null;
  let r = e.tool_response, changed = null;
  if (/^(Bash|PowerShell)$/.test(e.tool_name)) {
    if (!r || typeof r.stdout !== "string" || r.isImage || r.persistedOutputPath) return null;
    const cut = alreadyCut(r.stdout, e);
    if (cut !== undefined) return cut && { hookSpecificOutput: { hookEventName: "PostToolUse", updatedToolOutput: { ...r, stdout: cut } } };
    const err = typeof r.stderr === "string" && r.stderr.length > LIMIT;
    if (r.stdout.length > LIMIT || err) changed = { ...r, ...(r.stdout.length > LIMIT && { stdout: reduce(r.stdout, e, data, "") }), ...(err && { stderr: reduce(r.stderr, e, data, "-stderr") }) };
  } else if (/^mcp__/.test(e.tool_name || "")) {
    if (r && !Array.isArray(r) && Array.isArray(r.content)) r = r.content; // the docs ask for a text or a list of blocks in return
    if (typeof r === "string") { if (r.length > LIMIT) changed = reduce(r, e, data, ""); }
    else if (Array.isArray(r)) { // the limit is for the total; text blocks are joined into one
      const all = r.filter((b) => b && b.type === "text").map((b) => String(b.text)).join("\n\n");
      if (all.length > LIMIT) changed = [{ type: "text", text: reduce(all, e, data, "") }, ...r.filter((b) => !b || b.type !== "text")];
    }
  }
  return changed && { hookSpecificOutput: { hookEventName: "PostToolUse", updatedToolOutput: changed } };
}

// Only what was measured: the daily lines of report.tsv and the per-session counters.
function report(data) {
  const l = cfg.dataDirs(data).flatMap((d) => { try { return fs.readFileSync(path.join(d, "outputs", "report.tsv"), "utf8").trim().split("\n"); } catch (_) { return []; } }).map((x) => x.split("\t"));
  const sum = (i) => l.reduce((a, x) => a + (+x[i] || 0), 0), before = sum(1), after = sum(2);
  const out = [l.length ? `Since ${l.map((x) => x[0]).sort()[0]}: ${l.length} outputs reduced, ${before} characters down to ${after}, about ${Math.round((before - after) / 4)} tokens saved on first read (estimate, later rereads not counted).` : "No large output reduced yet."];
  const d = path.join(cfg.dir(), "sessions"), since = Date.now() - cfg.DAYS * 864e5;
  let sessions = [];
  try { sessions = fs.readdirSync(d).filter((f) => f.endsWith(".log")).map((f) => ({ ...cfg.stats(f.slice(0, -4)), at: fs.statSync(path.join(d, f)).mtimeMs })).filter((s) => s.at >= since); } catch (_) { /* no session yet */ }
  const total = (k) => sessions.reduce((a, s) => a + s[k], 0);
  out.push(sessions.length ? `Last ${cfg.DAYS} days (oldest session kept: ${new Date(Math.min(...sessions.map((s) => s.at))).toLocaleDateString("sv")}): ${sessions.length} sessions, ${total("agents")} sub-agents started, ${total("outputs")} outputs shortened, about ${total("saved")} tokens kept out of context.` : "No session recorded yet.",
    "Tokens are estimated at 4 characters each. The two figures overlap: do not add them. An output Claude Code had already cut is in the 30-day figure only. Sub-agents are counted, no saving is claimed for them.");
  return out.join("\n");
}

function test() { // node outputs.js --test
  const assert = require("assert"), os = require("os");
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "out-"));
  delete process.env.COLINDO; process.env.CLAUDE_CONFIG_DIR = path.join(d, "cfg");
  const lines = Array.from({ length: 1000 }, (_, i) => (i === 500 ? "ERROR: disk full" : `line ${i} ` + "z".repeat(20))), t = lines.join("\n");
  let n = 0;
  const bash = (stdout, plus) => handle({ tool_name: "Bash", session_id: "../s", tool_use_id: "t" + ++n, tool_response: { stdout, stderr: "", interrupted: false, isImage: false, ...plus } }, d);
  const r = bash(t).hookSpecificOutput.updatedToolOutput;
  assert(r.stdout.length < 10000 && r.stdout.includes("line 0 ") && r.stdout.includes("line 999 ") && r.stdout.includes("501: ERROR: disk full"), "extract");
  assert.strictEqual(cfg.stats("../s").saved, Math.round((t.length - r.stdout.length) / 4), "tokens counted for the band");
  assert.strictEqual(r.interrupted, false);
  for (const l of ["échec du test", "Le test a échoué", "TypeError: x", "ModuleNotFoundError: y", "NullPointerException at", "3 errors found", "Erreurs : 3", "sh: x: command not found", "✖ my test"]) assert.strictEqual(severity(l), 2, l);
  for (const l of ["0 errors", "aucune erreur", "all good"]) assert.strictEqual(severity(l), 0, l);
  const noisy = [...lines]; for (let i = 200; i < 600; i++) noisy[i] = "warning: " + "w".repeat(60); noisy[700] = "final failure";
  assert(bash(noisy.join("\n")).hookSpecificOutput.updatedToolOutput.stdout.includes("701: final failure"), "errors before warnings");
  const f = path.join(d, "outputs", "___s", "t1.txt");
  assert(r.stdout.includes(f)); assert(fs.readFileSync(f, "utf8") === t, "full file");
  assert(bash("a".repeat(20000)).hookSpecificOutput.updatedToolOutput.stdout.length < 7000, "single line");
  assert.strictEqual(bash("short"), null);
  assert.strictEqual(bash(t, { persistedOutputPath: "/x" }), null);
  const results = path.join(d, "project", "tool-results"), full = path.join(results, "b1.txt");
  fs.mkdirSync(results, { recursive: true });
  fs.writeFileSync(full, t + "\nlast line: real failure");
  const notice = (f) => `(output truncated: the command printed 34.1KB; only the start was returned, and a saved copy of this result holds only that start. The command's whole output is in the file ${f}. If the file is gone, run the command again.)\n${t.slice(0, 29000)}`;
  const cut = (f) => handle({ tool_name: "Bash", tool_use_id: "c1", session_id: "cut", transcript_path: path.join(d, "project", "s.jsonl"), tool_response: { stdout: notice(f), stderr: "" } }, d);
  const real = cut(full).hookSpecificOutput.updatedToolOutput.stdout;
  assert(real.includes("real failure") && real.includes(fs.realpathSync(full)) && real.length < 10000, "real end of an output already cut");
  assert(cfg.stats("cut").saved > 0);
  const secret = path.join(d, "secret.txt"); fs.writeFileSync(secret, "s".repeat(20000));
  assert.strictEqual(cut(secret), null, "path outside the results folder");
  assert.strictEqual(cut(path.join(results, "missing.txt")), null);
  assert.strictEqual(handle({ tool_name: "Read", tool_response: t }, d), null);
  assert.strictEqual(handle({ tool_name: "Bash", tool_response: { stdout: t } }, ""), null);
  const m = handle({ tool_name: "mcp__a__b", tool_use_id: "m2", tool_response: [{ type: "image", data: "i" }, { type: "text", text: t }] }, d).hookSpecificOutput.updatedToolOutput;
  assert(m[1].data === "i" && m[0].text.length < 10000);
  const blocks = handle({ tool_name: "mcp__a__b", tool_use_id: "m3", tool_response: Array.from({ length: 5 }, () => ({ type: "text", text: "w".repeat(15000) })) }, d).hookSpecificOutput.updatedToolOutput;
  assert(blocks.length === 1 && blocks[0].text.length < 10000, "blocks");
  assert(handle({ tool_name: "mcp__a__b", tool_use_id: "m4", tool_response: { content: [{ type: "text", text: t }] } }, d).hookSpecificOutput.updatedToolOutput[0].text.length < 10000, "content object");
  assert(bash("ok", { stderr: t }).hookSpecificOutput.updatedToolOutput.stderr.length < 10000, "stderr");
  assert(typeof handle({ tool_name: "mcp__a__b", tool_response: t }, d).hookSpecificOutput.updatedToolOutput === "string");
  for (const l of ["off", "low"]) { cfg.save({ level: l }); assert.strictEqual(bash(t), null, l); }
  cfg.save({ level: "medium" }); assert(bash(t));
  const old = path.join(d, "outputs", "old"); fs.mkdirSync(old); fs.utimesSync(old, 1, 1);
  cfg.save({ level: "off" }); assert.strictEqual(handle({ hook_event_name: "SessionStart" }, d), null); assert(!fs.existsSync(old), "purge, even when off");
  assert(/9 outputs reduced/.test(report(d)) && /3 sessions|2 sessions/.test(report(d)) && report(d).includes("sub-agents started"), report(d));
  cfg.note("cut", "a"); assert(report(d).includes("1 sub-agents started"));
  assert(report(path.join(d, "none")).startsWith("No large output"));
  fs.rmSync(d, { recursive: true });
  console.log("OK outputs");
}

if (process.argv[2] === "--test") test();
else if (process.argv[2] === "--report") console.log(report(process.argv[3]));
else {
  let s = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (x) => (s += x));
  process.stdin.on("end", () => {
    try { const o = handle(JSON.parse(s), process.env.CLAUDE_PLUGIN_DATA); if (o) process.stdout.write(JSON.stringify(o)); } catch (_) { /* the original output goes through */ }
  });
}
